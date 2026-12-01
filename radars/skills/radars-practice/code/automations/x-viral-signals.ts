// ===== Shared helpers: identical in every radar template in this folder, and based on the shared helper block of the
// marketing packs in KylonAI/self-driving-business (seo-geo-audit, social-media-intelligence, competitor-radar). Fill
// every __PLACEHOLDER__ before saving. No credential is ever pasted into the code: model calls and data catalog reads go
// through the Kylon proxy with the Automation's own identity, and some templates also fetch public feeds and public APIs
// directly (no key, no log-in).
import { ctx, proxy, state, sendMessage } from '@kylon/workflow-sdk';

const MODEL = '__MODEL__'; // a Claude model for the written summary, for example a current Sonnet
// Rehearsal switch. It ships ON: true reads everything (public data, the models, last run's state) and writes nothing:
// no message is posted and no state is saved. Each skipped write is logged instead. Switch it to false after the first
// run's log has been reviewed, or the Automation never posts.
const DRY_RUN = true;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOW = new Date(ctx.now());
const TODAY = NOW.toISOString().slice(0, 10);
const short = (t: unknown, n = 140) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const daysSince = (iso: string | null | undefined) => (iso ? (NOW.getTime() - Date.parse(iso)) / 86_400_000 : Infinity);
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** One public-data read through the Kylon data catalog (routed endpoints pick a provider). Retried once.
 *  Most endpoints take a JSON body; a few take query parameters (asQuery). The catalog entry says which. */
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

/** Run fn over items with at most n at a time, keeping order. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/** One tool-free model call over supplied material. Returns the text, or null after two failed tries. */
async function modelText(system: string, input: unknown, maxTokens = 1500): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await proxy.fetch('/proxy/anthropic-vertex/v1/messages', {
        method: 'POST',
        headers: { 'anthropic-version': '2023-06-01' },
        body: { model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) }] },
        timeoutMs: 90_000,
      });
      const out: any = await res.json();
      const text = (out?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('').trim();
      if (text) return text;
    } catch (e) { console.error('model', String(e).slice(0, 200)); }
    await sleep(3000);
  }
  return null;
}

/** Same call, parsed as one JSON object (or null). */
async function modelJson(system: string, input: unknown, maxTokens = 1500): Promise<any | null> {
  const text = await modelText(system + '\nReturn exactly one JSON object and nothing else.', input, maxTokens);
  if (!text) return null;
  const a = text.indexOf('{');
  const z = text.lastIndexOf('}');
  try { return a >= 0 && z > a ? JSON.parse(text.slice(a, z + 1)) : null; } catch { return null; }
}

// File names that look like domains and stay (skill.md, Node.js). Extensions that are also live domain endings (.sh, .zip) do not.
// .md and .py are also country domains (Moldova, Paraguay): kept only for well-known file names.
const KNOWN_FILES = new Set(['skill', 'readme', 'agents', 'claude', 'setup', 'requirements', 'changelog', 'contributing', 'license', 'main', 'app', 'index']);
const FILE_EXT = new Set(['mdx', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'ipynb', 'rb', 'java', 'kt', 'swift', 'cpp', 'hpp', 'php', 'json', 'yaml', 'yml', 'toml', 'txt', 'csv', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'mp4', 'html', 'css', 'lock', 'gguf', 'safetensors', 'onnx']);
/** The model reads untrusted public text, and what it writes is posted, so every model-written string goes through this
 *  before it is posted: links in a message come only from code (source URLs). Removes URLs, bare domains, email
 *  addresses and markdown links (the link text stays), drops the @ of every mention (the name stays, nobody is tagged),
 *  and collapses whitespace. `allow` keeps exact handles ('@name' or 'name') and domains or URLs ('example.com'). */
function cleanModelText(text: unknown, allow: string[] = []): string {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const kept: string[] = [];
  const keep = (m: string) => `\u0000${kept.push(m) - 1}\u0000`;
  let s = String(text ?? '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // markdown link or image: keep the text
    .replace(/<(?:https?|ftp):\/\/[^>]*>/gi, '') // autolink
    .replace(/[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi, ''); // email address
  for (const a of allow.map((x) => String(x ?? '').trim()).filter(Boolean)) {
    if (a.includes('.')) { // a domain or URL: the same host, any scheme or path
      const host = a.replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '');
      s = s.replace(new RegExp(`(?<![\\w.@/-])(?:https?:\\/\\/)?(?:www\\.)?${esc(host)}(?![\\w-]|\\.[a-z0-9])(?:\\/[^\\s<>()\\[\\]]*)?`, 'gi'), keep);
    } else s = s.replace(new RegExp(`(?<![\\w@])@${esc(a.replace(/^@/, ''))}(?!\\w)`, 'gi'), keep);
  }
  s = s
    .replace(/\b(?:https?|ftp):\/\/[^\s<>()[\]]*|\bwww\.[^\s<>()[\]]*/gi, '') // URL
    .replace(/(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24})(?![\w-])(?:\/[^\s<>()[\]]*)?/gi, (m, tld: string) =>
      (!m.includes('/') && (FILE_EXT.has(tld.toLowerCase()) || (['md', 'py'].includes(tld.toLowerCase()) && KNOWN_FILES.has(m.slice(0, -tld.length - 1).toLowerCase()))) ? m : '')) // bare domain, not a file name like SKILL.md
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b(?:[:/][^\s<>()[\]]*)?/g, '') // IP address
    .replace(/(?<![\w@])@(\w{1,30})/g, '$1') // mention: drop the @
    .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)])
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?)])/g, '$1');
  return s.trim();
}

/** Last run's saved state, or null on the first run (the read succeeded and found nothing). A failed read throws, so
 *  the run fails visibly instead of starting from scratch and overwriting the saved state. */
async function lastState(): Promise<any | null> {
  let g: { found?: boolean; state?: any } | null | undefined;
  try { g = await state.get({ view: 'latest' }); } catch (e) { throw new Error(`state read failed, run stopped so the saved state is kept: ${String((e as any)?.message ?? e).slice(0, 200)}`); }
  if (g?.found === false) return null;
  if (g?.found === true && g.state !== null && g.state !== undefined) return g.state;
  throw new Error('state read gave no usable answer, run stopped so the saved state is kept');
}
/** Save this run's state; a dry run never saves. */
async function saveState(value: Record<string, unknown>) {
  if (DRY_RUN) { console.log('[dry-run] state not saved', JSON.stringify(value).slice(0, 300)); return; }
  const s = await state.set(value, { businessDate: TODAY });
  if (!s?.saved) console.error('state.set did not confirm; the next run has no baseline');
}
/** Post the run's one message in this Automation's Room; a dry run prints it instead. Post before saving state, so a
 *  failed post leaves last run's baseline in place and the same changes are reported next time. */
