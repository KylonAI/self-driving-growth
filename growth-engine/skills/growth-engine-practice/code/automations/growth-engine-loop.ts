// ===== Shared helpers: identical to the shared helper block of launch-and-content/skills/launch-and-content-practice. =====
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

// ===== Growth engine loop: one card a day that walks the five steps for the next launch against the team's goal. =====
// Signal, then Find, then Spread, then Amplify, then Convert. Each step is run by its own template in another module; this
// loop reads what they left in the Apps and says, per step, where the launch stands and the one next action, so the team
// sees which step is holding the goal back. It reads the Launch Calendar (launches and creator rows, filled by
// launch-numbers.ts, partner-quote-kit.ts and quote-graph.ts) and, if set, the Account map App (account-map.ts). It
// writes nothing to any App, starts no other Automation, and posts nothing on any platform: the card is the output.
// Schedule: cron "0 9 * * *" (daily, before the launch stand-up). Guide: ../../references/engine-loop.md.

const MAP = '__ACCOUNT_MAP_APP_ID__'; // the Account map App from creators-and-ugc (account-map.ts); '' if not set up
// The goal the loop measures against: signups from launches in a rolling 7 days, and the launches a week it takes.
const GOAL = { signups_7d: __GOAL_SIGNUPS_7D__, launches_per_week: __GOAL_LAUNCHES_PER_WEEK__ };
const LOOK_AHEAD_DAYS = 7;   // the "next launch" is the first X launch in the next 7 days that is not dropped
const PAID_DEALS = ['package', 'per_post', 'monthly'];
const QUOTE_INTERACTIONS = ['qt', 'qt_plus'];
const READY_STATUSES = ['confirmed', 'briefed', 'draft_review', 'scheduled']; // same as partner-quote-kit.ts
const MAP_STALE_DAYS = 16;      // account-map re-reads each seed every 14 days; 2 days of slack

/** Read every record of one entity of the Account map App (read only). */
async function mapList(entity: 'accounts' | 'ties'): Promise<any[] | null> {
  if (!MAP || MAP.startsWith('__')) return null;
  const out: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const r = await fetch(`${P2}/workspaces/${WS}/apps/${MAP}/api`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'GET', path: `/api/kylon/entities/${entity}/records`, query: { limit: '200', ...(cursor ? { cursor } : {}) } }),
      signal: AbortSignal.timeout(60_000),
    });
    const j: any = await r.json().catch(() => null);
    const resp = j?.result?.response ?? j?.response;
    if (!r.ok || !resp?.ok) throw new Error(`account map ${entity}: ${r.status}/${resp?.status ?? ''}`);
    out.push(...(resp.body?.records ?? []).map((x: any) => x.data ?? {}));
    if (!resp.body?.pagination?.has_more) return out;
    cursor = resp.body.pagination.next_cursor;
  }
  throw new Error(`account map ${entity}: pagination did not end`);
}

