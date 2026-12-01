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

// Attribution coverage: once a week, for last week's signups and paid conversions, the share whose source can be
// explained (click id, UTM, referrer, first-touch properties) against unknown, split by channel with the change on the
// week before, plus the biggest unexplained pockets (landing page and referrer) and the likely fix for each.
// Schedule: cron "13 9 * * 1" (Mondays). Guide: ../../references/attribution-coverage.md.
// Read only: product analytics (PostHog HogQL) and last run's state. Writes one message a week.

// Product analytics (PostHog). The key is a personal API key with query read access, attached through a Connection.
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY': the variable NAME, never the key itself
const SIGNUP_EVENT = '__SIGNUP_EVENT__'; // e.g. 'user_signed_up' or 'workspace_created'
const CONVERSION_EVENT = '__CONVERSION_EVENT__'; // e.g. 'subscription_started'; '' leaves paid conversions out
const OUR_HOSTS: string[] = __OUR_HOSTS__; // e.g. ['northwind.example', 'www.northwind.example', 'app.northwind.example']
const TEAM_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: left out of every count
// Prefix of first-touch properties your site writes onto events (ft_utm_source, ft_gclid, ft_referrer); '' if none.
const FIRST_TOUCH_PREFIX = '__FIRST_TOUCH_PREFIX__'; // e.g. 'ft_' or ''
const MENTION = '__MENTION__'; // e.g. '@Dana' to tag someone when coverage drops; '' tags nobody

const LOOKBACK_DAYS = 30; // how far before the signup the first page view is looked for
const NEW_WITHIN_DAYS = 90; // a person counts when their first event of that name in this many days falls in the week
const MIN_SAMPLE = 20; // under this many in a week the shares are a signal, not a trend
const DROP_ALERT_POINTS = 10; // explained share falling more than this against last week is called out
const POCKETS_SHOWN = 5;
const MAX_ROWS = 20_000;
// Click ids that mark paid traffic. Facebook adds fbclid to organic (unpaid) links too, so some unpaid Facebook visits
// count as paid; drop 'fbclid' if that matters for you.
const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id', 'twclid', 'dclid'];
const PAID_MEDIUMS = ['cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'paid_social', 'paidsocial', 'cpm', 'cpv', 'display'];
const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo|baidu|ecosia|yandex|naver|brave|startpage|qwant)\.[a-z.]+$/i;
const AI_HOSTS = /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com|phind\.com)$/i;
const SOCIAL_HOSTS = /(^|\.)(t\.co|x\.com|twitter\.com|linkedin\.com|lnkd\.in|facebook\.com|instagram\.com|reddit\.com|youtube\.com|tiktok\.com|threads\.net|news\.ycombinator\.com)$/i;
// Sign-in round trips: a first page with one of these referrers was recorded after the sign-in redirect.
const AUTH_HOSTS = /(^|\.)(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|github\.com|auth0\.com|okta\.com)$/i;

// ---------- product analytics ----------
async function hogql(sql: string): Promise<any[][]> {
  const key = (process.env[POSTHOG_KEY_ENV] || '').trim();
  if (!key) throw new Error('analytics key not available in this run');
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${POSTHOG_HOST}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql }, refresh: 'force_blocking' }), signal: AbortSignal.timeout(120_000),
    });
    if (r.status === 401 || r.status === 403) throw new Error(`analytics key refused (${r.status})`);
    if (r.ok) return ((await r.json()) as any).results ?? [];
    const why = short((await r.text().catch(() => '')).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '(email)'), 200); // never echo an email
    if (r.status === 400) throw new Error(`analytics query rejected: ${why}`); // a bad query does not get better on retry
    console.error(`analytics ${r.status}, retrying`);
    await sleep(15_000);
  }
  throw new Error('analytics query failed 3 times');
}
const safe = (s: string) => String(s).replace(/[^A-Za-z0-9._$\-]/g, '');
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const DAY = 86_400_000;
const FT_FIELDS = ['utm_source', 'utm_medium', 'referrer', 'landing_path', ...CLICK_IDS];

type Row = { iurl: string; iref: string; isrc: string; imed: string; url: string; ref: string; pv: number; ft: Record<string, string> };
/** One row per person whose first EVENT (within NEW_WITHIN_DAYS) falls in [startMs, endMs): the first page view before
 *  it (URL, referrer), first-touch properties from their events, and the person's initial properties. No emails. */
