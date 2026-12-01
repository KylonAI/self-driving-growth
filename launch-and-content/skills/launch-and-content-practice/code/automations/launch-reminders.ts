// ===== Shared helpers: identical in every template in this folder (see ../../SKILL.md). =====
// Fill every __PLACEHOLDER__ before saving. Never paste a credential value into the code: the Automation runtime
// injects its own credential, and X or analytics keys arrive as environment variables from a Connection.
import { ctx, state, sendMessage } from '@kylon/workflow-sdk';

const WS = '__WORKSPACE_ID__';
const CAL = '__LAUNCH_CALENDAR_APP_ID__'; // the Launch Calendar App (skills/launch-calendar-template-source)
const ROOM = '__LAUNCH_ROOM_ID__'; // the Room the Launch Calendar lives in; record threads and messages go here
const RUNTIME_CREDENTIAL_ENV = '__RUNTIME_CREDENTIAL_ENV__'; // variable name from `workflow help` (Data APIs)
// Rehearsal switch: true reads everything (the calendar, X, analytics, last run's state) and writes nothing: no
// calendar writes, no X posts, no messages or cards, no saved state. Each skipped write is logged instead.
const DRY_RUN = true; // ships on: switch to false after the first reviewed run

const P2 = (process.env.P2_API_BASE || '').replace(/\/$/, '');
const runtimeIdentity = (): string => process.env[RUNTIME_CREDENTIAL_ENV] || '';
const authHeaders = () => Object.fromEntries([['Authorization', 'Bearer ' + runtimeIdentity()]]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOW = new Date(ctx.now()).getTime();

/** Call the Launch Calendar App's API. A 404 returns null: "not found" is an answer, not a failure. */
async function cal(method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<any> {
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] calendar', method, path, JSON.stringify(body ?? null).slice(0, 1500));
    return { dry_run: true };
  }
  const r = await fetch(`${P2}/workspaces/${WS}/apps/${CAL}/api`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, path, query, ...(body !== undefined ? { body } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  const resp = j?.result?.response ?? j?.response;
  if (resp?.status === 404) return null;
  if (!r.ok || !resp?.ok) throw new Error(`calendar ${method} ${path}: ${r.status}/${resp?.status ?? ''} ${JSON.stringify(resp?.body ?? resp?.text ?? '').slice(0, 200)}`);
  return resp.body;
}

/** Read every record of a calendar entity, page by page. */
async function listAll(entity: 'launches' | 'launch_clicks' | 'launch_creators'): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const b = await cal('GET', `/api/kylon/entities/${entity}/records`, undefined, { limit: '200', ...(cursor ? { cursor } : {}) });
    out.push(...(b?.records ?? []));
    if (!b?.pagination?.has_more) return out;
    cursor = b.pagination.next_cursor;
  }
  throw new Error(`${entity}: pagination did not end`);
}

/** Workspace REST (messages, threads). POSTs are never retried, so nothing is posted twice. */
async function workspace(method: string, path: string, body?: unknown): Promise<any> {
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] workspace', method, path.split('?')[0], JSON.stringify(body ?? null).slice(0, 1500));
    return { dry_run: true };
  }
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${P2}/workspaces/${WS}${path}`, {
      method,
      headers: { ...authHeaders(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (r.ok) return r.status === 204 ? {} : r.json().catch(() => ({}));
    if (method === 'GET' && (r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
    throw new Error(`workspace ${method} ${path.split('?')[0]} -> ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
}

/** Root message id from a thread-create response (field names differ between versions; log one on the rehearsal). */
function rootIdOf(b: any): string | null {
  const c = [b?.rootMessageId, b?.root_message_id, b?.thread?.rootMessageId, b?.thread?.root_message_id, b?.thread?.id, b?.message?.parentId, b?.message?.parent_id];
  return (c.find((x) => typeof x === 'string' && x) as string) || null;
}

/** Post a card in a calendar record's own thread (the thread is created on first use). */
async function cardInRecordThread(entity: string, recordId: string, fallback: string, blocks: unknown[]) {
  const target = [CAL, entity, recordId].map(encodeURIComponent).join('/');
  const t = await workspace('POST', `/rooms/${ROOM}/agent/threads`, { target_type: 'app_record', target_id: target, text: fallback.split('\n')[0] });
  if (DRY_RUN) { console.log('[dry-run] card', JSON.stringify(blocks).slice(0, 1500)); return; }
  const root = rootIdOf(t);
  if (!root) throw new Error('record thread root missing');
  await workspace('POST', `/rooms/${ROOM}/messages/ui`, { fallback_text: fallback, blocks, parent_id: root });
}

/** Link to a calendar record's thread, for messages. */
const recordLink = (entity: string, recordId: string, label: string) =>
  `[${label.replace(/[[\]]/g, '')}](/workspaces/${WS}/rooms/${ROOM}/threads/pending/app_record/${encodeURIComponent(`${CAL}/${entity}/${recordId}`)})`;