const DAY = 86_400_000;
const dateMs = (v: unknown) => { const t = Date.parse(String(v ?? '').slice(0, 10)); return Number.isFinite(t) ? t : NaN; };
const n0 = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const shortTitle = (t: string) => { const s = String(t ?? '').split(/[:(]/)[0].trim(); return s.length > 40 ? s.slice(0, 40) : s; };
type Step = { name: string; state: 'ok' | 'open' | 'blocked' | 'n/a'; line: string; next: string };
const mark = (s: Step['state']) => (s === 'ok' ? 'Done' : s === 'open' ? 'In progress' : s === 'blocked' ? 'Needs a person' : 'Not set up');

// ---------- read ----------
const launches = (await listAll('launches')).filter((l) => (l.data?.platform ?? 'x') === 'x' && l.data?.status !== 'dropped');
const rows = await listAll('launch_creators');
const gaps: string[] = [];
let accounts: any[] | null = null, ties: any[] | null = null;
try { accounts = await mapList('accounts'); ties = await mapList('ties'); } catch (e) { gaps.push(`Account map not read (${String((e as Error).message).slice(0, 60)})`); }

const next = launches.filter((l) => { const d = dateMs(l.data?.launch_date); return d >= NOW - DAY && d <= NOW + LOOK_AHEAD_DAYS * DAY && l.data?.status !== 'posted'; })
  .sort((a, b) => dateMs(a.data.launch_date) - dateMs(b.data.launch_date))[0] ?? null;
const lastPosted = launches.filter((l) => l.data?.status === 'posted' && dateMs(l.data?.launch_date) >= NOW - 8 * DAY)
  .sort((a, b) => dateMs(b.data.launch_date) - dateMs(a.data.launch_date))[0] ?? null;
const week = launches.filter((l) => l.data?.status === 'posted' && dateMs(l.data?.launch_date) >= NOW - 7 * DAY);
const signups7 = week.reduce((s, l) => s + n0(l.data?.signups_7d ?? l.data?.signups), 0);

// ---------- the five steps ----------
const steps: Step[] = [];
// 1. Signal: the next launch has a hook and an angle (from the radars or a person), and the pipeline is full enough.
const ideas = launches.filter((l) => ['idea', 'planned'].includes(l.data?.status) && dateMs(l.data?.launch_date) <= NOW + 14 * DAY).length;
if (!next) steps.push({ name: 'Signal', state: 'blocked', line: `No X launch in the next ${LOOK_AHEAD_DAYS} days; ${ideas} ideas or planned launches in the next two weeks.`, next: 'Pick a signal from the radars (competitor feed, X signals) and put a launch on the calendar with a date.' });
else if (!String(next.data?.hook ?? '').trim() || !next.data?.angle) steps.push({ name: 'Signal', state: 'open', line: `${shortTitle(next.data.title)} on ${String(next.data.launch_date).slice(0, 10)} has no ${!String(next.data?.hook ?? '').trim() ? 'hook' : 'angle'} yet.`, next: 'Write the hook and set the angle from what the radars show is moving this week.' });
else steps.push({ name: 'Signal', state: 'ok', line: `${shortTitle(next.data.title)} on ${String(next.data.launch_date).slice(0, 10)}, angle ${next.data.angle}.`, next: 'Nothing; keep the radars running.' });

// 2. Find: the account map exists and is fresh, and the launch has people from it.
const target = next ? rows.filter((r) => r.data?.launch_id === next.record_id) : [];
if (!accounts) steps.push({ name: 'Find', state: 'n/a', line: 'No Account map App set.', next: 'Set up account-map.ts in creators-and-ugc with your seed accounts.' });
else {
  const seeds = accounts.filter((a) => a.seed === true || a.seed === 'true');
  const withData = seeds.filter((s) => s.follows_read_at && s.follows_status !== 'unavailable').length;
  const strong = accounts.filter((a) => ['S', 'A', 'B'].includes(String(a.tier))).length;
  // account-map reads one seed's follows per run and re-reads each seed every 14 days, so the newest
  // follows_read_at tells whether it is still running (rows whose counts did not change are not rewritten).
  const latest = Math.max(0, ...seeds.map((s) => Date.parse(s.follows_read_at || '') || 0));
  const stale = !latest || NOW - latest > MAP_STALE_DAYS * DAY;
  steps.push({ name: 'Find', state: !seeds.length ? 'blocked' : stale ? 'open' : target.length ? 'ok' : 'open',
    line: `${seeds.length} seeds (${withData} read), ${strong} accounts at B or above, ${ties?.length ?? 0} ties; ${target.length} creator rows on the next launch.`,
    next: !seeds.length ? 'Add seed accounts to the Account map App.' : stale ? `No seed has been read in ${MAP_STALE_DAYS} days; check the account-map Automation.` : target.length ? 'Nothing.' : 'Add creator rows to the next launch from the S, A and B accounts.' });
}

// 3. Spread: paid partners set to quote have a draft, and confirmed ones are briefed.
const partners = target.filter((r) => PAID_DEALS.includes(r.data?.deal));
const quoters = partners.filter((r) => QUOTE_INTERACTIONS.includes(r.data?.interaction));
// partner-quote-kit only drafts for partners in these statuses, so only they count as missing a draft.
const draftable = quoters.filter((r) => READY_STATUSES.includes(r.data?.status));
const noDraft = draftable.filter((r) => !String(r.data?.draft ?? '').trim()).length;
const notConfirmed = partners.filter((r) => ['candidate', 'to_contact', 'contacted', 'negotiating'].includes(r.data?.status)).length;
if (!next) steps.push({ name: 'Spread', state: 'n/a', line: 'No next launch.', next: 'Nothing until a launch is on the calendar.' });
else if (!partners.length) steps.push({ name: 'Spread', state: 'open', line: 'No paid partners on the next launch.', next: 'Add partners on the launch and agree terms on the deal desk.' });
else steps.push({ name: 'Spread', state: noDraft || notConfirmed ? 'open' : 'ok',
  line: `${partners.length} paid partners, ${quoters.length} set to quote, ${quoters.length - noDraft} with a draft, ${notConfirmed} not confirmed yet.`,
  next: noDraft ? 'partner-quote-kit.ts writes the missing drafts once the launch is Ready to post; the owner reviews and sends them.' : notConfirmed ? 'Confirm or drop the open partners.' : 'Send each partner their draft; they post it themselves with the paid partnership label.' });

// 4. Amplify: the last posted launch has a quote graph and partner quotes are counted.
if (!lastPosted) steps.push({ name: 'Amplify', state: 'n/a', line: 'No X launch posted in the last 8 days.', next: 'Nothing until a launch goes out.' });
else {
  const note = String(lastPosted.data?.data_note ?? '');
  const mine = rows.filter((r) => r.data?.launch_id === lastPosted.record_id && PAID_DEALS.includes(r.data?.deal));
  const live = mine.filter((r) => r.data?.post_url).length;
  const quoteViews = mine.reduce((s, r) => s + n0(r.data?.views), 0);
  steps.push({ name: 'Amplify', state: note.startsWith('Quote graph') ? (live < mine.length ? 'open' : 'ok') : 'open',
    line: `${shortTitle(lastPosted.data.title)}: ${live} of ${mine.length} paid partners have a live post (${fmt(quoteViews)} views). ${note.startsWith('Quote graph') ? note : 'No quote graph yet.'}`,
    next: !note.startsWith('Quote graph') ? 'Check the quote-graph Automation; its first card comes 1 hour after the post.' : live < mine.length ? 'Follow up with the partners whose post is not live.' : 'Look at the quotes that were quoted and reply from your own account by hand.' });
}

// 5. Convert: signups from the week's launches against the goal.
const goalOk = signups7 >= GOAL.signups_7d && week.length >= GOAL.launches_per_week;
steps.push({ name: 'Convert', state: goalOk ? 'ok' : 'open',
  line: `${fmt(signups7)} signups from ${week.length} launches in the last 7 days; goal ${fmt(GOAL.signups_7d)} from ${GOAL.launches_per_week}.`,
  next: goalOk ? 'On goal; keep the cadence.' : week.length < GOAL.launches_per_week ? 'Fewer launches than the goal: move an idea to planned.' : 'Enough launches, too few signups: check the landing page and the CTA reply in the launch-numbers cards.' });

// ---------- one card ----------
const holding = steps.find((s) => s.state === 'blocked') ?? steps.find((s) => s.state === 'open');
const fallback = `Growth engine · ${new Date(NOW).toISOString().slice(0, 10)}: ${holding ? `${holding.name} is next: ${holding.next}` : 'every step is on track'}.`;
const blocks = [
  { type: 'markdown', content: `**Growth engine · ${new Date(NOW).toISOString().slice(0, 10)}**${next ? ` · next launch ${recordLink('launches', next.record_id, shortTitle(next.data.title))}` : ''}` },
  { type: 'stats', items: [
    { label: 'Signups, 7 days', value: fmt(signups7), hint: `goal ${fmt(GOAL.signups_7d)}` },
    { label: 'Launches, 7 days', value: fmt(week.length), hint: `goal ${GOAL.launches_per_week}` },
    { label: 'Step holding it back', value: holding?.name ?? 'None' },
  ] },
  { type: 'markdown', content: steps.map((s, i) => `**${i + 1}. ${s.name}** · ${mark(s.state)}\n${s.line}\nNext: ${s.next}`).join('\n\n') + (gaps.length ? `\n\n_Gaps: ${gaps.join('; ')}._` : '') },
];
// One card a day: a manual re-run on the same day does not post a second one.
const today = new Date(NOW).toISOString().slice(0, 10);
const prev = await lastState();
if (prev?.last_day === today) console.log(`card for ${today} already posted`);
else {
  if (next) await cardInRecordThread('launches', next.record_id, fallback, blocks);
  else await workspace('POST', `/rooms/${ROOM}/messages/ui`, { fallback_text: fallback, blocks });
  await saveState({ last_day: today, last_run_at: new Date(NOW).toISOString(), steps: steps.map((s) => [s.name, s.state]) });
}
console.log(JSON.stringify({ next: next?.record_id ?? null, steps: steps.map((s) => `${s.name}:${s.state}`), signups7, launches7: week.length, gaps }));