async function post(text: string) {
  text = text.replace(/[ \t]+(?:—|–|--)[ \t]+/g, ', ').replace(/[—–]/g, ', '); // house style: no dashes between clauses
  if (DRY_RUN) { console.log('[dry-run] message not posted:\n' + text); return; }
  await sendMessage(text); // a failed post fails the run, so it shows in run history
}
// ===== End of shared helpers. =====

// ===== x-viral-signals: posts on X about your category that are starting to spread among early adopters =====
// Runs hourly. Reads public X data through the data catalog, scores each post against its author's own normal
// (velocity versus baseline, early quotes by accounts you watch, reach beyond the author's followers) and posts a short
// message per run with up to MAX_CARDS_PER_RUN cards, one per signal, each with the numbers and one or two concrete ways
// the team could respond. Everything the model writes goes through cleanModelText before it is posted.
// Two lines:
//   Launch line: launches and posts that are clearly taking off. Posted to the Room.
//   Play line: formats worth copying (a prompt, a skill, a workflow, a repo) that other people start to remake.
//              Starts in shadow mode: its cards only go to the run log until you trust its picks.
// It never posts, replies, likes, quotes, follows or messages on X. Drafts are plain text for a person to use.

// ---------- Configuration ----------
const PRODUCT_CATEGORY = '__PRODUCT_CATEGORY__'; // what is on topic, e.g. "AI agents, agent skills, coding agents, MCP and AI tools for work"
const OUR_PRODUCT = '__OUR_PRODUCT__'; // what you sell and what it really does today, e.g. "Northwind is a team workspace where AI agents install skills, run scheduled jobs and connect to Gmail and Slack."
const OUR_HANDLE = '__OUR_X_HANDLE__'; // your X handle without @, only used inside drafts, e.g. "northwind_ai"
const OUR_URL = '__OUR_URL__'; // the only link a draft may contain, e.g. "northwind.example"
const RELEVANT_PLAYS = '__RELEVANT_PLAYS__'; // plays your product can genuinely recreate, e.g. "agent skills, coding agent workflows, tool connections, multi agent teamwork, AI run business processes"
const IRRELEVANT_PLAYS = '__IRRELEVANT_PLAYS__'; // plays to drop, e.g. "image or video prompts, photo editing, games, chat tricks, gossip, benchmark fights"
// Keyword searches in X search syntax (time window and reply filters are added for you).
// Example: [{ id: 'agent-tools', q: '("agent skills" OR "skill.md" OR "coding agent") min_faves:100' }]
const SEARCH_QUERIES: { id: string; q: string }[] = __SEARCH_QUERIES__;
// People early adopters follow (builders, reviewers, investors). Their own spikes and their quotes are signals.
// Example: ['ada_builds', 'grace_ships', 'northwind_ceo']
const WATCHED_ACCOUNTS: string[] = __WATCHED_ACCOUNTS__;
// Official product accounts whose launches you want to catch. Example: ['acme_ai', 'acme_devs', 'contoso_labs']
const BRAND_ACCOUNTS: string[] = __BRAND_ACCOUNTS__;
// Broad terms for the category, used for the "going big" and "launch words" sweeps, e.g. '(AI OR LLM OR agent OR agents)'
const BROAD_TERMS = '__BROAD_TERMS__';

const SHADOW = { launch: false, play: true }; // a line in shadow mode writes its cards to the run log only
const ENGLISH_ONLY = true; // keep only English posts
const MAX_SEARCHES = 30; // hard cap on X searches per run, sweeps and checks together
const MAX_CLASSIFY = 40; // new candidates judged by the model per run
const MAX_CARDS_PER_RUN = 4;
const DAILY_CAP = { launch: 8, play: 5 };
const BASELINE_MULTIPLE = 5; // views or likes against the author's own median
const MIN_SPIKE = { views: 50_000, likes: 500 }; // a spike also needs this much in absolute terms
const VIRAL = { views: 500_000, withinH: 6 }; // any on-topic post this big this fast
const BRAND_NO_HISTORY = { views: 300_000, likes: 3_000 }; // brand accounts before 5 posts of history exist
const BREAKOUT = { maxFollowers: 10_000, minViews: 30_000, followerMultiple: 5, withinH: 12 }; // small account reaching far past its followers
const SAVED = { minBookmarks: 300, perLike: 0.4 }; // people saving it to use later
const QUOTED_BY_WATCHED = 3; // watched accounts quoting the same post within 6 hours
const REMAKERS_NEEDED = 3; // people who made their own version, for a play without a packaged method
const FRESH_H = 24; // never alert on posts older than this
const TOPIC_COOLDOWN_H = 24; // one alert per topic in this window
const REALERT_GROWTH = 5; // a post alerted before is alerted once more if its views grew this many times (and it is still fresh)
const MAX_POSTS_PER_DAY = 12; // authors posting more than this on average do not count as a breakout
const HEAT_MAX = 6; // deep authenticity checks per run (each costs up to 3 searches and 1 model call)
const REMAKE_MAX = 4; // plays checked for remakes per run (2 searches and 1 model call each)

const SEARCH = 'anyapi.x.search.posts';
const SWEEP = '-filter:replies -filter:nativeretweets';
const H = 3_600_000;
const now = NOW.getTime();
const lc = (s: string) => s.toLowerCase();
const WATCHED = new Set(WATCHED_ACCOUNTS.map(lc));
const BRANDS = new Set(BRAND_ACCOUNTS.map(lc));
const fmt = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n)));
const clean = (v: unknown) => String(v ?? '').replace(/\s*(?:\u2192|->|\u27f6)\s*/g, ' to ').replace(/\s*[\u2014\u2013]\s*/g, ', ').trim(); // arrows become words, dashes commas
const xUrl = (h: string, id: string) => `https://x.com/${h || 'i'}/status/${id}`;
const ageH = (ms: number) => Math.max(0, (now - ms) / H);
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/; // Japanese, Chinese and Korean script
const NO_LANG = ['und', 'zxx', 'qme', 'qht', 'art']; // language codes X uses for links, media or emoji only
const NSFW = /nsfw|\br18\b|hentai|nude|onlyfans|undress/i;