async function people(event: string, startMs: number, endMs: number): Promise<Row[]> {
  const st = utc(startMs), en = utc(endMs), lb = utc(startMs - NEW_WITHIN_DAYS * DAY);
  const team = TEAM_EMAIL_DOMAINS.map((d) => `not (ifNull(person.properties.email, '') ilike '%@${safe(d)}')`).join(' and ') || '1';
  const ft = FT_FIELDS.map((f, i) => {
    if (!FIRST_TOUCH_PREFIX) return `'' f${i}`;
    const p = `e.properties.${safe(FIRST_TOUCH_PREFIX + f)}`;
    return `argMinIf(toString(${p}), e.timestamp, ${p} is not null and toString(${p}) != '') f${i}`;
  }).join(', ');
  const rows = await hogql(`
with conv as (
  select person_id pid, min(timestamp) at,
    any(person.properties.$initial_current_url) iurl, any(person.properties.$initial_referring_domain) iref,
    any(person.properties.$initial_utm_source) isrc, any(person.properties.$initial_utm_medium) imed
  from events where event = '${safe(event)}' and timestamp >= toDateTime('${lb}', 'UTC') and timestamp < toDateTime('${en}', 'UTC') and ${team}
  group by pid having at >= toDateTime('${st}', 'UTC')
),
t as (
  select e.person_id pid, argMinIf(e.properties.$current_url, e.timestamp, e.event = '$pageview') url,
    argMinIf(e.properties.$referrer, e.timestamp, e.event = '$pageview') ref, countIf(e.event = '$pageview') pv, ${ft}
  from events e inner join conv c on e.person_id = c.pid
  where e.timestamp >= toDateTime('${st}', 'UTC') - interval ${LOOKBACK_DAYS + 7} day and e.timestamp < toDateTime('${en}', 'UTC')
    and e.timestamp <= c.at and e.timestamp >= c.at - interval ${LOOKBACK_DAYS} day
  group by e.person_id
)
select c.iurl, c.iref, c.isrc, c.imed, t.url, t.ref, t.pv, ${FT_FIELDS.map((_, i) => `t.f${i}`).join(', ')}
from conv c left join t on t.pid = c.pid limit ${MAX_ROWS}`);
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
  return rows.map((r) => ({
    iurl: s(r[0]), iref: s(r[1]), isrc: s(r[2]), imed: s(r[3]), url: s(r[4]), ref: s(r[5]), pv: Number(r[6]) || 0,
    ft: Object.fromEntries(FT_FIELDS.map((f, i) => [f, s(r[7 + i])])),
  }));
}

