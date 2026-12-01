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

// Growth weekly brief: every Monday, last week (Monday to Sunday in TIME_ZONE) against the week before and the average
// of the 4 weeks before it, for the funnel (visitors, signups, activated, paid), by channel, by top landing pages and by
// top campaigns; the three biggest movers with their evidence; what is unknown (sources that failed, traffic with no
// known source); and three concrete next steps for a person to decide. Every number is computed in code. A tool-free
// model call only writes prose over those numbers: its text goes through cleanModelText, and any sentence carrying a
// number that is not in the computed facts is dropped.
// Schedule: cron "30 8 * * 1" in TIME_ZONE. Guide: ../../references/growth-weekly-brief.md.
// Read only: product analytics (PostHog HogQL) and last run's state. Writes one message a week.

// Product analytics (PostHog). The key is a personal API key with query read access, attached through a Connection.
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY': the variable NAME, never the key itself
const TIME_ZONE = '__TIME_ZONE__'; // weeks run Monday to Sunday here, e.g. 'America/New_York' or 'Europe/Berlin'
const VISITOR_EVENT = '$pageview'; // a visitor is a person with at least one of these in the week
const SIGNUP_EVENT = '__SIGNUP_EVENT__'; // e.g. 'user_signed_up'; a person counts in the week of their first one
// A person is activated in the week they have done ALL of these at least once (first time in NEW_WITHIN_DAYS).
const ACTIVATION_EVENTS: string[] = __ACTIVATION_EVENTS__; // e.g. ['onboarding_completed'] or ['project_created', 'invite_sent']
const CONVERSION_EVENT = '__CONVERSION_EVENT__'; // e.g. 'subscription_started'; '' leaves paid out
const REVENUE_EVENT = '__REVENUE_EVENT__'; // e.g. 'payment_succeeded'; '' leaves revenue out
const REVENUE_PROPERTY = '__REVENUE_PROPERTY__'; // numeric property on REVENUE_EVENT, e.g. 'amount'
const REVENUE_DIVISOR = 1; // 100 when REVENUE_PROPERTY is in cents
const CURRENCY = '__CURRENCY__'; // label only, e.g. 'USD'; revenue in several currencies is summed as is
const OUR_HOSTS: string[] = __OUR_HOSTS__; // e.g. ['northwind.example', 'www.northwind.example', 'app.northwind.example']
const TEAM_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: left out of every count

const NEW_WITHIN_DAYS = 90; // "first time" means the first in this many days before the window
const TOP_PAGES = 5; // landing pages and campaigns listed
const MIN_MOVE = 5; // a mover changes by at least this many people against the 4-week average
const MIN_BASE = 10; // a slice's change is scored against its 4-week average, never against less than this
const MAX_ROWS = 50_000;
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
const pretty = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const TZ = TIME_ZONE.replace(/[^A-Za-z0-9_/+\-]/g, '') || 'UTC';
const weekOf = (col: string) => `toString(toStartOfWeek(toDate(toTimeZone(${col}, '${TZ}')), 1))`; // the Monday
const inWindow = (col: string, start: string, end: string) => `toDate(toTimeZone(${col}, '${TZ}')) >= toDate('${start}') and toDate(toTimeZone(${col}, '${TZ}')) < toDate('${end}')`;
const prop = (name: string) => `ifNull(toString(person.properties.${safe(name)}), '')`;
const team = TEAM_EMAIL_DOMAINS.map((d) => `not (ifNull(person.properties.email, '') ilike '%@${safe(d)}')`).join(' and ') || '1';
// First touch, from the person's initial properties: utm source, medium, referrer, click id, landing path, campaign.
const DIMS = [prop('$initial_utm_source'), prop('$initial_utm_medium'), prop('$initial_referring_domain'),
  `if(${CLICK_IDS.map((k) => `${prop('$initial_' + k)} != ''`).join(' or ')}, 1, 0)`, prop('$initial_pathname'), prop('$initial_utm_campaign')];
