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

// Launch numbers: for every launch marked Posted with an X post link, keep one Launch Clicks row and refresh it at
// 24 hours, 72 hours and 7 days after the post: impressions, clicks, the link in your own reply, and signups that came
// from X. The headline numbers are mirrored onto the launch, and each checkpoint posts one card in the launch's thread.
// Schedule: cron "37 * * * *" (hourly). Guide: ../../references/launch-numbers.md.
// Read only on X and product analytics; writes Launch Clicks rows, a few launch fields and the cards.
type XAccount = { handle: string; userId: string; envPrefix: string };
// The calendar's `account` options you post from with an X API key (OAuth 1.0a user context, read access is enough),
// attached through a Connection as <envPrefix>API_KEY, API_SECRET, ACCESS_TOKEN, ACCESS_TOKEN_SECRET. Private metrics
// (link clicks, profile clicks, paid impressions) are only returned for posts the key's own account made.
const ACCOUNTS: Record<string, XAccount> = __X_ACCOUNTS__;
// e.g. { brand: { handle: 'northwind_hq', userId: '1234567890', envPrefix: 'BRAND_X_' } }
const OUR_HOSTS = __OUR_HOSTS__; // e.g. ['northwind.example', 'www.northwind.example', 'app.northwind.example']
const APP_ENTRY_PATHS = ['/', '/sign-in', '/sign-up']; // a link to your app's root counts these paths as the same page
// Product analytics (PostHog). The key is a personal API key with query read access, attached through a Connection.
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__';
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY'
const SIGNUP_EVENT = '$identify'; // a person's first event of this name counts as their signup
const CREATED_EVENT = '__CREATED_EVENT__'; // e.g. 'workspace_created' or 'project_created'
const ACTIVATED_EVENT = '__ACTIVATED_EVENT__'; // e.g. 'message_sent': a signup who did this counts as activated
const TEAM_EMAIL_DOMAINS = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: excluded from every count
const SIGNUPS_SINCE = '__SIGNUPS_SINCE__'; // e.g. '2026-01-01': earliest date to look for a person's first signup event
const LAUNCH_THREAD = '__LAUNCH_THREAD_ROOT__'; // message id of the thread where checkpoint cards go; '' = each launch's thread
const CHECKPOINTS = [{ key: 'h24', h: 24, label: '24 hours' }, { key: 'h72', h: 72, label: '72 hours' }, { key: 'd7', h: 168, label: '7 days' }];
const LATE_GRACE_MS = 3 * 3600_000; // on first sight, a checkpoint more than 3 hours in the past is skipped, not back-filled
const GIVE_UP_MS = 6 * 3600_000; // a checkpoint whose sources keep failing posts with the gap named after 6 hours

// ---------- X ----------
const enc = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
async function xGet(a: XAccount, url: string, params: Record<string, string>): Promise<any> {
  const env = (k: string) => (process.env[a.envPrefix + k] || '').trim();
  const ck = env('API_KEY'), cs = env('API_SECRET'), tk = env('ACCESS_TOKEN'), ts = env('ACCESS_TOKEN_SECRET');
  if (!ck || !cs || !tk || !ts) throw new Error(`X_AUTH @${a.handle}: X API key not available in this run`);
  const { createHmac, randomUUID } = await import('node:crypto');
  const o: Record<string, string> = { oauth_consumer_key: ck, oauth_nonce: randomUUID().replace(/-/g, ''), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: tk, oauth_version: '1.0' };
  const all: Record<string, string> = { ...params, ...o };
  const base = ['GET', enc(url), enc(Object.keys(all).sort().map((k) => `${enc(k)}=${enc(all[k])}`).join('&'))].join('&');
  o.oauth_signature = createHmac('sha1', `${enc(cs)}&${enc(ts)}`).update(base).digest('base64');
  const qs = Object.keys(params).map((k) => `${enc(k)}=${enc(params[k])}`).join('&');
  const r = await fetch(url + '?' + qs, { headers: { Authorization: 'OAuth ' + Object.keys(o).map((k) => `${enc(k)}="${enc(o[k])}"`).join(', ') }, signal: AbortSignal.timeout(30_000) });
  const j: any = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) throw new Error(`X_AUTH ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  if (r.status === 402 || r.status === 429) throw new Error(`X_QUOTA ${r.status}`);
  if (!r.ok) throw new Error(`X ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
}
const BASE_FIELDS = 'created_at,author_id,conversation_id,entities,public_metrics';
/** Read posts with the richest metrics X will return: X rejects promoted metrics for posts never promoted and private
 *  metrics for posts the key's account did not make, so each id steps down until it is returned. */
