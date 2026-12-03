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

// ===== Account map: who the people in a field follow, and how they are tied to each other. =====
// You keep seed accounts (practitioners in one field, for example the accounts on your own target list) as rows in the
// Account map App with `seed` ticked. Each run reads who the least recently read seeds follow on X, then rebuilds the map:
// every account followed by at least one seed gets `on_list` (how many seeds follow it), `on_list_share` and a tier, and
// every follow between two seeds becomes one row in `ties`. The message names counts and tiers only, never a handle:
// the seeds are the team's list and stay in their workspace. Read only on X; writes only to the Account map App.
// Schedule: cron "20 6 * * *" (daily). Guide: ../../references/account-map.md.

const MAP = '__ACCOUNT_MAP_APP_ID__'; // a Database App with the `accounts` and `ties` entities (references/account-map.md)
const SEEDS_PER_RUN = 15;     // seeds whose follows are read per run, least recently read first
const MAX_PAGES = 5;          // follow pages read per seed; a longer follow list is cut off and marked `capped`
const REFRESH_DAYS = 14;      // a seed's follows are read again after this many days
const MAX_ACCOUNTS = 300;     // non-seed accounts kept on the map, most followed by seeds first
const MAX_WRITES = 400;       // App writes per run; the rest are written next run
const GIVE_UP_AFTER = 3;      // a seed whose follows fail this many runs in a row is marked `unavailable`
// Tiers by the share of seeds (with follow data) that follow an account, the same ruler as code/scripts/list_reach.py.
// S, A and B also need at least MIN_COUNT seeds, so a small list cannot put an account in S with two follows.
const TIERS: [string, number][] = [['S', 0.135], ['A', 0.05], ['B', 0.017]];
const MIN_COUNT = 3;
const SMALL_LIST = 30;        // under this many seeds with follow data, the message says the tiers are rough

/** One public-data read through the Kylon data catalog. Retried once. */
async function data(endpoint: string, params: Record<string, unknown>, asQuery = false): Promise<any> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await proxy.treg(endpoint, asQuery ? { query: params, timeoutMs: 120_000 } : { body: params, timeoutMs: 120_000 });
      return r.output;
    } catch (e) { last = e; await sleep(4000); }
  }
  throw new Error(`${endpoint}: ${String((last as any)?.message ?? last).slice(0, 200)}`);
}

/** Call the Account map App's record API. A 404 returns null. Writes are skipped on a dry run. */
let writes = 0;
async function map(method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<any> {
  if (method !== 'GET') writes++;
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] map', method, path, JSON.stringify(body ?? null).slice(0, 300));
    return { dry_run: true };
  }
  const r = await fetch(`${P2}/workspaces/${WS}/apps/${MAP}/api`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, path, query, ...(body !== undefined ? { body } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  const resp = j?.result?.response ?? j?.response;
  if (resp?.status === 404) return null;
  if (!r.ok || !resp?.ok) throw new Error(`map ${method} ${path}: ${r.status}/${resp?.status ?? ''} ${JSON.stringify(resp?.body ?? resp?.text ?? '').slice(0, 200)}`);
  return resp.body;
}
async function listAll(entity: 'accounts' | 'ties'): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const b = await map('GET', `/api/kylon/entities/${entity}/records`, undefined, { limit: '200', ...(cursor ? { cursor } : {}) });
    out.push(...(b?.records ?? []).map((r: any) => ({ ...(r.data ?? {}), id: r.record_id ?? r.data?.id })));
    if (!b?.pagination?.has_more) return out;
    cursor = b.pagination.next_cursor;
  }
  throw new Error(`${entity}: pagination did not end`);
}

const norm = (h: unknown) => String(h ?? '').trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0].toLowerCase();
const validHandle = (h: string) => /^[a-z0-9_]{1,15}$/.test(h);
const parseFollows = (v: unknown): string[] | null => {
  if (Array.isArray(v)) return v.map(norm).filter(validHandle);
  if (typeof v !== 'string' || !v.trim()) return null;
  try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(norm).filter(validHandle) : null; } catch { return null; }
};
function tierOf(count: number, base: number): string {
  if (count <= 0) return 'D';
  const share = base ? count / base : 0;
  for (const [t, min] of TIERS) if (share >= min && count >= MIN_COUNT) return t;
  return 'C';
}

