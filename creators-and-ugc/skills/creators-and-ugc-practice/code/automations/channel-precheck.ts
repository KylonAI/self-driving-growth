// ===== Shared helpers: identical in every template in this folder (see ../../SKILL.md). =====
// Fill every __PLACEHOLDER__ before saving. Never paste a credential value into the code: the Automation runtime
// injects its own credential, and mailboxes are reached through a Connection.
import { ctx, proxy, state, sendMessage } from '@kylon/workflow-sdk';

const WS = '__WORKSPACE_ID__';
const DESK = '__DEAL_DESK_APP_ID__'; // the deal desk App (skills/deal-desk-template-source)
const ROOM = '__CREATOR_ROOM_ID__'; // the Room the deal desk lives in; each creator's thread is bound to their record here
const MODEL = '__MODEL__'; // a fast Claude model for short reading tasks
const RUNTIME_CREDENTIAL_ENV = '__RUNTIME_CREDENTIAL_ENV__'; // variable name from `workflow help` (Data APIs)
// Rehearsal switch: true reads everything (the desk, the mailbox, public data, the model) and writes nothing: no desk
// writes, no messages or cards, no Connection tool that changes anything, no saved state. Each skipped write is logged.
const DRY_RUN = true; // ships on: switch to false after the first reviewed run

const PX = (process.env.PROXY_API_BASE || '').replace(/\/$/, '');
const P2 = (process.env.P2_API_BASE || '').replace(/\/$/, '');
const runtimeIdentity = (): string => process.env[RUNTIME_CREDENTIAL_ENV] || '';
const proxyHeaders = () => Object.fromEntries([['x-api-key', runtimeIdentity()]]);
const authHeaders = () => Object.fromEntries([['Authorization', 'Bearer ' + runtimeIdentity()]]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOW = new Date(ctx.now()).getTime();
const TODAY = new Date(NOW).toISOString().slice(0, 10);

/** Run one tool of a Connection (read tools only in these templates). Rate limits and server errors are retried. */
async function tool(connection: string, name: string, args: Record<string, unknown>): Promise<any> {
  if (DRY_RUN && /SEND|CREATE|DELETE|REPLY|UPDATE|PATCH|MODIFY|MOVE|TRASH|ADD_|REMOVE_/i.test(name)) {
    console.log('[dry-run] skipped tool', name);
    return { successful: true, data: {}, dry_run: true };
  }
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${PX}/proxy/tools/execute`, {
      method: 'POST',
      headers: { ...proxyHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ connection_id: connection, tool: name, arguments: args }),
      signal: AbortSignal.timeout(90_000),
    });
    if ((r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(3000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error(`${name} ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const b: any = await r.json();
    if (b?.successful === false) throw new Error(`${name}: ${String(b?.error ?? '').slice(0, 200)}`);
    return b;
  }
}

/** Call the deal desk App's API. A 404 returns null: "not found" is an answer, not a failure. */
async function desk(method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<any> {
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] desk', method, path, JSON.stringify(body ?? null).slice(0, 1500));
    return { dry_run: true };
  }
  const r = await fetch(`${P2}/workspaces/${WS}/apps/${DESK}/api`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, path, query, ...(body !== undefined ? { body } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  const resp = j?.result?.response ?? j?.response;
  if (resp?.status === 404) return null;
  if (!r.ok || !resp?.ok) throw new Error(`desk ${method} ${path}: ${r.status}/${resp?.status ?? ''} ${JSON.stringify(resp?.body ?? resp?.text ?? '').slice(0, 200)}`);
  return resp.body;
}

/** Every creator on the desk, page by page, as flat objects with their record id in `id`. */
async function creators(): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const b = await desk('GET', '/api/creators', undefined, { limit: '500', ...(cursor ? { cursor } : {}) });
    out.push(...(b?.records ?? []).map((r: any) => ({ ...(r.data ?? {}), id: r.record_id ?? r.data?.id })));
    if (!b?.pagination?.has_more) return out;
    cursor = b.pagination.next_cursor;
  }
  throw new Error('creators: pagination did not end');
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

/** Post text in a creator's own thread (bound to their desk record; created on first use). Returns the root id. */
async function postInCreatorThread(recordId: string, text: string, mentions: string[] = []): Promise<string | null> {
  const target = [DESK, 'creators', recordId].map(encodeURIComponent).join('/');
  const b = await workspace('POST', `/rooms/${ROOM}/agent/threads`, { target_type: 'app_record', target_id: target, text, mentions });
  return rootIdOf(b);
}