// ---------- Reading X ----------
type Post = { id: string; handle: string; followers: number | null; text: string; lang: string; created: number; views: number; likes: number;
  bookmarks: number; quotes: number; replies: number; reposts: number; sensitive: boolean; quotedId?: string; quotedHandle?: string; quotedText?: string; quotedViews?: number; quotedCreated?: number };
const first = (...vs: unknown[]) => { for (const v of vs) { const x = num(v); if (x !== null) return x; } return 0; };
/** A post's time in ms, or null when the date is missing or unreadable (such posts are skipped, never treated as new). */
const toMs = (v: unknown): number | null => { const x = num(v); if (x !== null) return x > 0 ? (x < 1e12 ? x * 1000 : x) : null; const d = Date.parse(String(v ?? '')); return Number.isFinite(d) ? d : null; };
function timeline(o: any, depth = 0): any[] {
  if (!o || typeof o !== 'object' || depth > 6) return [];
  if (Array.isArray(o)) return o;
  for (const k of ['timeline', 'items', 'posts', 'tweets']) if (Array.isArray(o[k])) return o[k];
  for (const k of ['output', 'data', 'payload', 'result']) { const t = timeline(o[k], depth + 1); if (t.length) return t; }
  return [];
}
const uname = (x: any) => String(x?.authorUsername ?? x?.author?.userName ?? x?.author?.screen_name ?? x?.user_info?.screen_name ?? x?.screen_name ?? '');
const ufol = (x: any) => first(x?.authorFollowers, x?.author?.followers, x?.user_info?.followers_count);
function toPost(x: any): Post | null {
  const id = x?.id ?? x?.tweet_id ?? x?.rest_id;
  if (!id || (x.type && x.type !== 'tweet')) return null;
  const q = x.quoted ?? x.quoted_tweet ?? x.quotedTweet ?? x.quoted_post;
  const qid = q?.id ?? q?.tweet_id ?? q?.rest_id;
  const f = num(x.authorFollowers ?? x.author?.followers ?? x.user_info?.followers_count);
  const created = toMs(x.createdUtc ?? x.created_at ?? x.createdAt);
  if (created === null) return null; // no readable date: skipped
  const qCreated = qid ? toMs(q.createdUtc ?? q.created_at ?? q.createdAt) : null;
  return { id: String(id), handle: uname(x) || 'i', followers: f, text: String(x.text ?? x.full_text ?? ''), lang: String(x.lang ?? ''),
    created, views: first(x.viewCount, x.views), likes: first(x.likeCount, x.favorites, x.likes),
    bookmarks: first(x.bookmarkCount, x.bookmarks), quotes: first(x.quoteCount, x.quotes), replies: first(x.replyCount, x.replies),
    reposts: first(x.retweetCount, x.retweets), sensitive: !!(x.sensitive || x.is_sensitive),
    ...(qid ? { quotedId: String(qid), quotedHandle: uname(q), quotedText: String(q.text ?? q.full_text ?? ''), quotedViews: first(q.viewCount, q.views),
      ...(qCreated !== null ? { quotedCreated: qCreated } : {}) } : {}) };
}
const errors: string[] = []; // what failed, named in the output
const failed = new Set<string>(); // which sources failed
const fail = (src: string, msg: string) => { failed.add(src); errors.push(`${src}: ${msg.slice(0, 120)}`); };
let searches = 0, searchesSkipped = 0, sweepFails = 0;
async function search(q: string, type: 'Top' | 'Latest', src: string, limit = 50): Promise<any[]> {
  if (searches >= MAX_SEARCHES) { searchesSkipped++; return []; }
  searches++;
  try { return timeline(await data(SEARCH, { query: q, limit, queryType: type })); }
  catch (e) { fail(src, String((e as any)?.message ?? e)); throw e; }
}
const searchPosts = async (q: string, type: 'Top' | 'Latest', src: string, limit = 50) =>
  (await search(q, type, src, limit).catch(() => [] as any[])).map(toPost).filter((p): p is Post => !!p);
/** Public FxTwitter JSON (no key). Returns null on any failure; status 404 means the post is gone. */
async function fx(path: string): Promise<{ status: number; body: any } | null> {
  try { const r = await fetch(`https://api.fxtwitter.com/${path}`, { signal: AbortSignal.timeout(8000) }); return { status: r.status, body: r.ok ? await r.json() : null }; }
  catch { return null; }
}

// ---------- State ----------
const S: any = (await lastState()) ?? {};
for (const k of ['seen', 'rec', 'base', 'quotes', 'plays', 'topics', 'alerts', 'heat', 'prof', 'daily', 'verdicts']) S[k] ||= {};
function prune(o: Record<string, any>, maxH: number, ts: (v: any, k: string) => number) { for (const [k, v] of Object.entries(o)) if (now - ts(v, k) > maxH * H) delete o[k]; }
prune(S.seen, 120, (v) => v); prune(S.rec, 72, (v) => v); prune(S.quotes, 72, (v) => v.first); prune(S.plays, 72, (v) => v.firstSeen);
prune(S.topics, TOPIC_COOLDOWN_H, (v) => v); prune(S.alerts, 72, (v) => v.ts); prune(S.heat, 24, (v) => v.ts); prune(S.prof, 168, (v) => v.ts);
prune(S.daily, 240, (_v, k) => Date.parse(k)); prune(S.verdicts, FRESH_H, (v) => v.ts);
const day = (S.daily[TODAY] ||= { launch: 0, play: 0, shadow: 0 });

