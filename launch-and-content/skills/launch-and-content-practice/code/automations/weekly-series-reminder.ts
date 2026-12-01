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

// Weekly series reminder: every Monday, make sure this week's recurring posts (for example a feature post and an
// integration post) have a calendar record, then tell each series owner what is still open this week and how last
// week's went. Schedule: cron "0 10 * * 1" in TIME_ZONE. Guide: ../../references/reminders.md.
// Creates calendar records only when a week's record is missing; never edits or deletes existing ones.
const TIME_ZONE = '__TIME_ZONE__'; // the team's planning time zone, e.g. 'Asia/Singapore' or 'America/Los_Angeles'
type Series = {
  key: string; // stable id, used in state
  name: string; // shown in titles and the message, e.g. 'Feature post'
  titleMatch: string; // a phrase that identifies the series in a launch title, matched without case
  launchType: string; // the launch_type option the series uses, e.g. 'feature' or 'integration'
  owner: string; // the owner's workspace user id
  account: string; // posting account option, e.g. 'brand'
  platform: string; // 'x', 'linkedin', ...
  numbered?: boolean; // titles carry #1, #2 ... (the next number is the highest so far plus one)
  brief: string; // one or two sentences written into a new record's content
};
const SERIES: Series[] = __SERIES__;
if (!SERIES.length) { console.log('no series configured; nothing to do'); process.exit(0); }
// e.g. [{ key: 'feature', name: 'Feature post', titleMatch: 'feature post', launchType: 'feature', owner: 'user_xxx',
//         account: 'brand', platform: 'x', brief: 'Weekly feature post. Which feature and which day are still open.' }]
const DAY = 86_400_000;

const localYmd = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(NOW));
const localDay = Date.parse(localYmd + 'T00:00:00Z'); // today in the team's time zone, as a UTC date
const dow = (new Date(localDay).getUTCDay() + 6) % 7; // Monday = 0
const monday = localDay - dow * DAY;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const md = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
type Week = { key: string; from: string; to: string; label: string };
const thisWeek: Week = { key: ymd(monday), from: ymd(monday), to: ymd(monday + 6 * DAY), label: `week of ${ymd(monday)}` }; // ISO date: unique across years
const lastWeek: Week = { key: ymd(monday - 7 * DAY), from: ymd(monday - 7 * DAY), to: ymd(monday - DAY), label: `week of ${ymd(monday - 7 * DAY)}` };

const launches = await listAll('launches');
const S = await lastState();
S.weeks = S.weeks ?? {};
const byId = new Map(launches.map((r) => [r.record_id, r]));
const title = (r: any) => String(r?.data?.title ?? '');
const dateOf = (r: any) => (r?.data?.launch_date ? String(r.data.launch_date).slice(0, 10) : null);
const inWeek = (r: any, w: Week) => { const d = dateOf(r); return !!d && d >= w.from && d <= w.to; };
const matches = (r: any, s: Series) => title(r).toLowerCase().includes(s.titleMatch.toLowerCase());
const ownedBy = (r: any, user: string) => Array.isArray(r?.data?.owner) && r.data.owner.some((o: any) => (o?.id ?? o) === user);

/** A week's record: the one this Automation made for it, else one tagged with the week, else one of the series dated
 *  in the week, else one of the owner's launches of the same type dated in the week. */
function findFor(s: Series, w: Week) {
  const saved = S.weeks[w.key]?.[s.key];
  if (saved && byId.has(saved)) return byId.get(saved);
  return launches.find((r) => matches(r, s) && title(r).includes(w.label))
    ?? launches.find((r) => matches(r, s) && inWeek(r, w))
    ?? launches.find((r) => r?.data?.launch_type === s.launchType && ownedBy(r, s.owner) && r?.data?.status !== 'dropped' && inWeek(r, w))
    ?? null;
}
function nextNumber(s: Series) {
  let max = 0;
  const re = new RegExp(s.titleMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*#(\\d+)', 'i');
  for (const r of launches) { const m = title(r).match(re); if (m) max = Math.max(max, Number(m[1])); }
  return max + 1;
}
function openItems(r: any) {
  const items: string[] = [];
  if (r?.data?.status === 'idea' && /\(topic open\)/.test(title(r))) items.push('topic not decided');
  if (!dateOf(r)) items.push('day not set');
  if (!String(r?.data?.hook ?? '').trim()) items.push('no hook yet');
  return items;
}
const fmt = (n: unknown) => (typeof n === 'number' ? n.toLocaleString('en-US') : null);

const week = (S.weeks[thisWeek.key] = S.weeks[thisWeek.key] ?? {});
const created: string[] = [];
const perOwner = new Map<string, string[]>();
for (const s of SERIES) {
  let rec = findFor(s, thisWeek);
  if (!rec) {
    const data: Record<string, unknown> = {
      title: `${s.name}${s.numbered ? ` #${nextNumber(s)}` : ''} · ${thisWeek.label} (topic open)`,
      platform: s.platform, scale: 'small', launch_type: s.launchType, account: s.account, status: 'idea', owner: [s.owner],
      content: s.brief, notes: `${ymd(NOW)}: created by the weekly series reminder. Set the post date once it is decided.`,
    };
    const b = await cal('POST', '/api/launches', { data });
    const id = DRY_RUN ? `dry-${s.key}` : (b?.record_id ?? b?.data?.id);
    if (!id) throw new Error(`creating the ${s.name} record returned no id`);
    rec = { record_id: id, data };
    byId.set(id, rec); launches.push(rec);
    created.push(s.name);
  }
  week[s.key] = rec.record_id;
  const open = openItems(rec);
  const lines = perOwner.get(s.owner) ?? [];
  lines.push(`- ${s.name}: ${recordLink('launches', rec.record_id, title(rec))}, ${open.length ? open.join(', ') : 'all set'}${created.includes(s.name) ? ' (new record, just created)' : ''}`);
  const last = findFor(s, lastWeek);
  if (!last) lines.push(`- Last week's ${s.name}: not found in the calendar`);
  else if (last.data?.status === 'posted') {
    const bits = [last.data?.post_url ? null : 'post link missing', fmt(last.data?.views) ? `${fmt(last.data.views)} views` : 'views not in yet', last.data?.signups != null ? `${fmt(last.data.signups)} signups` : null].filter(Boolean);
    lines.push(`- Last week's ${s.name}: ${recordLink('launches', last.record_id, title(last))} posted, ${bits.join(', ')}`);
  } else lines.push(`- Last week's ${s.name}: ${recordLink('launches', last.record_id, title(last))} not posted (${last.data?.status ?? 'no status'})`);
  perOwner.set(s.owner, lines);
}

const msg: string[] = [];
for (const [owner, lines] of perOwner) msg.push(`@${owner} this week's recurring posts (${md(monday)} to ${md(monday + 6 * DAY)}):`, ...lines, '');
await post(msg.join('\n').trim());
// Post first, then save: a failed post leaves the state as it was, and the records found again next run are reused.
await saveState(S);
console.log(JSON.stringify({ week: thisWeek.key, created }));