/** One tool-free model call over supplied material. Returns the parsed JSON object, or null. */
async function modelJson(system: string, input: unknown, maxTokens = 800): Promise<any | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await proxy.fetch('/proxy/anthropic-vertex/v1/messages', {
        method: 'POST',
        headers: { 'anthropic-version': '2023-06-01' },
        body: { model: MODEL, max_tokens: maxTokens, system: system + '\nReturn exactly one JSON object and nothing else.', messages: [{ role: 'user', content: JSON.stringify(input) }] },
        timeoutMs: 60_000,
      });
      const out: any = await res.json();
      const text = (out?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
      const a = text.indexOf('{');
      const z = text.lastIndexOf('}');
      if (a >= 0 && z > a) return JSON.parse(text.slice(a, z + 1));
    } catch (e) { if (attempt === 1) console.error('model', String(e).slice(0, 200)); }
    await sleep(3000);
  }
  return null;
}

/** Post one message in this Automation's Room; a dry run prints it instead. */
async function post(text: string) {
  if (DRY_RUN) { console.log('[dry-run] message not posted:\n' + text); return; }
  await sendMessage(text);
}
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
const money = (n: number | null | undefined) => (n == null ? 'n/a' : `$${Math.round(n).toLocaleString('en-US')}`);
const fmt = (n: number | null | undefined) => (n == null ? 'n/a' : Math.round(n).toLocaleString('en-US'));
// ===== End of shared helpers. =====

// Channel pre-check: every hour, new YouTube candidates on the desk get the free fake-views pre-check before anyone
// spends money on a paid check or a price talk. Reads public data only; writes check_status, check_note, subscribers and
// median views on the creator. Schedule: cron "15 * * * *". Guide: ../../references/channel-checks.md.
const MAX_PER_RUN = 5; // channels checked per run (each costs a few public-data calls)
const RATIO_HEALTHY_MAX = 100; // views per like above this looks like bought views (veto)
const RATIO_LOW = 50; // below this is unusual but not a veto
const MIN_SUBS = 100_000; // reach references only, never a veto
const MIN_AVG_VIEWS = 10_000;
const SETTLED_HOURS = 48; // a video counts once it is this old
const LONG_SECONDS = 180; // Shorts and clips under 3 minutes are left out when the length is known
const RETRY_DAYS = 7; // a channel that could not be judged waits this long before the next try

/** One public-data read through the Kylon data catalog, retried once. */
async function data(endpoint: string, params: Record<string, unknown>, asQuery = false): Promise<any> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await proxy.treg(endpoint, asQuery ? { query: params, timeoutMs: 90_000 } : { body: params, timeoutMs: 90_000 });
      return r.output;
    } catch (e) { last = e; await sleep(4000); }
  }
  throw new Error(`${endpoint}: ${String((last as any)?.message ?? last).slice(0, 200)}`);
}
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Three or more uploads whose views sit within 2% of each other: a sign of package-bought views. */
function nearIdentical(views: number[]): number[] {
  const s = [...views].sort((a, b) => a - b);
  for (let i = 0; i < s.length; i++) {
    const group = s.filter((v) => Math.abs(v - s[i]) / Math.max(s[i], 1) <= 0.02);
    if (group.length >= 3) return group;
  }
  return [];
}
function channelKey(url: string): string | null {
  const m = String(url ?? '').match(/(UC[\w-]{22})|youtube\.com\/(@[\w.-]+)/);
  return m ? m[1] || m[2] : null;
}