async function readPosts(a: XAccount, ids: string[]) {
  const out: Record<string, any> = {};
  let left = ids.slice();
  for (const f of [BASE_FIELDS + ',non_public_metrics,organic_metrics,promoted_metrics', BASE_FIELDS + ',non_public_metrics,organic_metrics', BASE_FIELDS]) {
    if (!left.length) break;
    const j = await xGet(a, 'https://api.x.com/2/tweets', { ids: left.join(','), 'tweet.fields': f });
    for (const t of j?.data ?? []) out[t.id] = out[t.id] ?? t;
    left = left.filter((id) => !out[id]);
  }
  return out;
}
type Target = { host: string; path: string; campaign: string | null };
function targetsOf(t: any): Target[] {
  const out: Target[] = [];
  for (const u of t?.entities?.urls ?? []) {
    let url: URL;
    try { url = new URL(u.unwound_url || u.expanded_url || ''); } catch { continue; }
    const host = url.hostname.toLowerCase();
    if (!OUR_HOSTS.includes(host)) continue;
    out.push({ host: host.replace(/^www\./, ''), path: url.pathname.replace(/\/+$/, '') || '/', campaign: url.searchParams.get('utm_campaign') });
  }
  return out;
}
/** The posting account's own reply in the post's conversation that carries one of our links. */
async function findLinkReply(a: XAccount, postId: string): Promise<any | null> {
  const j = await xGet(a, `https://api.x.com/2/users/${a.userId}/tweets`, { max_results: '100', since_id: String(BigInt(postId) - 1n), 'tweet.fields': 'created_at,conversation_id,entities' });
  return ((j.data ?? []) as any[]).filter((t) => t.conversation_id === postId && t.id !== postId && targetsOf(t).length)
    .sort((p, q) => (BigInt(p.id) < BigInt(q.id) ? -1 : 1))[0] ?? null;
}
const postMs = (id: string) => Number((BigInt(id) >> 22n) + 1288834974657n); // X ids carry the post time

