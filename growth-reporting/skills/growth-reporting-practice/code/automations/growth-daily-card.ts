// ===== Shared helpers: identical in every template in this folder, and based on the shared helper block of the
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

// Growth daily card: one short message a day with yesterday's signups, activations, paid conversions and revenue, in
// total and by channel (paid, organic search, social, referral, direct, other), each against the same weekday last week
// and the trailing 7-day average, plus one or two plain-language lines on what moved and the most likely reason.
// The movers and their likely drivers are computed in code; a tool-free model call only puts them into words, and any
// sentence carrying a number that is not in the computed facts is dropped.
// Schedule: cron "10 9 * * *" in TIME_ZONE. Guide: ../../references/growth-daily-card.md.
// Read only: product analytics (PostHog HogQL) and last run's state. Writes one message a day.

// Product analytics (PostHog). The key is a personal API key with query read access, attached through a Connection.
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY': the variable NAME, never the key itself
const TIME_ZONE = '__TIME_ZONE__'; // the day the card reports, e.g. 'America/New_York' or 'Europe/Berlin'
const SIGNUP_EVENT = '__SIGNUP_EVENT__'; // e.g. 'user_signed_up'; a person counts on the day of their first one
// A person is activated on the day they have done ALL of these at least once (first time in NEW_WITHIN_DAYS).
const ACTIVATION_EVENTS: string[] = __ACTIVATION_EVENTS__; // e.g. ['onboarding_completed'] or ['project_created', 'invite_sent']
const CONVERSION_EVENT = '__CONVERSION_EVENT__'; // e.g. 'subscription_started'; '' leaves paid conversions out
const REVENUE_EVENT = '__REVENUE_EVENT__'; // e.g. 'payment_succeeded'; '' leaves revenue out
const REVENUE_PROPERTY = '__REVENUE_PROPERTY__'; // numeric property on REVENUE_EVENT, e.g. 'amount'
const REVENUE_DIVISOR = 1; // 100 when REVENUE_PROPERTY is in cents
const CURRENCY = '__CURRENCY__'; // label only, e.g. 'USD'; revenue in several currencies is summed as is
const OUR_HOSTS: string[] = __OUR_HOSTS__; // e.g. ['northwind.example', 'www.northwind.example', 'app.northwind.example']
const TEAM_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: left out of every count

const NEW_WITHIN_DAYS = 90; // "first time" means the first in this many days before the window
const MIN_MOVE = 3; // a count must move at least this much against the 7-day average to be called a move
const MIN_MOVE_SHARE = 0.25; // and at least this share of the average (revenue uses the share alone)
const MAX_MOVES = 3; // moves handed to the model; it writes one or two lines over them
const MAX_ROWS = 10_000;
const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id', 'twclid', 'dclid'];
const PAID_MEDIUMS = /^(cpc|ppc|paid|paidsearch|paid_search|paid[_-]?social|cpm|cpv|display|ads?)$/i;
const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo|baidu|ecosia|yandex|naver|brave|startpage|qwant)\.[a-z.]+$/i;
const SOCIAL_HOSTS = /(^|\.)(t\.co|x\.com|twitter\.com|linkedin\.com|lnkd\.in|facebook\.com|fb\.com|instagram\.com|reddit\.com|youtube\.com|tiktok\.com|threads\.net|pinterest\.com|news\.ycombinator\.com)$/i;
const SOCIAL_SOURCES = /^(x|twitter|linkedin|facebook|fb|instagram|ig|reddit|youtube|yt|tiktok|threads|pinterest|social)$/i;
const AUTH_HOSTS = /(^|\.)(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|github\.com|auth0\.com|okta\.com)$/i;
const CHANNELS = ['Paid', 'Organic search', 'Social', 'Referral', 'Direct', 'Other'] as const;