type Verdict = { status: 'basic_pass' | 'failed' | 'unchecked'; note: string; subscribers: number | null; median: number | null };
/** The pre-check verdict from the latest settled videos (pure, so it can be tested). */
function judge(videos: Array<{ views: number | null; likes: number | null }>, subscribers: number | null): Verdict {
  const views = videos.map((v) => v.views ?? 0).filter((v) => v > 0);
  const ratios = videos.filter((v) => v.views && v.likes).map((v) => v.views! / v.likes!);
  const mr = median(ratios);
  const mv = median(views);
  if (views.length < 5) return { status: 'unchecked', note: `only ${views.length} settled videos; not enough to judge`, subscribers, median: mv };
  const notes: string[] = [];
  if (mr == null) notes.push('likes hidden');
  else notes.push(`views per like ${Math.round(mr)}:1`);
  const flat = nearIdentical(views);
  if (flat.length) notes.push(`${flat.length} uploads within 2% of each other`);
  // Likes that barely move while views swing widely: another sign of a views package.
  const cv = (xs: number[]) => { if (xs.length < 5) return null; const m = xs.reduce((a, b) => a + b, 0) / xs.length; return m ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) / m : null; };
  const likes = videos.map((v) => v.likes ?? 0).filter((v) => v > 0);
  const cvL = cv(likes), cvV = cv(views);
  const stuckLikes = cvL != null && cvV != null && cvL < 0.1 && cvV > 0.25;
  if (stuckLikes) notes.push('likes do not move with views');
  if (subscribers != null && subscribers < MIN_SUBS) notes.push(`${fmt(subscribers)} subscribers`);
  if (mv != null && mv < MIN_AVG_VIEWS) notes.push(`median ${fmt(mv)} views`);
  if (mr != null && mr > RATIO_HEALTHY_MAX) return { status: 'failed', note: `Looks bought: ${notes.join(', ')} (healthy is ${RATIO_LOW} to ${RATIO_HEALTHY_MAX}:1).`, subscribers, median: mv };
  const doubts = flat.length || stuckLikes || mr == null || (mr != null && mr < RATIO_LOW);
  return { status: 'basic_pass', note: `${doubts ? 'Passed with doubts' : 'Clean'} on the free pre-check: ${notes.join(', ')}. Run the paid hourly-views check before agreeing a price.`, subscribers, median: mv };
}

const todo = (await creators()).filter((c) => (c.check_status ?? 'unchecked') === 'unchecked' && ['listed', 'sent', 'replied', 'quoted'].includes(c.stage) && channelKey(c.channel_url) && c.decision !== 'drop');
const S = await lastState();
const attempts: Record<string, number> = S.attempts ?? {};
const tried: Record<string, string> = S.tried ?? {}; // record id -> last day a check ran but could not judge
const fresh = todo.filter((c) => !tried[c.id] || (NOW - Date.parse(tried[c.id])) / 86_400_000 >= RETRY_DAYS);
let checked = 0, failed = 0, runs = 0;
for (const c of fresh) {
  if (runs >= MAX_PER_RUN) break; // every attempt counts, judged or not, so the queue keeps moving
  if ((attempts[c.id] ?? 0) >= 2) continue; // two failed reads: leave it for a person
  runs++;
  attempts[c.id] = (attempts[c.id] ?? 0) + 1;
  try {
    const key = channelKey(c.channel_url)!;
    const prof = await data('treg.youtube.channel.profile', { channel_id: key });
    const list = ((await data('treg.youtube.channel.videos', { channel_id: prof?.channel_id ?? key }))?.videos ?? []).slice(0, 30);
    const videos: Array<{ views: number | null; likes: number | null }> = [];
    for (const v of list) {
      if (videos.length === 10) break;
      const d = await data('scrapecreators.youtube.video.detail', { url: `https://www.youtube.com/watch?v=${v.video_id}` }, true).catch(() => null);
      if (!d?.publishDate || NOW - Date.parse(d.publishDate) < SETTLED_HOURS * 3600_000) continue;
      const secs = d.durationMs != null ? Number(d.durationMs) / 1000 : NaN; // the detail call returns the length in ms
      if (Number.isFinite(secs) && secs < LONG_SECONDS) continue; // a Short: judged on long videos only
      videos.push({ views: d.viewCountInt ?? null, likes: d.likeCountInt ?? null });
    }
    const v = judge(videos, prof?.subscribers ?? null);
    const patch: Record<string, unknown> = { check_status: v.status, check_note: v.note.slice(0, 480) };
    if (v.subscribers != null) patch.subscribers = v.subscribers;
    if (v.median != null && !c.median_views) { patch.median_views = Math.round(v.median); patch.views_measured_on = TODAY; }
    await desk('PATCH', `/api/creators/${c.id}`, { data: patch });
    delete attempts[c.id];
    if (v.status === 'unchecked') tried[c.id] = TODAY; else delete tried[c.id];
    checked++;
    if (v.status === 'failed') failed++;
  } catch (e) { console.error(`${c.name}: ${String((e as Error).message).slice(0, 200)}`); }
}
await saveState({ attempts, tried });
console.log(JSON.stringify({ waiting: todo.length, checked, failed }));