// ---------- product analytics ----------
async function hogql(sql: string): Promise<any[][]> {
  const key = (process.env[POSTHOG_KEY_ENV] || '').trim();
  if (!key) throw new Error('PH_AUTH analytics key not available in this run');
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${POSTHOG_HOST}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql }, refresh: 'force_blocking' }), signal: AbortSignal.timeout(120_000),
    });
    if (r.status === 401 || r.status === 403) throw new Error(`PH_AUTH ${r.status}`);
    if (r.ok) return ((await r.json()) as any).results;
    console.error(`analytics ${r.status}, retrying`);
    await sleep(20_000);
  }
  throw new Error('analytics query failed 3 times');
}
const safe = (s: string) => s.replace(/[^A-Za-z0-9._/\-]/g, '');
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const list = (xs: string[]) => xs.map((x) => `'${safe(x)}'`).join(',');
function linkCond(ts: Target[]) {
  if (!ts.length) return '0';
  return ts.map((t) => {
    const hosts = OUR_HOSTS.filter((h: string) => h.replace(/^www\./, '') === t.host);
    const path = safe(t.path);
    const pathCond = t.path === '/' && /^app\./.test(t.host) ? `pth in (${list(APP_ENTRY_PATHS)})` : path === '/' ? "pth = '/'" : `(pth = '${path}' or startsWith(pth, '${path}/'))`;
    return `((h in (${list(hosts)}) and ${pathCond})${t.campaign ? ` or uc = '${safe(t.campaign)}'` : ''})`;
  }).join(' or ');
}
/** People who arrived from X (referrer or utm_source=x) after the post and signed up for the first time after it. */
async function signups(startMs: number, endMs: number, targets: Target[]) {
  const st = utc(startMs), en = utc(endMs);
  const home = OUR_HOSTS.filter((h: string) => !/^app\./.test(h));
  const team = TEAM_EMAIL_DOMAINS.map((d: string) => `not (ifNull(p.properties.email, '') ilike '%@${safe(d)}')`).join(' and ') || '1';
  const sql = `
with sess as (
  select $session_id sid, any(person_id) pid, min(timestamp) sst,
    argMin(properties.$host, timestamp) h, argMin(properties.$pathname, timestamp) pth, argMin(properties.utm_campaign, timestamp) uc
  from events where event = '$pageview' and timestamp >= toDateTime('${st}', 'UTC') and timestamp < toDateTime('${en}', 'UTC') and $session_id != ''
    and (lower(properties.$referring_domain) in ('t.co', 'x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com') or properties.utm_source in ('x', 'twitter'))
  group by sid
),
xs as (select pid, min(sst) fx, max(${linkCond(targets)}) via_link, max(${home.length ? `h in (${list(home)}) and pth = '/'` : '0'}) via_home from sess group by pid),
idn as (select person_id pid, min(timestamp) fid from events where event = '${safe(SIGNUP_EVENT)}' and timestamp > toDateTime('${safe(SIGNUPS_SINCE)} 00:00:00', 'UTC') and person_id in (select pid from xs) group by pid),
ev as (select person_id pid, countIf(event = '${safe(CREATED_EVENT)}') ncreated, countIf(event = '${safe(ACTIVATED_EVENT)}') nactive from events
  where person_id in (select pid from xs) and timestamp >= toDateTime('${st}', 'UTC') and timestamp < toDateTime('${en}', 'UTC') group by pid)
select toString(xs.pid), xs.via_link, xs.via_home, toUnixTimestamp(idn.fid), ifNull(ev.ncreated, 0), ifNull(ev.nactive, 0)
from xs join idn on idn.pid = xs.pid left join ev on ev.pid = xs.pid left join persons p on p.id = xs.pid
where idn.fid >= toDateTime('${st}', 'UTC') and idn.fid < toDateTime('${en}', 'UTC') and idn.fid >= xs.fx and ${team}
limit 5000`;
  return (await hogql(sql)).map((r) => ({ link: !!r[1], home: !!r[2], fid: Number(r[3]) * 1000, created: Number(r[4]) > 0, active: Number(r[5]) > 0 }));
}