type Read = { handles: string[]; followers: Record<string, number>; capped: boolean };
/** Who one account follows on X, up to MAX_PAGES pages. */
async function follows(handle: string): Promise<Read> {
  const handles: string[] = [];
  const followers: Record<string, number> = {};
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await data('tikhub.x.twitter-web-fetch-user-followings', { screen_name: handle, ...(cursor ? { cursor } : {}) }, true);
    const d = res?.data ?? res;
    const list: any[] = d?.following;
    if (!Array.isArray(list)) throw new Error(`unexpected follows shape${d?.status ? ` (${String(d.status).slice(0, 40)})` : ''}`);
    for (const u of list) {
      const h = norm(u?.screen_name);
      if (!validHandle(h)) continue;
      handles.push(h);
      const n = num(u?.followers_count);
      if (n !== null) followers[h] = n;
    }
    const next = d?.next_cursor;
    if (!d?.more_users || !next || next === cursor) return { handles: [...new Set(handles)], followers, capped: false };
    cursor = String(next);
  }
  return { handles: [...new Set(handles)], followers, capped: true };
}
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ---------- read follows for the seeds that are due ----------
const S = await lastState();
S.fails = S.fails ?? {}; // seed record id -> failed runs in a row (ids only, never handles)
const rows = await listAll('accounts');
const isSeed = (r: any) => r.seed === true || r.seed === 'true';
const seeds = rows.filter((r) => isSeed(r) && validHandle(norm(r.handle)));
if (!seeds.length) {
  await post('Account map: no seed accounts yet. Add seeds as rows in the Account map App with `seed` ticked, then the next run reads who they follow.');
  process.exit(0);
}
const due = seeds
  .filter((r) => r.follows_status !== 'unavailable' && (!r.follows_read_at || NOW - Date.parse(r.follows_read_at) > REFRESH_DAYS * 86_400_000))
  .sort((a, b) => (Date.parse(a.follows_read_at || '1970-01-01') || 0) - (Date.parse(b.follows_read_at || '1970-01-01') || 0))
  .slice(0, SEEDS_PER_RUN);
const followerCount: Record<string, number> = {};
let readOk = 0, readFailed = 0, gaveUp = 0;
for (const s of due) {
  const h = norm(s.handle);
  try {
    const f = await follows(h);
    Object.assign(followerCount, f.followers);
    s.follows = f.handles; // in-memory copy used for this run's map
    s.follows_status = f.capped ? 'capped' : 'ok';
    s.follows_read_at = new Date(NOW).toISOString();
    await map('PATCH', `/api/kylon/entities/accounts/records/${s.id}`, { data: { follows: JSON.stringify(f.handles), follows_status: s.follows_status, follows_read_at: s.follows_read_at, follows_count: f.handles.length } });
    delete S.fails[s.id];
    readOk++;
  } catch (e) {
    readFailed++;
    S.fails[s.id] = (S.fails[s.id] ?? 0) + 1;
    console.error(`seed read failed (${S.fails[s.id]} in a row): ${String((e as Error).message).slice(0, 160)}`);
    if (S.fails[s.id] >= GIVE_UP_AFTER) {
      await map('PATCH', `/api/kylon/entities/accounts/records/${s.id}`, { data: { follows_status: 'unavailable', follows_read_at: new Date(NOW).toISOString() } });
      gaveUp++;
    }
  }
}

// ---------- rebuild the map ----------
const withData = seeds.filter((s) => s.follows_status !== 'unavailable' && parseFollows(s.follows) !== null);
const base = withData.length;
const seedSet = new Set(seeds.map((s) => norm(s.handle)));
const count = new Map<string, number>();
for (const s of withData) for (const h of new Set(parseFollows(s.follows)!)) if (h !== norm(s.handle)) count.set(h, (count.get(h) ?? 0) + 1);

const byHandle = new Map<string, any>();
for (const r of rows) if (validHandle(norm(r.handle))) byHandle.set(norm(r.handle), r);
const ranked = [...count.entries()].filter(([h]) => !seedSet.has(h))
  .sort((a, b) => b[1] - a[1] || (followerCount[b[0]] ?? num(byHandle.get(b[0])?.followers) ?? 0) - (followerCount[a[0]] ?? num(byHandle.get(a[0])?.followers) ?? 0));