// ---------- product analytics ----------
async function hogql(sql: string): Promise<{ rows: any[][]; truncated: boolean }> {
  const key = (process.env[POSTHOG_KEY_ENV] || '').trim();
  if (!key) throw new Error('analytics key not available in this run');
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${POSTHOG_HOST}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql }, refresh: 'force_blocking' }), signal: AbortSignal.timeout(120_000),
    });
    if (r.status === 401 || r.status === 403) throw new Error(`analytics key refused (${r.status})`);
    if (r.ok) { const j: any = await r.json(); return { rows: j.results ?? [], truncated: !!j.hasMore }; }
    const why = short((await r.text().catch(() => '')).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '(email)'), 200); // never echo an email
    if (r.status === 400) throw new Error(`analytics query rejected: ${why}`); // a bad query does not get better on retry
    console.error(`analytics ${r.status}, retrying`);
    await sleep(15_000);
  }
  throw new Error('analytics query failed 3 times');
}
const safe = (s: string) => String(s).replace(/[^A-Za-z0-9._$\-]/g, '');
const DAY = 86_400_000;
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const localYmd = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const weekdayOf = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const prettyDay = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const TZ = TIME_ZONE.replace(/[^A-Za-z0-9_/+\-]/g, '') || 'UTC';
const localDay = (col: string) => `toString(toDate(toTimeZone(${col}, '${TZ}')))`;
const prop = (name: string) => `ifNull(toString(person.properties.${safe(name)}), '')`;
const team = TEAM_EMAIL_DOMAINS.map((d) => `not (ifNull(person.properties.email, '') ilike '%@${safe(d)}')`).join(' and ') || '1';
// First-touch inputs for the channel, from the person's initial properties (set once, on their first visit).
const CH = [prop('$initial_utm_source'), prop('$initial_utm_medium'), prop('$initial_referring_domain'),
  `if(${CLICK_IDS.map((k) => `${prop('$initial_' + k)} != ''`).join(' or ')}, 1, 0)`];

/** Rows [day, src, med, ref, clk, n, revenue] for people whose FIRST time doing all `events` (within NEW_WITHIN_DAYS)
 *  falls on a local day in [start, end). */
function firstsSql(events: string[], start: string, end: string) {
  const ev = events.map(safe);
  const at = ev.length === 1 ? `min(timestamp)` : `greatest(${ev.map((e) => `minIf(timestamp, event = '${e}')`).join(', ')})`;
  return `select ${localDay('at')} d, c0, c1, c2, c3, count() n, 0 from (
  select person_id, ${at} at, ${CH.map((c, i) => `argMin(${c}, timestamp) c${i}`).join(', ')}
  from events where event in (${ev.map((e) => `'${e}'`).join(', ')}) and ${team}
    and timestamp >= toDateTime('${addDays(start, -NEW_WITHIN_DAYS)} 00:00:00', 'UTC') and timestamp < toDateTime('${addDays(end, 1)} 00:00:00', 'UTC')
  group by person_id having ${ev.map((e) => `countIf(event = '${e}') > 0`).join(' and ')}
) as f
where toDate(toTimeZone(at, '${TZ}')) >= toDate('${start}') and toDate(toTimeZone(at, '${TZ}')) < toDate('${end}')
group by d, c0, c1, c2, c3 limit ${MAX_ROWS}`;
}
/** Rows [day, src, med, ref, clk, people, revenue] for every `event` on a local day in [start, end). */
function eventsSql(event: string, start: string, end: string, revenueProp = '') {
  const rev = revenueProp ? `sum(ifNull(toFloat(properties.${safe(revenueProp)}), 0))` : '0';
  return `select ${localDay('timestamp')} d, ${CH.map((c, i) => `${c} c${i}`).join(', ')}, uniq(person_id) n, ${rev}
from events where event = '${safe(event)}' and ${team}
  and timestamp >= toDateTime('${addDays(start, -1)} 00:00:00', 'UTC') and timestamp < toDateTime('${addDays(end, 1)} 00:00:00', 'UTC')
  and toDate(toTimeZone(timestamp, '${TZ}')) >= toDate('${start}') and toDate(toTimeZone(timestamp, '${TZ}')) < toDate('${end}')
group by d, c0, c1, c2, c3 limit ${MAX_ROWS}`;
}