const DIM_COLS = DIMS.map((_, i) => `c${i}`).join(', ');
// The same inputs from the page view itself. Anonymous visitors often have no person properties at all (analytics set to
// build person profiles for identified users only), so visitors are classified by their first page view of the week.
const ev = (name: string) => `ifNull(toString(properties.${safe(name)}), '')`;
const EV_DIMS = [ev('utm_source'), ev('utm_medium'), ev('$referring_domain'), `if(${CLICK_IDS.map((k) => `${ev(k)} != ''`).join(' or ')}, 1, 0)`, ev('$pathname'), ev('utm_campaign')];

/** Rows [week, src, med, ref, clk, path, campaign, n, 0] for people whose FIRST time doing all `events` (within
 *  NEW_WITHIN_DAYS) falls in [start, end). */
function firstsSql(events: string[], start: string, end: string) {
  const ev = events.map(safe);
  const at = ev.length === 1 ? `min(timestamp)` : `greatest(${ev.map((e) => `minIf(timestamp, event = '${e}')`).join(', ')})`;
  return `select ${weekOf('at')} w, ${DIM_COLS}, count() n, 0 from (
  select person_id, ${at} at, ${DIMS.map((c, i) => `argMin(${c}, timestamp) c${i}`).join(', ')}
  from events where event in (${ev.map((e) => `'${e}'`).join(', ')}) and ${team}
    and timestamp >= toDateTime('${addDays(start, -NEW_WITHIN_DAYS)} 00:00:00', 'UTC') and timestamp < toDateTime('${addDays(end, 1)} 00:00:00', 'UTC')
  group by person_id having ${ev.map((e) => `countIf(event = '${e}') > 0`).join(' and ')}
) as f where ${inWindow('at', start, end)}
group by w, ${DIM_COLS} limit ${MAX_ROWS}`;
}
/** Rows [week, ...dims, people, 0]: people with at least one VISITOR_EVENT in the week, by their first one that week. */
function visitorsSql(start: string, end: string) {
  return `select w, ${DIM_COLS}, count() n, 0 from (
  select person_id, ${weekOf('timestamp')} w, ${EV_DIMS.map((c, i) => `argMin(${c}, timestamp) c${i}`).join(', ')}
  from events where event = '${safe(VISITOR_EVENT)}' and ${team}
    and timestamp >= toDateTime('${addDays(start, -1)} 00:00:00', 'UTC') and timestamp < toDateTime('${addDays(end, 1)} 00:00:00', 'UTC')
    and ${inWindow('timestamp', start, end)}
  group by person_id, w
) as v group by w, ${DIM_COLS} limit ${MAX_ROWS}`;
}
/** Rows [week, ...dims, people, revenue] for every `event` in [start, end). */
function eventsSql(event: string, start: string, end: string, revenueProp = '') {
  const rev = revenueProp ? `sum(ifNull(toFloat(properties.${safe(revenueProp)}), 0))` : '0';
  return `select ${weekOf('timestamp')} w, ${DIMS.map((c, i) => `${c} c${i}`).join(', ')}, uniq(person_id) n, ${rev}
from events where event = '${safe(event)}' and ${team}
  and timestamp >= toDateTime('${addDays(start, -1)} 00:00:00', 'UTC') and timestamp < toDateTime('${addDays(end, 1)} 00:00:00', 'UTC')
  and ${inWindow('timestamp', start, end)}
group by w, ${DIM_COLS} limit ${MAX_ROWS}`;
}