// ---------- 1. Sweep ----------
/** Pack handles into from: groups that stay under X's query length limit. */
function pack(handles: string[]): string[][] {
  const out: string[][] = []; let g: string[] = [], len = 0;
  for (const h of handles) { if (g.length && len + h.length + 9 > 400) { out.push(g); g = []; len = 0; } g.push(h); len += h.length + 9; }
  if (g.length) out.push(g);
  return out;
}
const fromQ = (g: string[]) => `(${g.map((h) => 'from:' + h).join(' OR ')}) within_time:3h ${SWEEP}`;
const sweeps: [string, string, 'Top' | 'Latest'][] = [
  ...SEARCH_QUERIES.map((k): [string, string, 'Top'] => [`keywords:${k.id}`, `${k.q} within_time:12h ${SWEEP}`, 'Top']),
  ...pack(WATCHED_ACCOUNTS).map((g, i): [string, string, 'Latest'] => [`watched-${i + 1}`, fromQ(g), 'Latest']),
  ...pack(BRAND_ACCOUNTS).map((g, i): [string, string, 'Latest'] => [`brands-${i + 1}`, fromQ(g), 'Latest']),
  ...(BROAD_TERMS ? [
    ['going-big', `${BROAD_TERMS} min_faves:2000 within_time:6h ${SWEEP}`, 'Top'],
    ['launch-words', `(introducing OR "now available" OR "just launched" OR "rolling out" OR "is live") ${BROAD_TERMS} min_faves:500 within_time:6h ${SWEEP}`, 'Top'],
  ] as [string, string, 'Top'][] : []),
];
const swept = await pool(sweeps, 4, async ([src, q, type]) => {
  try { return (await search(q, type, src)).map(toPost).filter((p): p is Post => !!p); } catch { sweepFails++; return [] as Post[]; }
});
if (sweeps.length && sweepFails === sweeps.length) throw new Error(`every X sweep failed: ${errors.slice(0, 3).join(' | ')}`);
const all = new Map<string, Post>();
for (const arr of swept) for (const p of arr) {
  if (all.has(p.id) || p.sensitive || NSFW.test(p.text)) continue;
  if (ENGLISH_ONLY && (p.lang && !NO_LANG.includes(p.lang) ? p.lang !== 'en' : CJK.test(p.text))) continue;
  all.set(p.id, p);
}

// ---------- 2. Signals ----------
type Cand = { p: Post; signals: string[]; line: 'launch' | 'play'; wide: boolean; spread: boolean };
const cands: Cand[] = [];
const base = (h: string) => (S.base[lc(h)] ||= { v: [] as number[], l: [] as number[] });
const med5 = (xs: number[]) => (xs.length >= 5 ? median(xs) : null);
for (const p of all.values()) {
  const h = lc(p.handle), age = ageH(p.created), tracked = WATCHED.has(h) || BRANDS.has(h);
  if (tracked) {
    // Early quotes: watched accounts quoting someone else's post.
    if (WATCHED.has(h) && p.quotedId && !WATCHED.has(lc(p.quotedHandle || ''))) {
      const c = (S.quotes[p.quotedId] ||= { first: now, by: [] as string[], handle: p.quotedHandle || '', text: (p.quotedText || '').slice(0, 500), created: p.quotedCreated ?? null, views: 0 });
      if (!c.created && p.quotedCreated) c.created = p.quotedCreated;
      if (!c.by.includes(p.handle)) c.by.push(p.handle);
      c.views = Math.max(c.views, p.quotedViews || 0);
    }
    // Velocity against the author's own normal: median of their recent posts, recorded once each when 2 to 24 hours old.
    const b = base(h), mv = med5(b.v), ml = med5(b.l);
    if (!S.seen[p.id] && age <= 6) {
      let sig = '';
      if (mv !== null && p.views >= BASELINE_MULTIPLE * Math.max(mv, 1) && p.views >= MIN_SPIKE.views) sig = `${(p.views / Math.max(mv, 1)).toFixed(1)}x @${p.handle}'s usual views (median ${fmt(mv)} over ${b.v.length} posts)`;
      else if (ml !== null && p.likes >= BASELINE_MULTIPLE * Math.max(ml, 1) && p.likes >= MIN_SPIKE.likes) sig = `${(p.likes / Math.max(ml, 1)).toFixed(1)}x @${p.handle}'s usual likes (median ${fmt(ml)} over ${b.l.length} posts)`;
      else if (mv === null && BRANDS.has(h) && (p.views >= BRAND_NO_HISTORY.views || p.likes >= BRAND_NO_HISTORY.likes)) sig = `@${p.handle} at ${fmt(p.views)} views and ${fmt(p.likes)} likes (no baseline yet, absolute bar)`;
      if (sig) cands.push({ p, signals: [sig], line: 'launch', wide: false, spread: true });
    }
    if (age >= 2 && age <= 24 && !S.rec[p.id]) { b.v.push(p.views); b.l.push(p.likes); b.v = b.v.slice(-20); b.l = b.l.slice(-20); S.rec[p.id] = now; }
    continue;
  }
  if (S.seen[p.id] || age > FRESH_H) continue;
  const f = p.followers ?? Infinity;
  const viral = p.views >= VIRAL.views && age <= VIRAL.withinH;
  const breakout = f < BREAKOUT.maxFollowers && p.views >= BREAKOUT.minViews && p.views >= BREAKOUT.followerMultiple * f && age <= BREAKOUT.withinH;
  const saved = p.bookmarks >= SAVED.minBookmarks && p.bookmarks >= SAVED.perLike * Math.max(p.likes, 1);
  const signals = [
    viral ? `${fmt(p.views)} views in ${Math.max(1, Math.round(age))}h` : '',
    breakout ? `Small account breaking out: ${fmt(p.followers ?? 0)} followers, ${fmt(p.views)} views (${Math.round(p.views / Math.max(f, 1))}x followers)` : '',
    saved ? `${fmt(p.bookmarks)} bookmarks against ${fmt(p.likes)} likes: people are saving it to use` : '',
  ].filter(Boolean);
  if (signals.length) cands.push({ p, signals, line: viral ? 'launch' : 'play', wide: viral, spread: viral || breakout });
}
// Posts quoted by several watched accounts soon after the first quote.
for (const [qid, c] of Object.entries<any>(S.quotes)) {
  const created: number | null = all.get(qid)?.created ?? c.created ?? null; // no readable date for the quoted post: skipped
  if (c.by.length < QUOTED_BY_WATCHED || now - c.first > 6 * H || S.seen[qid] || created === null || ageH(created) > FRESH_H) continue;
  const p: Post = all.get(qid) ?? { id: qid, handle: c.handle || 'i', followers: null, text: c.text, lang: 'en', created, views: c.views, likes: 0,
    bookmarks: 0, quotes: 0, replies: 0, reposts: 0, sensitive: false };
  const sig = `Quoted by ${c.by.length} watched accounts within ${Math.max(1, Math.round((now - c.first) / H))}h: ${c.by.slice(0, 5).map((h: string) => '@' + h).join(', ')}`;
  const ex = cands.find((x) => x.p.id === qid);
  if (ex) { ex.signals.push(sig); ex.wide = ex.spread = true; } else cands.push({ p, signals: [sig], line: 'launch', wide: true, spread: true });
}
// Re-alert: a post already sent once whose views kept multiplying.
const realerts: { p: Post; a: any }[] = [];
for (const [id, a] of Object.entries<any>(S.alerts)) {
  const p = all.get(id);
  if (p && !a.re && ageH(p.created) <= FRESH_H && p.views >= REALERT_GROWTH * Math.max(a.views, 1)) realerts.push({ p, a });
}