// ---------- channels ----------
const hostOf = (v: string) => {
  if (!v || v === '$direct') return '';
  try { return new URL(/^[a-z]+:\/\//i.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};
const OURS = new Set(OUR_HOSTS.map((h) => h.replace(/^www\./, '').toLowerCase()));
/** One channel from first-touch UTMs, click ids and referrer. Own-site and sign-in referrers count as Direct (the real
 *  source was lost on the way); so does a person with no web visit recorded. */
function channelOf(src: string, med: string, ref: string, clk: number): (typeof CHANNELS)[number] {
  const s = src.trim().toLowerCase(), m = med.trim().toLowerCase(), h = hostOf(ref);
  if (clk || PAID_MEDIUMS.test(m)) return 'Paid';
  if (s) {
    if (/social/.test(m) || SOCIAL_SOURCES.test(s) || SOCIAL_HOSTS.test(s)) return 'Social';
    if (m === 'organic' || SEARCH_HOSTS.test(s) || /^(google|bing|duckduckgo|yahoo|baidu)$/.test(s)) return 'Organic search';
    if (/referral|affiliate|partner/.test(m)) return 'Referral';
    return 'Other'; // email, newsletters, creators and other tagged links
  }
  if (!h || OURS.has(h) || AUTH_HOSTS.test(h)) return 'Direct';
  if (SEARCH_HOSTS.test(h)) return 'Organic search';
  if (SOCIAL_HOSTS.test(h)) return 'Social';
  return 'Referral';
}

// ---------- series ----------
type Series = { byDay: Map<string, number>; byDayChannel: Map<string, number> }; // key `${day}|${channel}`
function toSeries(rows: any[][], useRevenue: boolean): Series {
  const s: Series = { byDay: new Map(), byDayChannel: new Map() };
  for (const r of rows) {
    const v = useRevenue ? (num(r[6]) ?? 0) / REVENUE_DIVISOR : num(r[5]) ?? 0;
    const ch = channelOf(String(r[1] ?? ''), String(r[2] ?? ''), String(r[3] ?? ''), Number(r[4]) || 0);
    s.byDay.set(r[0], (s.byDay.get(r[0]) ?? 0) + v);
    s.byDayChannel.set(`${r[0]}|${ch}`, (s.byDayChannel.get(`${r[0]}|${ch}`) ?? 0) + v);
  }
  return s;
}
const r1 = (x: number) => Math.round(x * 10) / 10;
type Cmp = { now: number; lastWeek: number; avg7: number };
function compare(s: Series, day: string, channel?: string): Cmp {
  const get = (d: string) => (channel ? s.byDayChannel.get(`${d}|${channel}`) : s.byDay.get(d)) ?? 0;
  let sum = 0; for (let i = 1; i <= 7; i++) sum += get(addDays(day, -i));
  return { now: r1(get(day)), lastWeek: r1(get(addDays(day, -7))), avg7: r1(sum / 7) };
}
/** A move: off the 7-day average by at least MIN_MOVE (counts only) and by at least MIN_MOVE_SHARE of it. */
const moved = (c: Cmp, money: boolean) => {
  const d = Math.abs(c.now - c.avg7);
  if (!d || (!money && d < MIN_MOVE)) return false;
  return c.avg7 > 0 ? d / c.avg7 >= MIN_MOVE_SHARE : true;
};
const fmt = (x: number, money: boolean) => (money ? `${CURRENCY ? CURRENCY + ' ' : ''}${Math.round(x).toLocaleString('en-US')}` : r1(x).toLocaleString('en-US'));
const pctVs = (a: number, b: number) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%` : a ? 'new' : '=');

/** Only sentences whose every number appears in the facts survive: the model may not invent numbers. */
function keepGrounded(text: string, facts: unknown): string {
  const allowed = new Set<string>(['1', '2', '3', '4', '7']);
  for (const t of JSON.stringify(facts).match(/\d+(?:\.\d+)?/g) ?? []) { allowed.add(t); allowed.add(String(Math.round(Number(t)))); }
  return text.split(/(?<=[.!?])\s+/).filter((sentence) => /[.!?]$/.test(sentence) && // a cut-off last sentence is dropped
    (sentence.replace(/,(?=\d{3})/g, '').match(/\d+(?:\.\d+)?/g) ?? []).every((n) => allowed.has(n) || allowed.has(String(Number(n))))).join(' ');
}

// ---------- run ----------
async function main() {
  const today = localYmd(NOW.getTime());
  const day = addDays(today, -1); // yesterday in TIME_ZONE
  const start = addDays(day, -7), end = addDays(day, 1); // 8 local days: the 7 before yesterday, and yesterday
  const prev = await lastState();
  if (prev?.lastDay === day) { console.log(`card for ${day} already posted`); return; }

  type M = { key: string; label: string; unit: string; money: boolean; sql: string; revenue: boolean };
  const metrics: M[] = [
    { key: 'signups', label: 'Signups', unit: 'signups', money: false, sql: firstsSql([SIGNUP_EVENT], start, end), revenue: false },
    ...(ACTIVATION_EVENTS.length ? [{ key: 'activations', label: 'Activations', unit: 'activated', money: false, sql: firstsSql(ACTIVATION_EVENTS, start, end), revenue: false }] : []),
    ...(CONVERSION_EVENT ? [{ key: 'conversions', label: 'Paid conversions', unit: 'paid', money: false, sql: eventsSql(CONVERSION_EVENT, start, end), revenue: false }] : []),
    ...(REVENUE_EVENT && REVENUE_PROPERTY ? [{ key: 'revenue', label: 'Revenue', unit: '', money: true, sql: eventsSql(REVENUE_EVENT, start, end, REVENUE_PROPERTY), revenue: true }] : []),
  ];
  const failed: string[] = [];
  const series = new Map<string, Series>();
  await pool(metrics, 2, async (m) => {
    try {
      const { rows, truncated } = await hogql(m.sql);
      if (truncated) failed.push(`${m.label}: more than ${MAX_ROWS} rows, shown numbers are a floor`);
      series.set(m.key, toSeries(rows, m.revenue));
    } catch (e) { failed.push(`${m.label}: ${short((e as any)?.message ?? e, 120)}`); }
  });
  console.log(`day ${day} (${TIME_ZONE}): read ${series.size} of ${metrics.length} metrics, failed ${failed.length}`);

  const wd = weekdayOf(day);
  const lines: string[] = [`**Growth, ${prettyDay(day)}** (${TIME_ZONE})`];
  const facts: any = { day, weekday: wd, metrics: [] as any[], moves: [] as any[] };
  for (const m of metrics) {
    const s = series.get(m.key);
    if (!s) { lines.push(`${m.label}: could not be read.`); continue; }
    const c = compare(s, day);
    lines.push(`${m.label}: **${fmt(c.now, m.money)}** (last ${wd} ${fmt(c.lastWeek, m.money)} ${pctVs(c.now, c.lastWeek)}, 7-day avg ${fmt(c.avg7, m.money)} ${pctVs(c.now, c.avg7)})`);
    facts.metrics.push({ metric: m.label, ...c });
  }

  // By channel: yesterday's counts, with the same weekday last week and the 7-day average for signups.
  const sig = series.get('signups');
  if (sig) {
    lines.push('', `**By channel** (signups vs last ${wd} / 7-day avg${metrics.length > 1 ? `, then ${metrics.slice(1).map((m) => m.unit || 'revenue').join(', ')} yesterday` : ''})`);
    for (const ch of CHANNELS) {
      const c = compare(sig, day, ch);
      const others = metrics.slice(1).filter((m) => series.has(m.key)).map((m) => {
        const v = compare(series.get(m.key)!, day, ch).now;
        return v ? `${fmt(v, m.money)}${m.unit ? ' ' + m.unit : ''}` : '';
      }).filter(Boolean);
      if (!c.now && !c.lastWeek && !c.avg7 && !others.length) continue;
      lines.push(`- ${ch}: ${c.now} (${c.lastWeek} / ${c.avg7})${others.length ? ', ' + others.join(', ') : ''}`);
    }
  }

  // What moved: totals and channels against the 7-day average, with the channel that carried most of each change.
  for (const m of metrics) {
    const s = series.get(m.key); if (!s) continue;
    const t = compare(s, day);
    if (moved(t, m.money)) {
      const dir = Math.sign(t.now - t.avg7);
      const drivers = CHANNELS.map((ch) => ({ channel: ch, ...compare(s, day, ch) }))
        .map((x) => ({ ...x, change: r1(x.now - x.avg7) })).filter((x) => Math.sign(x.change) === dir)
        .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
      const top = drivers[0];
      facts.moves.push({
        metric: m.label, scope: 'total', ...t, change: r1(t.now - t.avg7),
        likelyDriver: top ? { channel: top.channel, now: top.now, avg7: top.avg7, change: top.change, shareOfChange: Math.round((top.change / (t.now - t.avg7)) * 100) } : null,
        signupsMovedSameWay: m.key !== 'signups' && sig ? Math.sign(compare(sig, day).now - compare(sig, day).avg7) === dir : null,
      });
    } else if (m.key === 'signups') {
      // Total steady, but a channel can still swing (one channel up, another down).
      for (const ch of CHANNELS) {
        const c = compare(s, day, ch);
        if (moved(c, false)) facts.moves.push({ metric: m.label, scope: `channel ${ch}`, ...c, change: r1(c.now - c.avg7) });
      }
    }
  }
  facts.moves = facts.moves.sort((a: any, b: any) => Math.abs(b.change / (b.avg7 || 1)) - Math.abs(a.change / (a.avg7 || 1))).slice(0, MAX_MOVES);

  if (facts.moves.length) {
    const said = await modelText(
      'You write one or two plain-language sentences for a daily growth message about yesterday (call it yesterday). You get computed numbers only. Say what moved most and the most likely reason, using only likelyDriver, signupsMovedSameWay and the channel moves given. Use only numbers that appear in the input, never compute new ones, never guess causes outside the data (no campaigns, launches or holidays unless named in the input). No headings, no lists, no links, no dashes between clauses. If a reason is not supported, say the cause is not visible in these numbers.',
      facts);
    const text = keepGrounded(cleanModelText(said ?? ''), facts);
    const fallback = facts.moves.slice(0, 2).map((x: any) => `${x.metric}${x.scope === 'total' ? '' : ' from ' + x.scope.replace('channel ', '')} ${x.change > 0 ? 'up' : 'down'} ${Math.abs(x.change)} on the 7-day average${x.likelyDriver ? `, mostly ${x.likelyDriver.channel} (${x.likelyDriver.change > 0 ? '+' : ''}${x.likelyDriver.change})` : ''}.`).join(' ');
    lines.push('', `**What moved**: ${text || fallback}`);
  } else if (sig) {
    lines.push('', `**What moved**: nothing beyond the usual day to day range (at least ${MIN_MOVE} and ${Math.round(MIN_MOVE_SHARE * 100)}% off the 7-day average).`);
  }
  if (failed.length) lines.push('', `Could not read: ${failed.join('; ')}. No numbers are shown for those.`);

  await post(lines.join('\n'));
  if (!sig) return; // no state saved, so a re-run today reports the same day again
  await saveState({ lastDay: day, savedAt: NOW.toISOString() });
}
await main();
