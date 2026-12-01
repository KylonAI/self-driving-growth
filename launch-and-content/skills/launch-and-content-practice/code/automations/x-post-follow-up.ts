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
const DRY_RUN = false;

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

// X post follow-up: when a launch marked Ready to post goes out on X, reply once from the posting account with the
// launch's CTA 3 minutes later, optionally repost from your other accounts, write the post link back and post one
// result card in the launch's thread. Schedule: cron "*/10 * * * *". Guide: ../../references/x-post-follow-up.md.
// A person setting the status to Ready to post is the approval for the CTA reply; nothing else is posted.
// No automated likes: X's automation rules do not allow liking posts in an automated manner.
type XAccount = { handle: string; userId: string; envPrefix: string };
// Accounts the calendar's `account` option maps to. Each needs an X API key with write access (OAuth 1.0a user
// context) attached to this Automation through a Connection, as <envPrefix>API_KEY, API_SECRET, ACCESS_TOKEN and
// ACCESS_TOKEN_SECRET.
const POSTERS: Record<string, XAccount> = __POSTERS__;
// e.g. { brand: { handle: 'northwind_hq', userId: '1234567890', envPrefix: 'BRAND_X_' } }
const REPOSTERS: XAccount[] = []; // optional: your other accounts that repost each launch post (keep this short)
const OUR_DOMAINS = __OUR_DOMAINS__; // e.g. ['northwind.example'] : links to these get UTM tags in the CTA reply
const WINDOW_MS = 9.5 * 60_000; // runs every 10 minutes; never overlaps the next run
const LOOKAHEAD_MS = 10 * 60_000; // pick posts due before the next run starts
const EARLY_MS = 15 * 60_000; // a post may go out up to 15 minutes before its Post time
const GIVE_UP_MS = 25 * 60_000; // not on the timeline 25 minutes after Post time: say so on the card, stop
const REPLY_DELAY_MS = 3 * 60_000;
const MAX_TRIES = 3;
const START = Date.now();
const clock = () => NOW + (Date.now() - START);