// ---------- 3. Judge new candidates ----------
const CLASSIFY = `You screen X posts for a growth team that follows ${PRODUCT_CATEGORY}. Its audience is early adopters who try new models, tools and skills and copy tutorials.
Return {"items": [...]} with one object per post:
- id: unchanged
- ai_related: true if the post is mainly about ${PRODUCT_CATEGORY} or AI products in general; passing mentions, cars, rockets, politics, sport and celebrity news are false
- lane: "launch" if a company or team announces its own new product, model, feature or version; "play" if the author shows something others can copy (a prompt, a skill, a workflow, an open source repo, a tutorial, a build with the method visible), including a person sharing a skill or repo they made themselves; "news" for other noteworthy AI posts; "none" otherwise
- tryable: true if early adopters can try, use or copy it today; funding, compute deals, revenue and opinions are false
- summary: one plain sentence, at most 20 words, saying what was launched or what the play is
- topic_key: lowercase hyphenated id of the product or event, identical for different posts about the same thing (for example acme-model-2-launch)
- packaged: true if the post itself ships the method (full prompt, skill file, repo, one click link, template or steps); pack_evidence: a few words, or ""
- search_terms: 2 or 3 specific phrases that would find other people's versions of the play (never just "AI")
- hype_repost: true if it reposts someone else's video, course or quote with hype hooks ("This is insane", "Full guide below", "bookmark this"); the author's own work is false
- roundup: true if it is a list of many plays ("10 best prompts this week")
- reject: a short reason if it is adult or suggestive, political, crypto shilling, a giveaway or follow trade, a paywall or quota bypass, a jailbreak or a flame war; otherwise ""`;
type Judged = { ai_related: boolean; lane: string; tryable: boolean; summary: string; topic_key: string; packaged: boolean; pack_evidence: string;
  search_terms: string[]; hype_repost: boolean; roundup: boolean; reject: string };
const judged = new Map<string, Judged>();
// A launch pick held back by a cap keeps its verdict for a day, so it is tried again next run without a second model call.
const ranked = cands.sort((a, b) => Number(b.wide) - Number(a.wide) || Number(b.spread) - Number(a.spread) || b.p.views - a.p.views);
for (const c of ranked) if (S.verdicts[c.p.id]) judged.set(c.p.id, S.verdicts[c.p.id]);
const toJudge = ranked.filter((c) => !judged.has(c.p.id)).slice(0, MAX_CLASSIFY);
for (let i = 0; i < toJudge.length; i += 10) {
  const batch = toJudge.slice(i, i + 10);
  const out = await modelJson(CLASSIFY, { posts: batch.map((c) => ({ id: c.p.id, author: '@' + c.p.handle, followers: c.p.followers, text: c.p.text.slice(0, 700), quoted: c.p.quotedText?.slice(0, 300) })) }, 4000);
  if (!Array.isArray(out?.items)) { fail('model', `judge batch ${i / 10 + 1} failed, ${batch.length} posts retried next run`); continue; }
  for (const o of out.items) {
    if (!o?.id) continue;
    const author = batch.find((c) => c.p.id === String(o.id))?.p.handle;
    judged.set(String(o.id), { ...o, topic_key: lc(String(o.topic_key || o.id)), summary: cleanModelText(clean(o.summary), author ? ['@' + author] : []),
      search_terms: (o.search_terms || []).map(String).slice(0, 3) });
  }
}
// A post is marked seen only when it is rejected here, queued on the play line, or (below) carded or blocked. A launch
// pick that a cap holds back stays unseen and is tried again next run while it is fresh.
const launchPicks: { c: Cand; j: Judged }[] = [];
for (const c of ranked) {
  const j = judged.get(c.p.id);
  if (!j) continue; // not judged: try again next run
  if (c.line === 'launch' && !j.reject && j.ai_related && !j.hype_repost && j.lane !== 'none' && j.tryable && (j.lane === 'launch' || c.wide)) {
    S.verdicts[c.p.id] = { ...j, ts: S.verdicts[c.p.id]?.ts ?? now };
    launchPicks.push({ c, j });
    continue;
  }
  S.seen[c.p.id] = now; // rejected, or handed to the play line's watch list below
  delete S.verdicts[c.p.id];
  if (j.reject || !j.ai_related || j.hype_repost || j.lane === 'none') continue;
  if (j.lane === 'play' && !j.roundup && !S.plays[c.p.id])
    S.plays[c.p.id] = { id: c.p.id, handle: c.p.handle, followers: c.p.followers, text: c.p.text.slice(0, 600), created: c.p.created, firstSeen: now, summary: j.summary,
      terms: j.search_terms, packaged: !!j.packaged, pack: cleanModelText(clean(j.pack_evidence), ['@' + c.p.handle]), signals: c.signals, spread: c.spread, remakers: {}, lastRemake: 0, status: 'watch',
      views: c.p.views, likes: c.p.likes, bookmarks: c.p.bookmarks, quotes: c.p.quotes, replies: c.p.replies };
}
// Refresh numbers for plays seen again this run.
for (const pl of Object.values<any>(S.plays)) {
  const p = all.get(pl.id);
  if (p) for (const k of ['views', 'likes', 'bookmarks', 'quotes', 'replies'] as const) pl[k] = Math.max(pl[k] || 0, p[k]);
}

// ---------- 4. Play line: who is remaking it ----------
const watchList = Object.values<any>(S.plays).filter((pl) => pl.status === 'watch' && ageH(pl.created) <= FRESH_H && now - pl.lastRemake >= 2 * H)
  .sort((a, b) => Number(b.packaged) - Number(a.packaged) || b.views - a.views).slice(0, REMAKE_MAX);