// ---------- helpers ----------
const fmt = (n: number | null | undefined) => (n === null || n === undefined ? 'n/a' : Number(n).toLocaleString('en-US'));
const pct = (a: number | null | undefined, b: number | null | undefined) => (a == null || !b ? null : Math.round((a / b) * 10000) / 100);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const tidOf = (u: unknown) => String(u ?? '').match(/status\/(\d+)/)?.[1] ?? null;
const shortTitle = (t: string) => { const s = String(t ?? '').split(/[:(]/)[0].trim(); return s.length > 40 ? s.slice(0, 40) : s; };

// ---------- main ----------
if (!Object.keys(ACCOUNTS).length) throw new Error('ACCOUNTS is empty: add at least one X account with a key');
const S = await lastState();
S.launches = S.launches ?? {};
const notes: string[] = [];
let wrote = 0, cards = 0;
const cal_ = await listAll('launches');
const rows = await listAll('launch_clicks');
const rowByTid: Record<string, any> = {};
for (const r of rows) { const t = tidOf(r.data?.post_url); if (t) rowByTid[t] = r; }

for (const r of cal_.filter((r) => r.data?.status === 'posted' && (r.data?.platform ?? 'x') === 'x' && !tidOf(r.data?.post_url))) {
  const k = 'nolink:' + r.record_id;
  if (!S.launches[k]) { notes.push(`${recordLink('launches', r.record_id, shortTitle(r.data.title))} is marked Posted but has no X post link; numbers start once it is added.`); S.launches[k] = { warned: NOW }; }
}
const all = cal_.filter((r) => r.data?.status === 'posted' && (r.data?.platform ?? 'x') === 'x' && tidOf(r.data?.post_url))
  .map((rec) => ({ rec, tid: tidOf(rec.data.post_url)!, at: postMs(tidOf(rec.data.post_url)!) }))
  .sort((p, q) => p.at - q.at);

let failures = 0;
for (let i = 0; i < all.length; i++) {
  const { rec, tid, at } = all[i];
  try {
  if (at > NOW) continue;
  if (NOW - at > 8 * 86_400_000 && !S.launches[tid]) continue; // past the 7-day window and never tracked
  let L = S.launches[tid];
  if (!L) {
    L = S.launches[tid] = { at, done: {}, skipped: {} };
    for (const c of CHECKPOINTS) if (at + c.h * 3600_000 < NOW - LATE_GRACE_MS) L.skipped[c.key] = true;
  }
  const due = CHECKPOINTS.find((c) => !L.done[c.key] && !L.skipped[c.key] && NOW >= at + c.h * 3600_000);
  if (!due && rowByTid[tid]) continue;
  const nextAt = all.slice(i + 1).find((x) => x.at > at)?.at ?? null;

  // The key that reads this post: the record's posting account if it has one here, else the first account (public numbers only).
  const a = ACCOUNTS[rec.data.account] ?? Object.values(ACCOUNTS)[0];
  const handle = String(rec.data.post_url).match(/x\.com\/([^/]+)\/status/)?.[1] ?? a.handle;
  const gaps: string[] = [];
  let main: any = null, reply: any = null;
  try {
    // Look for the own reply with the link until it is found or the first checkpoint has gone out (it may be posted late).
    if (!L.replyId && !L.done?.h24 && handle.toLowerCase() === a.handle.toLowerCase()) L.replyId = (await findLinkReply(a, tid))?.id ?? null;
    const got = await readPosts(a, [tid, ...(L.replyId ? [L.replyId] : [])]);
    main = got[tid] ?? null; reply = L.replyId ? got[L.replyId] ?? null : null;
    if (!main) gaps.push('X returned no data for the post');
  } catch (e) { gaps.push(`X read failed (${String((e as Error).message).slice(0, 60)})`); }
  const mainT = targetsOf(main), replyT = targetsOf(reply);
  const targets = [...mainT, ...replyT];
  const linkEnd = Math.min(NOW, due ? at + due.h * 3600_000 : NOW);
  const xEnd = Math.min(linkEnd, nextAt ?? Infinity); // signups from X in general stop counting when the next launch goes out
  let su: Awaited<ReturnType<typeof signups>> | null = null;
  try { su = await signups(at, linkEnd, targets); } catch (e) { gaps.push(`analytics read failed (${String((e as Error).message).slice(0, 60)})`); }
  // A source failed: retry next hour, unless the checkpoint is 6 hours overdue (then post with the gap named).
  if (gaps.length && (!due || NOW < at + due.h * 3600_000 + GIVE_UP_MS)) { console.error(`partial ${tid}: ${gaps.join('; ')}; retry next hour`); continue; }

  const pub = main?.public_metrics ?? {}, npm = main?.non_public_metrics ?? null, org = main?.organic_metrics ?? null, pro = main?.promoted_metrics ?? null;
  const own = !!npm;
  const promoted = main ? (pro ? pro.impression_count ?? 0 : own ? 0 : null) : null;
  const organic = main ? (org ? org.impression_count : own ? npm.impression_count : null) : null;
  const total = main ? (own ? (organic ?? 0) + (promoted ?? 0) : pub.impression_count ?? null) : null;
  const profile = own ? npm.user_profile_clicks ?? 0 : null;
  const linkClicks = mainT.length && own ? npm.url_link_clicks ?? 0 : null;
  const rImp = reply ? reply.non_public_metrics?.impression_count ?? reply.public_metrics?.impression_count ?? null : null;
  const rClicks = reply?.non_public_metrics ? reply.non_public_metrics.url_link_clicks ?? 0 : null;
  const inX = (s: { fid: number }) => s.fid < xEnd;
  const linkSU = targets.length && su ? su.filter((s) => s.link) : null;
  const data: Record<string, any> = {
    impressions: total, organic_impressions: organic, promoted_impressions: promoted, boosted: promoted == null ? null : promoted > 0,
    profile_clicks: profile, profile_ctr: pct(profile, total), link_clicks: linkClicks, link_ctr: pct(linkClicks, total),
    reply_url: L.replyId ? `https://x.com/${handle}/status/${L.replyId}` : null,
    reply_impressions: rImp, reply_link_clicks: rClicks, reply_link_ctr: pct(rClicks, rImp), read_at: new Date(NOW).toISOString(),
  };
  if (su) Object.assign(data, {
    x_signups: su.filter((s) => inX(s) || s.link).length,
    reply_link_signups: linkSU ? linkSU.length : null,
    reply_link_workspaces: linkSU ? linkSU.filter((s) => s.created).length : null,
    x_home_signups: su.filter((s) => s.home && !s.link && inX(s)).length,
    activated_signups: su.filter((s) => (inX(s) || s.link) && s.active).length,
    signups_until: new Date(linkEnd).toISOString(),
  });
  if (gaps.length) for (const k of Object.keys(data)) if (data[k] === null) delete data[k]; // never blank a stored value

  // Launch Clicks row: created on first sight, refreshed at each checkpoint.
  let rowId: string | undefined = rowByTid[tid]?.record_id;
  const where = targets.length ? targets.map((t) => t.host + t.path).join(', ') : null;
  if (!rowId) {
    const note = [
      mainT.length ? `Link in the post: ${mainT.map((t) => t.host + t.path).join(', ')}.` : 'No link of ours in the post.',
      replyT.length ? `Link in our own reply: ${replyT.map((t) => t.host + t.path).join(', ')}.` : 'No own reply with our link found.',
      own ? '' : 'Not posted by the key\'s own account: only public views are available.',
      `Signups: first signup after arriving from X (referrer or utm_source=x). Signups through ${where ?? 'the link'} count until each checkpoint; all signups from X stop counting when the next launch goes out.`,
    ].filter(Boolean).join('\n');
    const b = await cal('POST', '/api/kylon/entities/launch_clicks/records', { data: { name: `${day(at)} ${shortTitle(rec.data.title)}`, launch_id: rec.record_id, launch_date: day(at), account: rec.data.account ?? null, post_url: `https://x.com/${handle}/status/${tid}`, note, ...data } });
    rowId = DRY_RUN ? 'dry-' + tid : (b?.record_id ?? b?.record?.record_id ?? b?.data?.id ?? b?.id);
    if (!rowId) throw new Error('creating the Launch Clicks row returned no id');
    wrote++;
  } else if (due) {
    await cal('PATCH', `/api/kylon/entities/launch_clicks/records/${rowId}`, { data });
    wrote++;
  }
  L.rowId = rowId;

  // Mirror the headline numbers onto the launch; never blank a stored value.
  const mirror: Record<string, unknown> = { metrics_at: data.read_at };
  if (data.impressions != null) mirror.views = data.impressions;
  const lc = data.reply_link_clicks ?? data.link_clicks;
  if (lc != null) mirror.link_clicks = lc;
  if (data.x_signups != null) mirror.signups = data.x_signups;
  if (due?.key === 'h24' && data.x_signups != null) mirror.signups_24h = data.x_signups;
  if (due?.key === 'h72' && data.x_signups != null) mirror.signups_72h = data.x_signups;
  if (due?.key === 'd7' && data.x_signups != null) mirror.signups_7d = data.x_signups;
  if (!rec.data.posted_at) mirror.posted_at = new Date(at).toISOString();
  try { await cal('PATCH', `/api/launches/${rec.record_id}`, { data: mirror }); } catch (e) { console.error(`mirror failed ${rec.record_id}: ${String((e as Error).message).slice(0, 200)}`); }
  if (!due) continue;

  // Checkpoint card.
  const prev = L.snaps?.[L.snaps.length - 1] ?? null;
  const clicksTotal = data.link_clicks == null && data.reply_link_clicks == null ? null : (data.link_clicks ?? 0) + (data.reply_link_clicks ?? 0);
  const items = [
    { label: 'Impressions', value: fmt(data.impressions), hint: data.promoted_impressions ? `${fmt(data.promoted_impressions)} paid` : data.promoted_impressions === 0 ? 'all organic' : 'public views only' },
    { label: 'Link clicks', value: fmt(clicksTotal), hint: [data.link_clicks != null ? `post ${fmt(data.link_clicks)}` : '', data.reply_link_clicks != null ? `reply ${fmt(data.reply_link_clicks)}` : ''].filter(Boolean).join(' · ') || 'no link of ours' },
    { label: 'Signups from X', value: fmt(data.x_signups), hint: data.activated_signups != null ? `${fmt(data.activated_signups)} activated` : undefined },
    { label: 'Created through the link', value: fmt(data.reply_link_workspaces), hint: data.reply_link_signups != null ? `${fmt(data.reply_link_signups)} signups` : undefined },
  ];
  const line = [
    data.profile_clicks != null ? `Profile clicks ${fmt(data.profile_clicks)} (${data.profile_ctr ?? 0}%)` : '',
    prev && prev.impressions != null && data.impressions != null ? `since the ${CHECKPOINTS.find((c) => c.key === prev.key)?.label} card: impressions +${fmt(data.impressions - prev.impressions)}, signups from X +${fmt((data.x_signups ?? 0) - (prev.x_signups ?? 0))}` : '',
    gaps.length ? `Missing: ${gaps.join('; ')}` : '',
  ].filter(Boolean).join('. ');
  const url = `https://x.com/${handle}/status/${tid}`;
  const fallback = `${shortTitle(rec.data.title)}, ${due.label} after posting: ${fmt(data.impressions)} impressions, ${fmt(clicksTotal)} link clicks, ${fmt(data.x_signups)} signups from X. ${url}`;
  const blocks = [
    { type: 'markdown', content: `**${shortTitle(rec.data.title)}** · ${due.label} after posting · [open the post](${url})` },
    { type: 'stats', items },
    { type: 'markdown', content: [line, `Link: ${where ?? 'none'}. ${recordLink('launch_clicks', rowId!, 'Launch Clicks row')}`].filter(Boolean).join('\n') },
  ];
  if (LAUNCH_THREAD) await workspace('POST', `/rooms/${ROOM}/messages/ui`, { fallback_text: fallback, blocks, parent_id: LAUNCH_THREAD });
  else await cardInRecordThread('launches', rec.record_id, fallback, blocks);
  cards++;
  L.done[due.key] = NOW;
  L.snaps = [...(L.snaps ?? []), { key: due.key, impressions: data.impressions ?? null, x_signups: data.x_signups ?? null }];
  await saveState(S); // right after the card, so a later launch failing never posts this card again
  } catch (e) {
    // One launch failing (a write, a card) does not stop the others; it is tried again next hour.
    failures++;
    console.error(`launch ${tid}: ${String((e as Error).message).slice(0, 200)}`);
  }
}
if (notes.length) await post(notes.join('\n'));
await saveState(S);
console.log(JSON.stringify({ tracked: Object.keys(S.launches).length, rows_written: wrote, cards, notes: notes.length, failures }));
if (failures) { console.error(`RUN_FAILED ${failures} launch(es) failed; they are retried next hour`); process.exit(1); }