// ---------- X (OAuth 1.0a user context) ----------
const enc = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
async function x(a: XAccount, method: 'GET' | 'POST', url: string, params: Record<string, string> = {}, json?: unknown): Promise<any> {
  const env = (k: string) => (process.env[a.envPrefix + k] || '').trim();
  const ck = env('API_KEY'), cs = env('API_SECRET'), tk = env('ACCESS_TOKEN'), ts = env('ACCESS_TOKEN_SECRET');
  if (!ck || !cs || !tk || !ts) throw new Error(`X_AUTH @${a.handle}: X API key not available in this run`);
  if (DRY_RUN && method !== 'GET') { console.log('[dry-run] X', method, url, JSON.stringify(json ?? params).slice(0, 400)); return { data: { id: 'dry-run', retweeted: true } }; }
  const { createHmac, randomUUID } = await import('node:crypto');
  const o: Record<string, string> = { oauth_consumer_key: ck, oauth_nonce: randomUUID().replace(/-/g, ''), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: tk, oauth_version: '1.0' };
  const all: Record<string, string> = { ...params, ...o };
  const base = [method, enc(url), enc(Object.keys(all).sort().map((k) => `${enc(k)}=${enc(all[k])}`).join('&'))].join('&');
  o.oauth_signature = createHmac('sha1', `${enc(cs)}&${enc(ts)}`).update(base).digest('base64');
  const qs = Object.keys(params).map((k) => `${enc(k)}=${enc(params[k])}`).join('&');
  const r = await fetch(url + (qs ? '?' + qs : ''), {
    method,
    headers: { Authorization: 'OAuth ' + Object.keys(o).map((k) => `${enc(k)}="${enc(o[k])}"`).join(', '), ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) throw new Error(`X_AUTH @${a.handle} ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  if (r.status === 402 || r.status === 429) throw new Error(`X_QUOTA @${a.handle} ${r.status}`);
  if (!r.ok) throw new Error(`X @${a.handle} ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
}
const checked = new Map<string, boolean>();
/** The key really belongs to this account (a key copied from another account would post as someone else). */
async function keyIsAccount(a: XAccount) {
  if (!checked.has(a.handle)) {
    try { const me = await x(a, 'GET', 'https://api.x.com/2/users/me'); checked.set(a.handle, me?.data?.id === a.userId); }
    catch (e) { console.error(String((e as Error).message)); checked.set(a.handle, false); }
    if (!checked.get(a.handle)) console.error(`the key for @${a.handle} is missing or belongs to another account; not used`);
  }
  return checked.get(a.handle)!;
}
const timeline = async (a: XAccount, extra: Record<string, string>) =>
  ((await x(a, 'GET', `https://api.x.com/2/users/${a.userId}/tweets`, { max_results: '20', 'tweet.fields': 'created_at,conversation_id,referenced_tweets,entities', ...extra })).data ?? []) as any[];

// ---------- CTA reply text ----------
const slugify = (s: string) => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
const URL_RE = /https?:\/\/[^\s)）]+/g;
const ours = (host: string) => OUR_DOMAINS.some((d: string) => host === d || host.endsWith('.' + d));
function tagUrl(raw: string, campaign: string, handle: string) {
  let u: URL;
  try { u = new URL(raw); } catch { return raw; }
  if (!ours(u.hostname.toLowerCase())) return raw;
  if ([...u.searchParams.keys()].some((k) => k.startsWith('utm_'))) return raw; // a person already tagged it
  u.searchParams.set('utm_source', 'x');
  u.searchParams.set('utm_medium', 'reply');
  u.searchParams.set('utm_campaign', campaign);
  u.searchParams.set('utm_content', `${handle.toLowerCase()}-${campaign}`);
  return u.toString();
}
/** The reply: the record's CTA text with its link, or the landing page when the CTA has none. */
function buildReply(d: any, handle: string): { text?: string; reason?: string } {
  let cta = String(d.cta ?? '').trim();
  const lp = String(d.lp_url ?? '').trim();
  const campaign = slugify(String(d.title ?? '')) || `launch-${String(d.launch_date ?? '').slice(0, 10)}`;
  if (!cta && !lp) return { reason: 'CTA and landing page are both empty' };
  if (!(cta.match(URL_RE) ?? []).length) cta = [cta, lp].filter(Boolean).join(' ');
  if (!(cta.match(URL_RE) ?? []).length) return { reason: 'the CTA has no link and no landing page is set' };
  const text = cta.replace(URL_RE, (m) => tagUrl(m, campaign, handle));
  const weighted = [...text.replace(URL_RE, 'x'.repeat(23))].length; // X counts every link as 23 characters
  if (weighted > 280) return { reason: `the CTA is ${weighted} characters, over 280` };
  return { text };
}

// ---------- state ----------
type Item = {
  title?: string; account?: string; post_time?: string; tweet_id?: string; created_at?: string;
  reposts?: Record<string, string>; tries?: Record<string, number>;
  reply_id?: string; reply_skip?: string; reply_tries?: number; wrote_back?: boolean; card?: boolean; gave_up?: boolean;
};
const S: { items: Record<string, Item>; lease_until?: number } = await lastState();
S.items = S.items ?? {};
if (!DRY_RUN && S.lease_until && S.lease_until > Date.now()) { console.log('another run is still working; exit'); process.exit(0); }
S.lease_until = START + WINDOW_MS + 30_000;
await saveState(S);

const records = (await listAll('launches')).map((r) => ({ id: String(r.record_id), data: r.data ?? {} }));
const byId = new Map(records.map((r) => [r.id, r]));
const now0 = clock();
const due = records.filter((r) => {
  const d = r.data;
  if (d.platform !== 'x' || !d.post_time || !POSTERS[d.account]) return false;
  if (!['ready', 'posted'].includes(d.status)) return false;
  const it = S.items[r.id];
  if (it) {
    // Gave up on finding the post, then someone added the post link: start over with that link.
    if (it.gave_up && !it.tweet_id && /status\/\d+/.test(String(d.post_url ?? ''))) { it.gave_up = false; it.card = false; }
    return !(it.card || it.gave_up); // carried over from an earlier run
  }
  const t = Date.parse(d.post_time);
  return t <= now0 + LOOKAHEAD_MS && t >= now0 - GIVE_UP_MS;
});
for (const r of due) {
  const it = (S.items[r.id] = S.items[r.id] ?? {});
  it.title = r.data.title; it.account = r.data.account; it.post_time = r.data.post_time;
  it.reposts = it.reposts ?? {}; it.tries = it.tries ?? {};
}
console.log(`due ${due.length}: ${due.map((r) => `${r.data.title} ${r.data.post_time}`).join(' | ') || '-'}`);
const taken = () => new Set(Object.values(S.items).map((i) => i.tweet_id).filter(Boolean) as string[]);

/** Find the post: from the record's post link, else the posting account's own post closest to Post time. */
async function detect(rec: { data: any }, it: Item, a: XAccount) {
  const fromUrl = String(rec.data.post_url ?? '').match(/status\/(\d+)/)?.[1];
  const t = Date.parse(it.post_time!);
  if (fromUrl) it.tweet_id = fromUrl;
  else {
    if (!(await keyIsAccount(a))) throw new Error(`X_AUTH @${a.handle}: no usable key to read its timeline`);
    const used = taken();
    const list = (await timeline(a, { exclude: 'replies,retweets', start_time: new Date(t - EARLY_MS).toISOString() }))
      .filter((p) => !used.has(p.id))
      .sort((p, q) => Math.abs(Date.parse(p.created_at) - t) - Math.abs(Date.parse(q.created_at) - t));
    if (!list.length) return false;
    it.tweet_id = list[0].id; it.created_at = list[0].created_at;
  }
  if (!it.created_at) {
    // X ids carry their own creation time (milliseconds since 2010-11-04 shifted left by 22 bits)
    it.created_at = new Date(Number((BigInt(it.tweet_id!) >> 22n) + 1288834974657n)).toISOString();
  }
  console.log(`found ${it.title}: ${it.tweet_id} at ${it.created_at}`);
  return true;
}

async function repost(it: Item, poster: XAccount) {
  for (const a of REPOSTERS) {
    if (a.handle === poster.handle || it.reposts![a.handle] === 'ok' || (it.tries![a.handle] ?? 0) >= MAX_TRIES) continue;
    try {
      if (!(await keyIsAccount(a))) throw new Error('key not usable');
      const j = await x(a, 'POST', `https://api.x.com/2/users/${a.userId}/retweets`, {}, { tweet_id: it.tweet_id });
      if (j?.data?.retweeted !== true) throw new Error(JSON.stringify(j).slice(0, 120));
      it.reposts![a.handle] = 'ok';
    } catch (e) {
      const m = String((e as Error).message ?? e);
      if (/already/i.test(m)) it.reposts![a.handle] = 'ok';
      else { it.tries![a.handle] = (it.tries![a.handle] ?? 0) + 1; it.reposts![a.handle] = m.slice(0, 120); }
    }
  }
}
const repostsDone = (it: Item, poster: XAccount) =>
  REPOSTERS.every((a) => a.handle === poster.handle || it.reposts![a.handle] === 'ok' || (it.tries![a.handle] ?? 0) >= MAX_TRIES);

async function reply(rec: { data: any }, it: Item, a: XAccount) {
  const { text, reason } = buildReply(rec.data, a.handle);
  if (!text) { it.reply_skip = reason; return; }
  try {
    if (!(await keyIsAccount(a))) throw new Error('key not usable');
    // Idempotency: an own reply in this conversation that already carries one of our links counts as done.
    const mine = await timeline(a, { since_id: it.tweet_id! });
    const existing = mine.find((p) => p.conversation_id === it.tweet_id && p.id !== it.tweet_id &&
      (p.entities?.urls ?? []).some((u: any) => { try { return ours(new URL(u.expanded_url).hostname.toLowerCase()); } catch { return false; } }));
    if (existing) { it.reply_id = existing.id; return; }
    const j = await x(a, 'POST', 'https://api.x.com/2/tweets', {}, { text, reply: { in_reply_to_tweet_id: it.tweet_id } });
    if (!j?.data?.id) throw new Error(JSON.stringify(j).slice(0, 160));
    it.reply_id = j.data.id;
  } catch (e) {
    it.reply_tries = (it.reply_tries ?? 0) + 1;
    console.error(`reply ${it.title}: ${(e as Error).message}`);
    if (it.reply_tries >= MAX_TRIES) it.reply_skip = `the reply failed: ${String((e as Error).message).slice(0, 100)}`;
  }
}

async function writeBack(rec: { id: string; data: any }, it: Item, a: XAccount) {
  const data: Record<string, unknown> = {};
  if (!rec.data.post_url) data.post_url = `https://x.com/${a.handle}/status/${it.tweet_id}`;
  if (!rec.data.posted_at) data.posted_at = it.created_at;
  if (rec.data.status !== 'posted') data.status = 'posted';
  if (Object.keys(data).length) await cal('PATCH', `/api/launches/${rec.id}`, { data });
  it.wrote_back = true;
}

async function card(rec: { id: string }, it: Item, a: XAccount, problem?: string) {
  const url = `https://x.com/${a.handle}/status/${it.tweet_id}`;
  const okReposts = REPOSTERS.filter((r) => it.reposts?.[r.handle] === 'ok').map((r) => '@' + r.handle);
  const badReposts = REPOSTERS.filter((r) => it.reposts?.[r.handle] && it.reposts[r.handle] !== 'ok').map((r) => '@' + r.handle);
  const blocks: unknown[] = problem
    ? [{ type: 'alert', tone: 'warning', text: problem }]
    : [
      { type: 'markdown', content: `**${it.title}** is out · [open the post](${url})` },
      { type: 'key_values', items: [
        { label: 'CTA reply', value: it.reply_id ? `[open the reply](https://x.com/${a.handle}/status/${it.reply_id})` : 'not sent', hint: it.reply_skip, tone: it.reply_id ? 'success' : 'warning' },
        ...(REPOSTERS.length ? [{ label: 'Reposts', value: okReposts.join(', ') || 'none', hint: badReposts.length ? `failed: ${badReposts.join(', ')}` : undefined, tone: badReposts.length ? 'warning' : 'success' }] : []),
      ] },
      { type: 'markdown', content: 'Post link and post time written back; status set to Posted.' },
    ];
  const fallback = problem ? `${it.title}: ${problem}` : `${it.title} is out ${url}: CTA reply ${it.reply_id ? 'sent' : `not sent (${it.reply_skip ?? ''})`}.`;
  await cardInRecordThread('launches', rec.id, fallback, blocks);
  it.card = true;
}

let fatal = '';
while (Date.now() < START + WINDOW_MS) {
  let pending = 0;
  for (const r of due) {
    const rec = byId.get(r.id) ?? r;
    const it = S.items[r.id];
    if (it.card || it.gave_up) continue;
    pending++;
    const a = POSTERS[it.account!];
    const t = Date.parse(it.post_time!);
    try {
      if (!it.tweet_id) {
        if (clock() < t - 60_000) continue;
        if (!(await detect(rec, it, a))) {
          if (clock() > t + GIVE_UP_MS) {
            it.gave_up = true;
            await card(rec, it, a, `Post time passed 25 minutes ago and the post is not on @${a.handle}. Nothing was replied or reposted. If it went out, add the post link to the record and the next run picks it up.`);
          }
          await saveState(S);
          continue;
        }
        await saveState(S);
      }
      if (!repostsDone(it, a)) { await repost(it, a); await saveState(S); }
      if (!it.reply_id && !it.reply_skip && clock() >= Date.parse(it.created_at!) + REPLY_DELAY_MS) { await reply(rec, it, a); await saveState(S); }
      if ((it.reply_id || it.reply_skip) && repostsDone(it, a)) {
        if (!it.wrote_back) { await writeBack(rec, it, a); await saveState(S); }
        if (!it.card) { await card(rec, it, a); await saveState(S); }
      }
    } catch (e) {
      const m = String((e as Error).message ?? e);
      console.error(`item ${it.title}: ${m}`);
      if (/X_AUTH|X_QUOTA/.test(m) && !it.tweet_id) fatal = m;
    }
  }
  if (!pending) break;
  await sleep(DRY_RUN ? 1000 : 15_000);
  if (DRY_RUN && Date.now() > START + 30_000) break;
}
S.lease_until = 0;
await saveState(S);
for (const r of due) { const i = S.items[r.id]; console.log(`${i.title}: post=${i.tweet_id ?? '-'} reply=${i.reply_id ?? i.reply_skip ?? 'pending'} card=${!!i.card}`); }
if (fatal) { console.error(`RUN_FAILED ${fatal}`); process.exit(1); }