await pool(watchList, 2, async (pl: any) => {
  pl.lastRemake = now;
  const kw = (pl.terms as string[]).filter(Boolean).map((k) => (/\s/.test(k) ? `"${k.replace(/"/g, '')}"` : k));
  const [qt, ks] = await Promise.all([
    searchPosts(`quoted_tweet_id:${pl.id}`, 'Latest', 'remake-quotes', 30),
    kw.length ? searchPosts(`(${kw.join(' OR ')}) -from:${pl.handle} within_time:72h ${SWEEP}`, 'Top', 'remake-keywords', 30) : Promise.resolve([] as Post[]),
  ]);
  const pool2 = [...new Map([...qt, ...ks].filter((p) => lc(p.handle) !== lc(pl.handle) && !pl.remakers[p.handle]).map((p) => [p.id, p])).values()].slice(0, 25);
  if (!pool2.length) return;
  const out = await modelJson(`Original play: ${pl.summary}. Original post at ${new Date(pl.created).toISOString()}. Return {"remakes": [ids], "earlier": [ids]}.
remakes: posts made after the original where the author made their own version of this play (commenting, praising, summarising or asking does not count).
earlier: posts made before the original that show the same play (the original may not be the source).`,
  { original: pl.text.slice(0, 400), posts: pool2.map((p) => ({ id: p.id, author: p.handle, at: new Date(p.created).toISOString(), text: p.text.slice(0, 300) })) }, 1000);
  if (!out) { fail('model', `remake check failed for ${pl.id}`); return; }
  for (const id of (out.remakes || []).map(String)) { const p = pool2.find((u) => u.id === id); if (p && p.created > pl.created) pl.remakers[p.handle] = xUrl(p.handle, p.id); }
  const earlier = (out.earlier || []).map(String).map((id: string) => pool2.find((u) => u.id === id)).filter((p: Post | undefined): p is Post => !!p && p.created < pl.created);
  if (earlier.length) pl.earlier = earlier.slice(0, 3).map((p: Post) => xUrl(p.handle, p.id));
});

// ---------- 5. Is the heat real? ----------
type Heat = { verdict: 'real' | 'doubt' | 'fake'; facts: string[]; warn: string[]; offTopic?: boolean; ts: number };
let heatRuns = 0;
const keepHeat = (id: string, h: Heat): Heat => (S.heat[id] = h);
async function heatCheck(p: { id: string; handle: string; views: number; likes: number; bookmarks: number; followers: number | null; text: string }, light: boolean): Promise<Heat> {
  const cached: Heat | undefined = S.heat[p.id];
  if (cached && now - cached.ts < 3 * H) return cached;
  if (heatRuns >= HEAT_MAX) return { verdict: 'doubt', facts: [], warn: ['Authenticity check skipped this run (cap reached)'], ts: now };
  heatRuns++;
  let st = await fx(`status/${p.id}`);
  if (st?.status === 404) { await sleep(1500); st = await fx(`status/${p.id}`); }
  if (st?.status === 404) return keepHeat(p.id, { verdict: 'fake', facts: [], warn: ['Post deleted or withheld by X'], ts: now });
  const t = st?.body?.tweet;
  const v = first(t?.views, p.views), l = first(t?.likes, p.likes), b = first(t?.bookmarks, p.bookmarks), shownQ = first(t?.quotes), shownR = first(t?.replies);
  const f = num(t?.author?.followers ?? p.followers), joined = Date.parse(t?.author?.joined || ''), accD = Number.isFinite(joined) ? (now - joined) / (24 * H) : null;
  const facts: string[] = [], soft: string[] = [], hard: string[] = [];
  if (v >= 20_000 && l / Math.max(v, 1) < 0.003) soft.push(`Like rate ${((l / v) * 100).toFixed(2)}%: many views, few reactions`);
  if (light) return keepHeat(p.id, { verdict: soft.length ? 'doubt' : 'real', facts, warn: soft, ts: now });
  if (l >= 100 && b > 1.5 * l) soft.push(`Bookmarks ${fmt(b)} far above likes ${fmt(l)}`);
  if (t && l >= 200 && b === 0) soft.push(`${fmt(l)} likes but no bookmarks`);
  // The deep check needs its searches; with the run's search budget spent it is reported as skipped, never as clean.
  if (MAX_SEARCHES - searches < (shownQ > 0 ? 3 : 2)) return { verdict: 'doubt', facts, warn: [...soft, 'Authenticity check skipped this run (search budget spent)'], ts: now };
  const h = lc(p.handle);
  const [reps, qts, own] = await Promise.all([
    search(`conversation_id:${p.id}`, 'Latest', 'heat-replies', 20).catch(() => [] as any[]),
    shownQ > 0 ? search(`quoted_tweet_id:${p.id}`, 'Latest', 'heat-quotes', 20).catch(() => [] as any[]) : Promise.resolve([] as any[]),
    search(`from:${p.handle} -filter:replies`, 'Latest', 'heat-author', 20).catch(() => [] as any[]),
  ]);
  const quoters = new Map<string, number>();
  for (const x of qts) { const u = lc(uname(x)); if (u && u !== h) quoters.set(u, Math.max(quoters.get(u) || 0, ufol(x))); }
  const big = [...quoters].filter(([u, n]) => n >= 5000 || WATCHED.has(u)).length;
  const amplified = big > 0 || [...quoters].filter(([, n]) => n >= 1000).length >= 3;
  if (quoters.size) facts.push(`Early quotes: ${quoters.size} accounts quoted it${big ? `, ${big} with over 5K followers or on your watch list` : ''}`);
  const ownViews = own.filter((x) => String(x?.id ?? x?.tweet_id) !== p.id && lc(uname(x)) === h && !x?.isReply).map((x) => first(x?.viewCount, x?.views)).filter((n) => n > 0);
  const usual = ownViews.length >= 5 ? median(ownViews) : null;
  const x = usual !== null ? v / Math.max(usual, 1) : 0;
  if (usual !== null) facts.push(x >= 2 ? `${x.toFixed(1)}x the author's usual views (median ${fmt(usual)} over ${ownViews.length} recent posts)` : `About the author's usual reach (median ${fmt(usual)} views), so the spread is the account's size, not a spike`);
  const replies = reps.filter((x) => uname(x) && lc(uname(x)) !== h).slice(0, 20);
  const j = replies.length ? await modelJson(`You judge whether an X post's engagement looks organic. Return {"junk_share": 0 to 1, share of replies that are generic praise, bot or template text, shill replies (several small accounts saying they installed it and it works), follow-back requests, unrelated links or emoji only; "disputers": number of different repliers who say the core claim is false (feature does not exist, never announced, made up numbers), not mere disagreement; "disputed": one sentence on what they say is false, or ""; "on_topic": true if the post is about ${PRODUCT_CATEGORY} or AI products}`,
    { post: p.text.slice(0, 600), replies: replies.map((x) => [uname(x), ufol(x), String(x?.text || '').replace(/@\w+\s*/g, '').slice(0, 160)]) }, 500) : null;
  const junk = num(j?.junk_share) ?? replies.filter((x) => ufol(x) < 50).length / Math.max(replies.length, 1);
  const noAmp = 'and no sizeable account quoted it';
  if (accD !== null && f !== null && v > 50 * Math.max(f, 1) && !amplified) (accD < 30 ? hard : accD < 90 ? soft : []).push(`Account is ${Math.max(1, Math.round(accD))} days old, views are ${Math.round(v / Math.max(f, 1))}x its followers ${noAmp}`);
  const spike = usual !== null && v > 100 * Math.max(usual, 1) && !amplified;
  if (spike && replies.length >= 3 && junk >= 0.5) hard.push(`100x the author's usual views ${noAmp}, replies are mostly template text`);
  else { if (spike) soft.push(`100x the author's usual views ${noAmp}`); if (replies.length >= 5 && junk >= 0.6) soft.push(`About ${Math.round(junk * 100)}% of replies look like template or junk replies`); }
  if (shownR >= 9 && reps.length < 20 && replies.length < shownR / 3) soft.push(`Shows ${shownR} replies, only ${replies.length} visible`);
  if (replies.length >= 5 && junk < 0.3) facts.push(`Replies look organic (${replies.length} read)`);
  const warn = [...hard, ...soft];
  if (j?.disputed && (num(j.disputers) ?? 0) >= 2) warn.push(`${num(j.disputers)} replies say the content may be false: ${short(cleanModelText(clean(j.disputed), ['@' + p.handle]), 120)}`);
  const verdict: Heat['verdict'] = hard.length || soft.length >= 2 ? 'fake' : warn.length ? 'doubt' : 'real';
  return keepHeat(p.id, { verdict, facts, warn, offTopic: j?.on_topic === false, ts: now });
}