const keep = new Set(ranked.slice(0, MAX_ACCOUNTS).map(([h]) => h));
const stamp = new Date(NOW).toISOString();
const tiers: Record<string, number> = { S: 0, A: 0, B: 0, C: 0 };
let created = 0, updated = 0, deferred = 0;
const changed = (r: any, d: Record<string, unknown>) => Object.entries(d).some(([k, v]) => k !== 'refreshed_at' && String(r?.[k] ?? '') !== String(v ?? ''));
async function upsert(h: string, d: Record<string, unknown>) {
  const r = byHandle.get(h);
  if (r && !changed(r, d)) return;
  if (writes >= MAX_WRITES) { deferred++; return; }
  if (r) { await map('PATCH', `/api/kylon/entities/accounts/records/${r.id}`, { data: d }); updated++; }
  else { await map('POST', '/api/kylon/entities/accounts/records', { data: { handle: h, seed: false, ...d } }); created++; }
}
// Seeds: marked `member`, with how many other seeds follow them.
for (const s of seeds) await upsert(norm(s.handle), { on_list: count.get(norm(s.handle)) ?? 0, on_list_share: base ? Math.round(((count.get(norm(s.handle)) ?? 0) / base) * 1000) / 10 : 0, tier: 'member', refreshed_at: stamp });
// Every non-seed account already on the map is refreshed (it may have dropped to D); new ones are added only from the top.
for (const h of new Set([...keep, ...rows.filter((r) => !isSeed(r)).map((r) => norm(r.handle)).filter(validHandle)])) {
  if (!byHandle.has(h) && !keep.has(h)) continue;
  const c = count.get(h) ?? 0;
  const t = tierOf(c, base);
  if (t in tiers) tiers[t]++;
  const d: Record<string, unknown> = { on_list: c, on_list_share: base ? Math.round((c / base) * 1000) / 10 : 0, tier: t, refreshed_at: stamp };
  if (followerCount[h] !== undefined) d.followers = followerCount[h];
  await upsert(h, d);
}

// ---------- ties between seeds ----------
const ties = await listAll('ties');
const tieKey = (a: string, b: string) => `${a}>${b}`;
const haveTie = new Map<string, any>();
for (const t of ties) haveTie.set(tieKey(norm(t.from_handle), norm(t.to_handle)), t);
const wantTie = new Set<string>();
const readFrom = new Set(withData.map((s) => norm(s.handle)));
for (const s of withData) for (const h of parseFollows(s.follows)!) if (seedSet.has(h) && h !== norm(s.handle)) wantTie.add(tieKey(norm(s.handle), h));
let tiesAdded = 0, tiesRemoved = 0;
for (const k of wantTie) {
  if (haveTie.has(k)) continue;
  if (writes >= MAX_WRITES) { deferred++; continue; }
  const [from, to] = k.split('>');
  await map('POST', '/api/kylon/entities/ties/records', { data: { from_handle: from, to_handle: to, seen_at: stamp } });
  tiesAdded++;
}
// A tie is removed only when its source seed has fresh follow data that no longer includes the target, or a side is no longer a seed.
for (const [k, t] of haveTie) {
  const [from, to] = k.split('>');
  const gone = !seedSet.has(from) || !seedSet.has(to) || (readFrom.has(from) && !wantTie.has(k));
  if (!gone) continue;
  if (writes >= MAX_WRITES) { deferred++; continue; }
  await map('DELETE', `/api/kylon/entities/ties/records/${t.id}`);
  tiesRemoved++;
}

// ---------- one message: counts and tiers only ----------
const lines = [
  `**Account map · ${TODAY}**`,
  `Seeds: ${seeds.length} (${base} with follow data). Read this run: ${readOk}${readFailed ? `, ${readFailed} failed and retried next run` : ''}${gaveUp ? `, ${gaveUp} marked unavailable` : ''}.`,
  `Accounts on the map: S ${tiers.S} · A ${tiers.A} · B ${tiers.B} (pass line) · C ${tiers.C}. Ties between seeds: ${wantTie.size}.`,
  `Changes: ${created} added, ${updated} updated, ties +${tiesAdded} / -${tiesRemoved}${deferred ? `, ${deferred} writes left for the next run` : ''}.`,
  base < SMALL_LIST ? `Under ${SMALL_LIST} seeds have follow data, so the tiers are rough.` : '',
  'Handles stay in the App; open it to see who is on the map.',
].filter(Boolean);
await post(lines.join('\n'));
await saveState({ last_run_at: stamp, fails: S.fails, last_counts: { seeds: seeds.length, base, ...tiers, ties: wantTie.size } });
console.log(JSON.stringify({ seeds: seeds.length, due: due.length, readOk, readFailed, gaveUp, base, tiers, created, updated, tiesAdded, tiesRemoved, deferred, writes }));