/** Last run's saved state, or an empty object on the first run. */
async function lastState(): Promise<any> {
  const g: any = await state.get({ view: 'latest' });
  return g?.found && g.state ? g.state : {};
}
/** Save this run's state; a dry run never saves. A save that is not confirmed fails the run. */
async function saveState(value: Record<string, unknown>) {
  if (DRY_RUN) { console.log('[dry-run] state not saved', JSON.stringify(value).slice(0, 300)); return; }
  const s: any = await state.set(value);
  if (!s?.saved) throw new Error('state not saved');
}
/** Post one message in this Automation's Room; a dry run prints it instead. */
async function post(text: string) {
  if (DRY_RUN) { console.log('[dry-run] message not posted:\n' + text); return; }
  await sendMessage(text); // a failed post fails the run, so it shows in run history
}
// ===== End of shared helpers. =====

// Launch reminders: every morning, the launches going out today and in the next 3 days, with what each will post.
// Schedule: cron "0 9 * * *" in TIME_ZONE. Guide: ../../references/reminders.md.
// Read only on the calendar. Writes one message in the Room, or nothing when no launch is due.
const TIME_ZONE = '__TIME_ZONE__'; // the team's planning time zone, e.g. 'America/Los_Angeles'
const DAYS_AHEAD = 3; // remind on the day and 1, 2 and 3 days before
const MENTION = '@room'; // who the reminder addresses; a person's mention or '' for none
const SKIP_STATUS = new Set(['posted', 'dropped']);
const PLATFORM: Record<string, string> = { x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', newsletter: 'Newsletter', email: 'Existing-user email' };
const ACCOUNT: Record<string, string> = { brand: 'company account', founder: 'founder account', creator: 'creator account', partner: 'partner account' };
const STATUS: Record<string, string> = { idea: 'idea', planned: 'planned', in_production: 'in production', ready: 'ready to post' };

const ymdIn = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
const weekday = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const timeIn = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const clip = (t: string, n = 140) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const URL_RE = /https?:\/\/[^\s)\]]+/g;

/** What the post will say: the hook, else the first paragraph of the content. */
function copyOf(d: any): string | null {
  const hook = String(d.hook ?? '').trim();
  if (hook) return clip(hook);
  const first = String(d.content ?? '').split(/\n\s*\n/)[0].trim();
  return first ? clip(first) : null;
}
/** Asset links (markdown or bare URLs) from the assets field, at most three. */
function assetsOf(d: any): string | null {
  const raw = String(d.assets ?? '').trim();
  if (!raw) return null;
  const md = [...raw.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map((m) => `[${m[1]}](${m[2]})`);
  // Bare links: web URLs and workspace file links (/preview/...), cut at spaces and list punctuation.
  const bare = md.length ? [] : (raw.match(/(?:https?:\/\/|\/preview\/)[^\s)\]，；,;]+/g) ?? []).map((u, i) => `[asset ${i + 1}](${u})`);
  const all = [...md, ...bare];
  if (!all.length) return clip(raw, 100);
  return all.slice(0, 3).join(', ') + (all.length > 3 ? ` and ${all.length - 3} more` : '');
}
const linkOf = (d: any): string | null => (String(d.cta ?? '').match(URL_RE)?.[0] ?? (String(d.lp_url ?? '').trim() || null));

const today = ymdIn(NOW);
const launches = await listAll('launches');
const due = launches
  .map((r) => ({ r, d: r.data ?? {}, date: r.data?.launch_date ? String(r.data.launch_date).slice(0, 10) : null }))
  .filter((x) => x.date && !SKIP_STATUS.has(x.d.status) && dayDiff(today, x.date) >= 0 && dayDiff(today, x.date) <= DAYS_AHEAD)
  .sort((a, b) => a.date!.localeCompare(b.date!) || String(a.d.post_time ?? '').localeCompare(String(b.d.post_time ?? '')));

if (!due.length) {
  console.log(`no launch due between ${today} and ${DAYS_AHEAD} days ahead`);
} else {
  const lines: string[] = [`${MENTION ? MENTION + ' ' : ''}Launch reminder (dates in ${TIME_ZONE})`.trim()];
  let group = '';
  for (const { r, d, date } of due) {
    const n = dayDiff(today, date!);
    const head = n === 0 ? `**Today, ${weekday(date!)}**` : `**In ${n} day${n > 1 ? 's' : ''}, ${weekday(date!)}**`;
    if (head !== group) { lines.push('', head); group = head; }
    const bits = [PLATFORM[d.platform] ?? d.platform ?? 'platform not set', d.account ? (ACCOUNT[d.account] ?? d.account) : 'account not set', STATUS[d.status] ?? d.status ?? 'no status'];
    if (d.post_time) bits.push(timeIn(d.post_time));
    lines.push(`- ${recordLink('launches', r.record_id, String(d.title ?? 'Untitled'))}: ${bits.join(', ')}`);
    const copy = copyOf(d), assets = assetsOf(d), link = linkOf(d);
    lines.push(`  - Copy: ${copy ?? 'still empty'}`);
    lines.push(`  - Assets: ${assets ?? 'still empty'}`);
    lines.push(`  - Link: ${link ?? 'no link'}`);
    if (!Array.isArray(d.owner) || !d.owner.length) lines.push('  - Owner not set');
    if (d.status === 'idea') lines.push('  - Still an idea: decide whether it goes out.');
  }
  await post(lines.join('\n'));
}
console.log(JSON.stringify({ today, due: due.length }));