// ---------- 6. How the team could respond ----------
const WRITE = `You help a growth team decide how to react to a post that is spreading on X. Our product: ${OUR_PRODUCT}
Rules: only claim what that description says the product does today; never say it already supports or integrates the product in the post.
Drafts: at most 240 characters, sound like a person, lead with a real, specific take on the post itself and mention our product in one clause at most,
no hard sell, no dashes, no arrows, at most one emoji, the only link allowed is ${OUR_URL}, never tag @${OUR_HANDLE} (the drafts are for that account).
Return {"why_now": one sentence, "responses": [1 or 2 of {"kind": "quote" | "reply" | "same-format post", "idea": one sentence on the move, "draft": the text}]}.
"same-format post" copies the post's format with our own content; if it needs something built first, write it as the post to publish once built and put [setup link] where the link goes.`;
const PLAY_FIT = `\nAlso decide strictly whether our product can recreate this play as real work for a team or its agents. Counts: ${RELEVANT_PLAYS}. Does not count: ${IRRELEVANT_PLAYS}. When unsure, false.
Add "relevant": true or false, "how": one sentence on how we would recreate it with what the product does today (or ""), "why_not": one sentence when false (or "").`;
async function respond(kind: string, summary: string, p: { handle: string; text: string }, extra: string, play: boolean): Promise<any | null> {
  return modelJson(WRITE + (play ? PLAY_FIT : ''), { kind, summary, author: '@' + p.handle, post: p.text.slice(0, 700), notes: extra }, 2000);
}
function card(head: string, summary: string, p: { id: string; handle: string; created: number; views: number; likes: number; quotes: number; replies: number; bookmarks: number },
  signals: string[], heat: Heat | null, w: any, how?: string): string {
  const age = Math.max(1, ageH(p.created));
  // Model text: no links or mentions except the post's author; drafts may also carry OUR_URL. Links come from the code.
  const own = ['@' + p.handle], txt = (v: unknown, allow = own) => cleanModelText(clean(v), allow);
  const nums = [`${Math.round(age)}h old`, `${fmt(p.views)} views (${fmt(p.views / age)} per hour)`, `${fmt(p.likes)} likes`, p.quotes ? `${fmt(p.quotes)} quotes` : '', p.replies ? `${fmt(p.replies)} replies` : '', p.bookmarks ? `${fmt(p.bookmarks)} bookmarks` : ''].filter(Boolean);
  const why = [...signals, ...(heat?.facts || []), ...(heat?.warn || []).map((x) => `Check: ${x}`)].map((s) => `- ${clean(s)}`).join('\n');
  const resp = (Array.isArray(w?.responses) ? w.responses : []).slice(0, 2).map((r: any, i: number) => `${i + 1}. **${txt(r?.kind)}**: ${txt(r?.idea)}\n   > ${txt(r?.draft, [...own, OUR_URL])}`).join('\n');
  return [`**${head}: ${txt(summary)}**`, `[@${p.handle} on X](${xUrl(p.handle, p.id)}) · ${nums.join(' · ')}`, `**Why it is spreading**\n${why}`,
    w?.why_now ? `**Why now**: ${txt(w.why_now)}` : '', how ? `**How we could recreate it**: ${txt(how)}` : '',
    resp ? `**How the team could respond**\n${resp}` : '**How the team could respond**: quote it with a specific take while the window is open'].filter(Boolean).join('\n\n');
}