// ---------- channels, pages, campaigns ----------
const hostOf = (v: string) => {
  if (!v || v === '$direct') return '';
  try { return new URL(/^[a-z]+:\/\//i.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};
const OURS = new Set(OUR_HOSTS.map((h) => h.replace(/^www\./, '').toLowerCase()));
/** Channel plus, for Direct, why the source is unknown. */
function channelOf(src: string, med: string, ref: string, clk: number): { ch: (typeof CHANNELS)[number]; untracked: string } {
  const s = src.trim().toLowerCase(), m = med.trim().toLowerCase(), h = hostOf(ref);
  if (clk || PAID_MEDIUMS.test(m)) return { ch: 'Paid', untracked: '' };
  if (s) {
    if (/social/.test(m) || SOCIAL_SOURCES.test(s) || SOCIAL_HOSTS.test(s)) return { ch: 'Social', untracked: '' };
    if (m === 'organic' || SEARCH_HOSTS.test(s) || /^(google|bing|duckduckgo|yahoo|baidu)$/.test(s)) return { ch: 'Organic search', untracked: '' };
    if (/referral|affiliate|partner/.test(m)) return { ch: 'Referral', untracked: '' };
    return { ch: 'Other', untracked: '' }; // email, newsletters, creators and other tagged links
  }
  if (!ref.trim()) return { ch: 'Direct', untracked: 'no web visit recorded' };
  if (!h) return { ch: 'Direct', untracked: 'no referrer' };
  if (OURS.has(h) || AUTH_HOSTS.test(h)) return { ch: 'Direct', untracked: 'source lost on your own site or a sign-in page' };
  if (SEARCH_HOSTS.test(h)) return { ch: 'Organic search', untracked: '' };
  if (SOCIAL_HOSTS.test(h)) return { ch: 'Social', untracked: '' };
  return { ch: 'Referral', untracked: '' };
}
/** Landing path with ids, email-like and long numeric segments masked, so it can be posted. */
const normPath = (p: string) => {
  if (!p.trim()) return '';
  const out = ('/' + p.split(/[?#]/)[0].replace(/^\/+/, '')).split('/').map((seg) => {
    let d = seg; try { d = decodeURIComponent(seg); } catch { /* keep as is */ }
    return d.includes('@') || /\d{5,}/.test(d) || seg.length >= 24 || (/\d/.test(seg) && seg.length >= 8) ? ':id' : seg;
  }).join('/');
  return short(out.replace(/(.)\/$/, '$1').replace(/[^\w\-/.:]/g, '').toLowerCase(), 60);
};
// Campaign names come from links anyone can craft and are posted as is: letters, digits, space, _ and - only.
const normCampaign = (c: string) => (c.includes('@') ? '' : short(c.trim().toLowerCase().replace(/[^\w\- ]/g, ''), 50));

// ---------- tallies ----------
// counts.get(metric) maps `${week}|${dim}` to a number; dims are 'all', 'ch:<channel>', 'lp:<path>', 'cp:<campaign>', 'un:<reason>'.
type Tally = Map<string, number>;
function tally(rows: any[][], useRevenue: boolean): Tally {
  const t: Tally = new Map();
  const add = (k: string, v: number) => t.set(k, (t.get(k) ?? 0) + v);
  for (const r of rows) {
    const v = useRevenue ? (num(r[8]) ?? 0) / REVENUE_DIVISOR : num(r[7]) ?? 0;
    const w = String(r[0]);
    const { ch, untracked } = channelOf(String(r[1] ?? ''), String(r[2] ?? ''), String(r[3] ?? ''), Number(r[4]) || 0);
    add(`${w}|all`, v); add(`${w}|ch:${ch}`, v);
    if (untracked) add(`${w}|un:${untracked}`, v);
    const lp = normPath(String(r[5] ?? '')); if (lp) add(`${w}|lp:${lp}`, v);
    const cp = normCampaign(String(r[6] ?? '')); if (cp) add(`${w}|cp:${cp}`, v);
  }
  return t;
}
const r1 = (x: number) => Math.round(x * 10) / 10;
type Cmp = { last: number; before: number; avg4: number };
const fmt = (x: number, money = false) => (money ? `${CURRENCY ? CURRENCY + ' ' : ''}${Math.round(x).toLocaleString('en-US')}` : r1(x).toLocaleString('en-US'));
const pctVs = (a: number, b: number) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%` : a ? 'new' : '=');
const dimName = (d: string) => d === 'all' ? 'in total' : d.startsWith('ch:') ? `from ${d.slice(3)}` : d.startsWith('lp:') ? `landing on ${d.slice(3)}` : `from campaign "${d.slice(3)}"`;

/** Only sentences whose every number appears in the facts survive: the model may not invent numbers. */
function keepGrounded(text: string, facts: unknown): string {
  const allowed = new Set<string>(['1', '2', '3', '4', '7']);
  for (const t of JSON.stringify(facts).match(/\d+(?:\.\d+)?/g) ?? []) { allowed.add(t); allowed.add(String(Math.round(Number(t)))); }
  return text.split(/(?<=[.!?])\s+/).filter((sentence) => /[.!?]$/.test(sentence) && // a cut-off last sentence is dropped
    (sentence.replace(/,(?=\d{3})/g, '').match(/\d+(?:\.\d+)?/g) ?? []).every((n) => allowed.has(n) || allowed.has(String(Number(n))))).join(' ');
}
const prose = (x: unknown, facts: unknown) => keepGrounded(cleanModelText(typeof x === 'string' ? x : ''), facts);

// ---------- run ----------
async function main() {
  const today = localYmd(NOW.getTime());
  const monday = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const W = [-35, -28, -21, -14, -7].map((n) => addDays(monday, n)); // W[4] is last week, W[3] the week before
  const start = W[0], end = monday;
  const prev = await lastState();
  if (prev?.lastWeek === W[4]) { console.log(`week of ${W[4]} already reported`); return; }

  type M = { key: string; label: string; money: boolean; sql: string };
  const metrics: M[] = [
    { key: 'visitors', label: 'Visitors', money: false, sql: visitorsSql(start, end) },
    { key: 'signups', label: 'Signups', money: false, sql: firstsSql([SIGNUP_EVENT], start, end) },
    ...(ACTIVATION_EVENTS.length ? [{ key: 'activated', label: 'Activated', money: false, sql: firstsSql(ACTIVATION_EVENTS, start, end) }] : []),
    ...(CONVERSION_EVENT ? [{ key: 'paid', label: 'Paid', money: false, sql: eventsSql(CONVERSION_EVENT, start, end) }] : []),
    ...(REVENUE_EVENT && REVENUE_PROPERTY ? [{ key: 'revenue', label: 'Revenue', money: true, sql: eventsSql(REVENUE_EVENT, start, end, REVENUE_PROPERTY) }] : []),
  ];
  const failed: string[] = [];
  const T = new Map<string, Tally>();
  await pool(metrics, 2, async (m) => {
    try {
      const { rows, truncated } = await hogql(m.sql);
      if (truncated) failed.push(`${m.label}: more than ${MAX_ROWS} rows, numbers are a floor`);
      T.set(m.key, tally(rows, m.money));
    } catch (e) { failed.push(`${m.label}: ${short((e as any)?.message ?? e, 120)}`); }
  });
  console.log(`week ${W[4]} (${TIME_ZONE}): read ${T.size} of ${metrics.length} metrics, failed ${failed.length}`);
  const cmp = (key: string, dim: string): Cmp => {
    const t = T.get(key); const g = (w: string) => t?.get(`${w}|${dim}`) ?? 0;
    return { last: r1(g(W[4])), before: r1(g(W[3])), avg4: r1((g(W[0]) + g(W[1]) + g(W[2]) + g(W[3])) / 4) };
  };
  const has = (k: string) => T.has(k);
  const S = has('signups') ? 'signups' : 'visitors';

  const lines: string[] = [`**Growth weekly brief, ${pretty(W[4])} to ${pretty(addDays(monday, -1))}, ${monday.slice(0, 4)}** (${TIME_ZONE})`];
  const SUMMARY_AT = lines.length; // the model's summary goes here
  const facts: any = { week: `${W[4]} to ${addDays(monday, -1)}`, funnel: [] as any[], channels: [] as any[], movers: [] as any[], unknown: [] as string[] };

  lines.push('', '**Funnel** (last week; week before / 4-week avg)');
  for (const m of metrics) {
    if (!has(m.key)) { lines.push(`- ${m.label}: could not be read.`); continue; }
    const c = cmp(m.key, 'all');
    lines.push(`- ${m.label}: **${fmt(c.last, m.money)}** (${fmt(c.before, m.money)} ${pctVs(c.last, c.before)} / ${fmt(c.avg4, m.money)} ${pctVs(c.last, c.avg4)})`);
    facts.funnel.push({ metric: m.label, ...c });
  }
  if (has('signups') && has('visitors')) {
    const v = cmp('visitors', 'all'), s = cmp('signups', 'all');
    if (v.last && v.avg4) lines.push(`- Visitor to signup: ${r1((100 * s.last) / v.last)}% (4-week avg ${r1((100 * s.avg4) / v.avg4)}%)`);
  }

  if (has(S)) {
    const others = metrics.filter((m) => m.key !== S && has(m.key));
    lines.push('', `**By channel** (${S} last week; week before / 4-week avg${others.length ? `; ${others.map((m) => m.label.toLowerCase()).join(', ')} last week` : ''})`);
    for (const ch of CHANNELS) {
      const c = cmp(S, `ch:${ch}`);
      if (!c.last && !c.before && !c.avg4) continue;
      const rest = others.map((m) => `${fmt(cmp(m.key, `ch:${ch}`).last, m.money)}${m.money ? '' : ' ' + m.label.toLowerCase()}`).join(', ');
      lines.push(`- ${ch}: ${c.last} (${c.before} / ${c.avg4})${rest ? ', ' + rest : ''}`);
      facts.channels.push({ channel: ch, metric: S, ...c });
    }
    // Top landing pages and campaigns by last week's signups (or visitors), with visitors alongside.
    for (const [prefix, title] of [['lp:', 'Top landing pages'], ['cp:', 'Top campaigns']] as const) {
      const t = T.get(S)!;
      const top = [...t].filter(([k]) => k.startsWith(`${W[4]}|${prefix}`)).sort((a, b) => b[1] - a[1]).slice(0, TOP_PAGES);
      if (!top.length) continue;
      lines.push('', `**${title}** (${S} last week; 4-week avg${S !== 'visitors' && has('visitors') ? '; visitors' : ''})`);
      for (const [k] of top) {
        const dim = k.slice(W[4].length + 1), c = cmp(S, dim);
        const vis = S !== 'visitors' && has('visitors') ? `, ${fmt(cmp('visitors', dim).last)} visitors` : '';
        lines.push(`- ${dim.slice(3)}: ${c.last} (${c.avg4}${vis})`);
      }
    }
  }

  // Movers: slices (channel, landing page, campaign) whose change against the 4-week average is largest for its size,
  // scored change squared over the average (a big change on a big base beats a big percentage on a tiny one). Totals are
  // already in the funnel lines; at most two movers per metric.
  const cands: { metric: string; key: string; dim: string; c: Cmp; score: number }[] = [];
  for (const m of metrics.filter((x) => !x.money && has(x.key))) {
    const dims = new Set([...T.get(m.key)!.keys()].filter((k) => k.startsWith(W[4]) || k.startsWith(W[3])).map((k) => k.slice(11)).filter((d) => !d.startsWith('un:')));
    for (const dim of dims) {
      const c = cmp(m.key, dim), d = c.last - c.avg4;
      const big = m.key === 'visitors' ? 10 : 1; // visitor counts run larger, so their bars are higher
      if (dim !== 'all' && Math.abs(d) >= MIN_MOVE * big) cands.push({ metric: m.label, key: m.key, dim, c, score: (d * d) / Math.max(c.avg4, MIN_BASE * big) / big });
    }
  }
  const movers = cands.sort((a, b) => b.score - a.score).filter((x, i, a) => a.slice(0, i).filter((y) => y.key === x.key).length < 2).slice(0, 3);
  for (const x of movers) {
    // Evidence: the neighbouring funnel step in the same slice tells traffic changes from conversion changes.
    const base = x.key === 'signups' ? 'visitors' : 'signups';
    const same = has(base) ? { metric: base, ...cmp(base, x.dim) } : null;
    facts.movers.push({ id: facts.movers.length + 1, what: `${x.metric} ${dimName(x.dim)}`, ...x.c, change: r1(x.c.last - x.c.avg4), sameSlice: same });
  }

  // What is unknown: failed reads, traffic with no known source, metrics not tracked.
  if (has(S)) {
    const tot = cmp(S, 'all').last;
    const parts = [...T.get(S)!].filter(([k]) => k.startsWith(`${W[4]}|un:`)).map(([k, v]) => `${v} ${k.slice(W[4].length + 4)}`);
    const n = [...T.get(S)!].filter(([k]) => k.startsWith(`${W[4]}|un:`)).reduce((a, [, v]) => a + v, 0);
    if (n) facts.unknown.push(`${n} of ${tot} ${S} last week (${Math.round((100 * n) / (tot || 1))}%) have no known source: ${parts.join(', ')}.`);
  }
  for (const f of failed) facts.unknown.push(`Could not read ${f}.`);
  if (!ACTIVATION_EVENTS.length) facts.unknown.push('Activation is not configured.');
  if (!CONVERSION_EVENT) facts.unknown.push('Paid conversions are not configured.');

  let said: any = null;
  if (facts.funnel.length) {
    said = await modelJson(
      'You write the prose of a weekly growth brief for a small team. You get computed numbers only. Return {"summary": two or three sentences on how last week went, "movers": one sentence per mover id (an array in id order) on the most likely reason, using sameSlice (the neighbouring funnel step in the same slice: did traffic move, or the rate) and the other numbers given, or saying the cause is not visible in these numbers, "steps": exactly three concrete next steps a person can decide on this week, each tied to a mover or an unknown, each one sentence starting with a verb such as Check, Fix, Move or Test}. Use only numbers that appear in the input, never compute new ones, round money to whole units, never name campaigns, launches, holidays or competitors that are not in the input. No links, no headings, no dashes between clauses.',
      facts, 3000);
  }
  const summary = prose(said?.summary, facts);
  if (summary) lines.splice(SUMMARY_AT, 0, summary);

  if (movers.length) {
    lines.push('', '**Biggest movers** (last week; week before / 4-week avg)');
    facts.movers.forEach((x: any, i: number) => {
      const why = prose(Array.isArray(said?.movers) ? said.movers[i] : '', facts);
      const ev = x.sameSlice ? ` Same slice, ${x.sameSlice.metric}: ${x.sameSlice.last} (${x.sameSlice.before} / ${x.sameSlice.avg4}).` : '';
      lines.push(`${i + 1}. ${x.what}: ${x.last} (${x.before} / ${x.avg4}, ${pctVs(x.last, x.avg4)}).${ev}${why ? ' ' + why : ''}`);
    });
  }
  if (facts.unknown.length) lines.push('', '**Unknown**', ...facts.unknown.map((u: string) => `- ${u}`));

  let steps: string[] = (Array.isArray(said?.steps) ? said.steps : []).map((s: unknown) => prose(s, facts)).filter(Boolean).slice(0, 3);
  if (steps.length < 3) { // fallback proposals from the computed facts
    const auto = [
      ...facts.movers.map((x: any) => x.change > 0 ? `Decide whether to put more behind ${x.what.toLowerCase()}, which rose to ${x.last} against a 4-week average of ${x.avg4}.` : `Decide who checks what changed for ${x.what.toLowerCase()}, which fell to ${x.last} against a 4-week average of ${x.avg4}.`),
      ...(facts.unknown.length ? ['Decide whether to tag more of your own links with UTMs and keep them through sign-in, so fewer signups have no known source.'] : []),
    ];
    steps = [...steps, ...auto.filter((a) => !steps.includes(a))].slice(0, 3);
  }
  if (steps.length) lines.push('', '**Next steps, for you to decide**', ...steps.map((s, i) => `${i + 1}. ${s}`));

  await post(lines.join('\n'));
  if (!has(S)) return; // nothing usable: no state saved, so a re-run reports this week again
  await saveState({ lastWeek: W[4], savedAt: NOW.toISOString(), funnel: facts.funnel });
}
await main();