// ---------- classification ----------
const parseUrl = (u: string): URL | null => { try { return u ? new URL(u) : null; } catch { return null; } };
/** Host of a referrer given as a URL or a bare domain ('$direct' and '' mean none). */
const hostOf = (v: string) => {
  if (!v || v === '$direct') return '';
  const u = parseUrl(/^[a-z]+:\/\//i.test(v) ? v : 'https://' + v);
  return u ? u.hostname.replace(/^www\./, '').toLowerCase() : '';
};
const OURS = new Set(OUR_HOSTS.map((h) => h.replace(/^www\./, '').toLowerCase()));
/** Landing path with the query string and fragment removed and ids folded, so /invite/8f3a... and /invite/91bc... are
 *  one pocket. Segments that look like an email or hold a long number are masked too: the path is posted. */
const normPath = (p: string) => {
  const bare = p.split(/[?#]/)[0];
  const out = ('/' + bare.replace(/^\/+/, '')).split('/').map((seg) => {
    let d = seg; try { d = decodeURIComponent(seg); } catch { /* keep as is */ }
    return d.includes('@') || /\d{5,}/.test(d) || seg.length >= 20 || (/\d/.test(seg) && seg.length >= 8) ? ':id' : seg;
  }).join('/');
  return short(out.replace(/(.)\/$/, '$1').toLowerCase(), 60);
};

type Verdict = { channel: string; known: boolean; landing: string; from: string; noMedium: boolean };
const UNKNOWN = { lost: 'Unknown: from your own site, parameters lost', auth: 'Unknown: first page after a sign-in redirect', none: 'Unknown: no page view before it', direct: 'Unknown: direct, no referrer' };

function classify(r: Row): Verdict {
  const urls = [parseUrl(r.url), parseUrl(r.iurl)].filter((u): u is URL => !!u);
  const q = (k: string) => { for (const u of urls) { const v = u.searchParams.get(k); if (v) return v; } return ''; };
  const clickId = CLICK_IDS.find((k) => q(k) || r.ft[k]);
  const source = q('utm_source') || r.ft.utm_source || r.isrc;
  const medium = (q('utm_medium') || r.ft.utm_medium || r.imed).toLowerCase();
  const first = parseUrl(r.url);
  const landing = first ? first.hostname.replace(/^www\./, '') + normPath(first.pathname) : r.ft.landing_path ? normPath(r.ft.landing_path) : '(no page view)';
  const refs = [hostOf(r.ref), hostOf(r.ft.referrer), hostOf(r.iref)];
  const from = refs[0];
  const v = (channel: string, known = true): Verdict => ({ channel, known, landing, from, noMedium: !!source && !medium });
  if (clickId || PAID_MEDIUMS.includes(medium)) return v('Paid ads');
  if (source) {
    if (/mail|newsletter/.test(medium)) return v('Email (tagged)');
    if (/social/.test(medium)) return v('Social (tagged)');
    if (/affiliate|partner|referral|creator|influencer|sponsor/.test(medium)) return v('Partners and creators (tagged)');
    return v('Other tagged links');
  }
  const ext = refs.find((h) => h && !OURS.has(h) && !AUTH_HOSTS.test(h));
  if (ext) return v(AI_HOSTS.test(ext) ? 'AI answers' : SEARCH_HOSTS.test(ext) ? 'Organic search' : SOCIAL_HOSTS.test(ext) ? 'Social (untagged)' : 'Referral');
  if (!r.url && !r.pv) return v(UNKNOWN.none, false);
  if (from && OURS.has(from)) return v(UNKNOWN.lost, false);
  if (from && AUTH_HOSTS.test(from)) return v(UNKNOWN.auth, false);
  return v(UNKNOWN.direct, false);
}

/** The likely fix for one unexplained pocket, from its kind, landing page and referrer. */
function likelyFix(channel: string, landing: string, from: string): string {
  const path = landing.replace(/^[^/]*/, '') || '/';
  if (channel === UNKNOWN.lost) return `links from ${from} to ${landing} arrive without parameters: check for a redirect on ${path} that drops the query string, and make sure the link passes the visitor's UTM and click ids on`;
  if (channel === UNKNOWN.auth) return `the first page was recorded after the ${from} sign-in round trip: save UTM and click ids before sending people to sign in (first-party cookie or local storage) and restore them after`;
  if (channel === UNKNOWN.none) return 'no page view before the event: the analytics snippet may load after this step, the event may be sent from the server, or the person browsed on another device; identify people before capturing it';
  if (path !== '/' && !/sign-?(in|up)|login|register/.test(path)) return `links pointing straight at ${path} carry no UTM: tag them (utm_source, utm_medium, utm_campaign) wherever they are shared, for example email, creator and partner links`;
  return 'typed, bookmarked or shared-in-app visits with no referrer: tag the links you control; the rest is normal dark traffic';
}

type Week = { total: number; known: number; channels: Map<string, number>; pockets: Map<string, number>; noMedium: number };
function summarise(rows: Row[]): Week {
  const w: Week = { total: rows.length, known: 0, channels: new Map(), pockets: new Map(), noMedium: 0 };
  for (const r of rows) {
    const v = classify(r);
    if (v.known) w.known++;
    if (v.noMedium) w.noMedium++;
    w.channels.set(v.channel, (w.channels.get(v.channel) ?? 0) + 1);
    if (!v.known) { const k = JSON.stringify([v.channel, v.landing, v.from]); w.pockets.set(k, (w.pockets.get(k) ?? 0) + 1); }
  }
  return w;
}
const pct = (k: number, n: number) => (n ? Math.round((1000 * k) / n) / 10 : 0);
const signed = (x: number) => (x > 0 ? '+' : '') + (Math.round(x * 10) / 10);

// ---------- run ----------
async function main() {
  const end = Date.parse(TODAY + 'T00:00:00Z');
  const start = end - 7 * DAY, prevStart = start - 7 * DAY;
  const weekKey = TODAY;
  const prev = await lastState();
  if (prev?.lastWeek === weekKey) { console.log(`week ending ${weekKey} already reported`); return; }

  const failed: string[] = [];
  const load = async (label: string, event: string, a: number, b: number) => {
    try { return summarise(await people(event, a, b)); } catch (e) { failed.push(`${label}: ${short((e as any)?.message ?? e, 120)}`); return null; }
  };
  const sNow = await load('signups this week', SIGNUP_EVENT, start, end);
  const sPrev = await load('signups last week', SIGNUP_EVENT, prevStart, start);
  const cNow = CONVERSION_EVENT ? await load('conversions this week', CONVERSION_EVENT, start, end) : null;
  const cPrev = CONVERSION_EVENT ? await load('conversions last week', CONVERSION_EVENT, prevStart, start) : null;
  console.log(`signups ${sNow?.total ?? 'failed'} / ${sPrev?.total ?? 'failed'}, conversions ${cNow?.total ?? '-'} / ${cPrev?.total ?? '-'}, failed ${failed.length}`);

  const range = `${utc(start).slice(0, 10)} to ${utc(end - DAY).slice(0, 10)}`;
  const lines: string[] = [`**Attribution coverage, ${range}**`];
  const shareLine = (name: string, now: Week | null, before: Week | null) => {
    if (!now) return `${name}: could not be read this week.`;
    const p = pct(now.known, now.total);
    const was = before && before.total ? `, last week ${pct(before.known, before.total)}% of ${before.total} (${signed(p - pct(before.known, before.total))} pts)` : '';
    return `${name}: ${now.total}, source explained for ${now.known} (${p}%)${was}.`;
  };
  lines.push(shareLine('Signups', sNow, sPrev));
  if (CONVERSION_EVENT) lines.push(shareLine('Paid conversions', cNow, cPrev));

  if (sNow) {
    const names = [...new Set([...sNow.channels.keys(), ...(sPrev?.channels.keys() ?? [])])]
      .sort((a, b) => Number(a.startsWith('Unknown')) - Number(b.startsWith('Unknown')) || (sNow.channels.get(b) ?? 0) - (sNow.channels.get(a) ?? 0));
    lines.push('', '**Signups by channel** (this week, last week)');
    for (const n of names) lines.push(`- ${n}: ${sNow.channels.get(n) ?? 0}${sPrev ? ` (${sPrev.channels.get(n) ?? 0})` : ''}`);
    if (cNow && cNow.total) lines.push('', `**Paid conversions by channel**: ${[...cNow.channels].sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(', ')}`);

    const pockets = [...sNow.pockets].sort((a, b) => b[1] - a[1]).slice(0, POCKETS_SHOWN);
    if (pockets.length) {
      lines.push('', '**Biggest unexplained pockets** (signups this week, last week)');
      pockets.forEach(([k, n], i) => {
        const [channel, landing, from] = JSON.parse(k) as string[];
        const before = sPrev?.pockets.get(k) ?? 0;
        lines.push(`${i + 1}. ${n} (${before}): landed on ${landing}${from ? ` from ${from}` : ''}, ${channel.replace('Unknown: ', '')}. Likely fix: ${likelyFix(channel, landing, from)}.`);
      });
    }
    if (sNow.noMedium) lines.push('', `${sNow.noMedium} tagged signups had utm_source but no utm_medium, so their channel is a guess: add utm_medium to those links.`);

    if (sPrev && sPrev.total) {
      const drop = pct(sPrev.known, sPrev.total) - pct(sNow.known, sNow.total);
      if (drop > DROP_ALERT_POINTS && sNow.total >= MIN_SAMPLE && sPrev.total >= MIN_SAMPLE) {
        const grew = [...sNow.channels].filter(([n]) => n.startsWith('Unknown')).map(([n, k]) => [n, k - (sPrev.channels.get(n) ?? 0)] as const).sort((a, b) => b[1] - a[1])[0];
        lines.push('', `**Coverage fell ${Math.round(drop * 10) / 10} points.**${grew && grew[1] > 0 ? ` The biggest growth is "${grew[0].replace('Unknown: ', '')}" (+${grew[1]}).` : ''} Check the pockets above first.${MENTION ? ' ' + MENTION : ''}`);
      }
    }
    if (sNow.total < MIN_SAMPLE) lines.push('', `Under ${MIN_SAMPLE} signups this week: read the shares as a signal, not a trend.`);
  }
  if (failed.length) lines.push('', `Could not read: ${failed.join('; ')}. No numbers are shown for those.`);

  await post(lines.join('\n'));
  if (!sNow) return; // nothing usable this week: no state saved, so a manual re-run reports again
  await saveState({
    lastWeek: weekKey, savedAt: NOW.toISOString(),
    signups: { total: sNow.total, known: sNow.known },
    conversions: cNow ? { total: cNow.total, known: cNow.known } : null,
  });
}
await main();