// ---------- 7. Decide ----------
const cards: string[] = [];
const commits: (() => void)[] = []; // state changes applied only after the message is posted
const stats = { posts: all.size, candidates: cands.length, judged: judged.size, launchReady: 0, playReady: 0, cards: 0, shadow: 0, blocked: 0, dropped: 0 };
const seenNow = (id: string) => { S.seen[id] = now; delete S.verdicts[id]; };
// Launch line: one card per topic, biggest topic first. A topic already carded within the cooldown drops its posts. Inside
// a topic the biggest post is tried first; a post blocked by the authenticity check is dropped without a cooldown and the
// next post on the topic is tried (at most TOPIC_TRIES per run), so a fake post cannot silence a real launch.
const TOPIC_TRIES = 3;
const byTopic = new Map<string, { c: Cand; j: Judged }[]>();
for (const x of launchPicks) {
  if (S.topics[x.j.topic_key]) { seenNow(x.c.p.id); continue; }
  const list = byTopic.get(x.j.topic_key) ?? [];
  if (!list.some((y) => y.c.p.id === x.c.p.id)) list.push(x);
  byTopic.set(x.j.topic_key, list);
}
const launchQueue = [...byTopic.values()].map((list) => list.sort((a, b) => b.c.p.views - a.c.p.views)).sort((a, b) => b[0].c.p.views - a[0].c.p.views);
stats.launchReady = launchQueue.length + realerts.length;
let launchSlots = Math.max(0, DAILY_CAP.launch - day.launch);
for (const { p, a } of realerts) {
  if (cards.length >= MAX_CARDS_PER_RUN || launchSlots <= 0) break;
  const md = card('Still climbing', a.summary, p, [`${(p.views / Math.max(a.views, 1)).toFixed(1)}x the views it had when first flagged ${Math.round((now - a.ts) / H)}h ago (${fmt(a.views)})`], null, null);
  if (SHADOW.launch) { console.log('[shadow] launch line card:\n' + md); a.re = true; stats.shadow++; continue; }
  cards.push(md); launchSlots--; commits.push(() => { a.re = true; day.launch++; });
}
for (const topic of launchQueue) {
  if (cards.length >= MAX_CARDS_PER_RUN || launchSlots <= 0) break; // over a cap: these posts stay unseen for next run
  for (const { c, j } of topic.slice(0, TOPIC_TRIES)) {
    const tracked = WATCHED.has(lc(c.p.handle)) || BRANDS.has(lc(c.p.handle));
    const heat = await heatCheck(c.p, tracked);
    if (heat.verdict === 'fake' || (heat.offTopic && j.lane !== 'launch')) {
      stats.blocked++; seenNow(c.p.id); // blocked: this post is dropped, the topic stays open
      console.log(`blocked @${c.p.handle} ${c.p.id}: ${heat.warn.join('; ') || 'off topic'}`);
      continue;
    }
    const w = await respond(j.lane === 'launch' ? 'new launch' : 'AI post taking off', j.summary, c.p, c.signals.join('; '), false);
    const md = card(j.lane === 'launch' ? 'New launch' : 'Taking off', j.summary, c.p, c.signals, heat, w);
    const mark = () => { S.topics[j.topic_key] = now; S.alerts[c.p.id] = { ts: now, views: c.p.views, summary: j.summary, re: false }; seenNow(c.p.id); };
    if (SHADOW.launch) { console.log('[shadow] launch line card:\n' + md); mark(); stats.shadow++; break; }
    cards.push(md); launchSlots--; commits.push(() => { mark(); day.launch++; });
    break;
  }
}
// Play line: packaged or remade by several people, plus a sign it is spreading; fresh; relevant; heat checked.
for (const pl of Object.values<any>(S.plays)) if (pl.status === 'watch' && ageH(pl.created) > FRESH_H) pl.status = 'late';
const playQueue = Object.values<any>(S.plays).filter((pl) => pl.status === 'watch' && (pl.packaged || Object.keys(pl.remakers).length >= REMAKERS_NEEDED) && pl.spread)
  .sort((a, b) => Object.keys(b.remakers).length - Object.keys(a.remakers).length || b.views - a.views);
stats.playReady = playQueue.length;
let playSlots = Math.max(0, DAILY_CAP.play - (SHADOW.play ? day.shadow : day.play));
for (const pl of playQueue) {
  if (playSlots <= 0 || (!SHADOW.play && cards.length >= MAX_CARDS_PER_RUN)) break;
  const notes: string[] = [];
  const lr = pl.likes / Math.max(pl.views, 1);
  if ((pl.views > 300_000 && lr < 0.003) || (pl.bookmarks > pl.likes && (pl.followers ?? Infinity) < 5000)) notes.push('Possible paid reach: engagement pattern is unusual');
  const k = lc(pl.handle);
  if (!S.prof[k]) { const u = (await fx(encodeURIComponent(pl.handle)))?.body?.user; const days = (now - Date.parse(u?.joined)) / (24 * H); const tpd = num(u?.tweets) !== null && days > 0 ? Number(u.tweets) / days : null; if (tpd !== null) S.prof[k] = { tpd, ts: now }; }
  if (S.prof[k] && S.prof[k].tpd > MAX_POSTS_PER_DAY) { pl.status = 'reject'; pl.reason = `posts ${S.prof[k].tpd.toFixed(0)} times a day`; stats.dropped++; continue; }
  const rem = Object.entries<string>(pl.remakers);
  const signals = [...pl.signals, pl.packaged ? `Packaged: ${pl.pack || 'the method is in the post'}` : '',
    rem.length ? `${rem.length} people made their own version: ${rem.slice(0, 4).map(([h, u]) => `[@${h}](${u})`).join(', ')}` : '',
    pl.earlier?.length ? `May not be the source: earlier versions at ${pl.earlier.map((u: string) => `[link](${u})`).join(', ')}` : '', ...notes].filter(Boolean);
  const w = await respond('play worth copying', pl.summary, pl, signals.join('; '), true);
  if (!w) { fail('model', `response for play ${pl.id} failed, retried next run`); continue; }
  if (w.relevant !== true) { pl.status = 'reject'; pl.reason = 'not something we can recreate: ' + clean(w.why_not); stats.dropped++; continue; }
  const heat = await heatCheck({ ...pl, id: pl.id }, false);
  if (heat.verdict === 'fake' || heat.offTopic) { pl.status = 'reject'; pl.reason = heat.warn.join('; ') || 'off topic'; stats.blocked++; continue; }
  const md = card(`Play worth copying${SHADOW.play ? ' (shadow)' : ''}`, pl.summary, pl, signals, heat, w, w.how);
  playSlots--;
  if (SHADOW.play) { console.log('[shadow] play line card:\n' + md); pl.status = 'shadowed'; day.shadow++; stats.shadow++; continue; }
  cards.push(md); commits.push(() => { pl.status = 'pushed'; day.play++; });
}

// ---------- 8. Post, then save ----------
// Keep the state bounded: newest dedupe marks only.
for (const k of ['seen', 'rec'] as const) { const e = Object.entries<number>(S[k]); if (e.length > 3000) S[k] = Object.fromEntries(e.sort((a, b) => b[1] - a[1]).slice(0, 3000)); }
stats.cards = cards.length;
const failNote = failed.size ? `\n\n_Sources that failed this run: ${[...failed].join(', ')}_` : '';
if (cards.length) await post(`**X signals worth reacting to** (${cards.length})\n\n${cards.join('\n\n---\n\n')}${failNote}`);
for (const f of commits) f();
await saveState(S);
console.log(JSON.stringify({ ...stats, searches, searchesSkipped, sweeps: sweeps.length, sweepFails, heatRuns, errors }));
