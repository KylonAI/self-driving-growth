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

// Ad booking alert: when someone books a meeting and their first touch or a later touch was paid traffic (a click id
// or a paid utm_medium), post one alert with the campaign and ad, the landing page, the time from ad click to booking
// and the booking time, so the team can prepare and credit the ad. Bookings that did not come from an ad post nothing.
// Schedule: every 15 minutes. Guide: ../../references/ad-booking-alert.md.
// Read only: the booking source, product analytics (PostHog HogQL) and last run's state. Writes the alert only.

// Where bookings come from: 'analytics' (a booking event in product analytics) or 'calcom' (the Cal.com API).
const BOOKING_SOURCE: string = '__BOOKING_SOURCE__'; // e.g. 'analytics'
const BOOKING_EVENTS: string[] = __BOOKING_EVENTS__; // analytics source: e.g. ['meeting_booked', 'demo_booking_completed']
const CALCOM_KEY_ENV = '__CALCOM_KEY_ENV__'; // calcom source: e.g. 'CALCOM_API_KEY', the variable NAME, never the key itself
// Product analytics (PostHog). The key is a personal API key with query read access, attached through a Connection.
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY'
const TEAM_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: the team's own bookings are skipped
// Prefixes of touch properties your site writes onto events (ft_utm_source, lt_gclid); read from the booking event itself.
const TOUCH_PREFIXES: string[] = __TOUCH_PREFIXES__; // e.g. ['ft_', 'lt_'] or []
// Names after a prefix that hold the time of that touch (ISO text or epoch seconds or ms), first non-empty wins, e.g.
// ft_first_seen_at, lt_touch_at. A touch with no time counts only when the person was first seen within the lookback.
const TOUCH_TIME_FIELDS = ['first_seen_at', 'touch_at', 'timestamp'];
const REPORT_TIMEZONE = '__REPORT_TIMEZONE__'; // e.g. 'America/New_York' or 'UTC'
const MENTION = '__MENTION__'; // e.g. '@Dana' to tag the person who takes the call; '' tags nobody
// Personal data: off by default. When true, the alert shows the booker's first name and company, nothing else.
const SHOW_FIRST_NAME_AND_COMPANY = false;
const NAME_PROPERTY = 'name'; // analytics person property holding the name (only read when the switch above is on)
const COMPANY_PROPERTY = 'company'; // analytics person property, or the Cal.com booking field, holding the company

const PAID_MEDIUMS = ['cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'paid_social', 'paidsocial', 'cpm', 'cpv', 'display'];
// Click ids that mark an ad click. Facebook adds fbclid to organic (unpaid) links too; drop it if that is noisy for you.
const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id', 'twclid', 'dclid'];
const TOUCH_LOOKBACK_DAYS = 90; // ad touches older than this before the booking (page views, first touch, event touches) do not count
const FIRST_RUN_LOOKBACK_HOURS = 24; // on the first run, bookings from this far back are checked
const OVERLAP_MS = 2 * 3600_000; // each run re-reads this much before the last run, for late events; seen ids dedupe
const MAX_BOOKINGS_PER_RUN = 30; // oldest first; when more wait, the next run starts after the last one handled
const MAX_ALERTS_SHOWN = 5;
const SAME_PERSON_MS = 6 * 3600_000; // a second booking event from the same person within this time is the same booking
const FAIL_ALERT_STREAK = 4; // runs in a row that failed before one notice is posted

// ---------- reads ----------
async function hogql(sql: string): Promise<any[][]> {
  const key = (process.env[POSTHOG_KEY_ENV] || '').trim();
  if (!key) throw new Error('analytics key not available in this run');
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${POSTHOG_HOST}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql }, refresh: 'force_blocking' }), signal: AbortSignal.timeout(90_000),
    });
    if (r.status === 401 || r.status === 403) throw new Error(`analytics key refused (${r.status})`);
    if (r.ok) return ((await r.json()) as any).results ?? [];
    const why = short((await r.text().catch(() => '')).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '(email)'), 200); // never echo an email
    if (r.status === 400) throw new Error(`analytics query rejected: ${why}`); // a bad query does not get better on retry
    console.error(`analytics ${r.status}, retrying`);
    await sleep(10_000);
  }
  throw new Error('analytics query failed 3 times');
}
const safe = (s: string) => String(s).replace(/[^A-Za-z0-9._$\-]/g, '');
const sqlStr = (s: string) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const isUuid = (s: string) => /^[0-9a-f-]{32,36}$/i.test(s);
const teamEmail = (e: string) => TEAM_EMAIL_DOMAINS.some((d) => e.toLowerCase().endsWith('@' + d.toLowerCase()));
const firstName = (n: string) => short(n.split(/\s+/)[0] ?? '', 30);

type Touch = { at: number | null; host: string; path: string; source: string; medium: string; campaign: string; content: string; term: string; clickId: string };
type Booking = { id: string; pid: string; bookedAt: number; meetingAt: number | null; where: string; name: string; company: string; eventTouches: Touch[] };
// A read: the bookings, how many rows came back, and whether the read hit its cap (then lastAt is the newest row read).
type Read = { list: Booking[]; read: number; capped: boolean; lastAt: number | null };

/** A touch time given as ISO text or epoch seconds or ms, or null. */
const touchTime = (v: string): number | null => {
  if (!v) return null;
  const n = Number(v);
  const ms = Number.isFinite(n) ? (n > 1e12 ? n : n > 1e9 ? n * 1000 : NaN) : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};
/** A path with the query string and fragment removed and segments that look like an email or a long number masked. */
const maskPath = (p: string) => p.split(/[?#]/)[0].split('/').map((seg) => {
  let d = seg; try { d = decodeURIComponent(seg); } catch { /* keep as is */ }
  return d.includes('@') || /\d{5,}/.test(d) || d.length >= 32 ? ':id' : seg;
}).join('/');

const TOUCH_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'landing_path', ...CLICK_IDS, ...TOUCH_TIME_FIELDS];
/** Booking events in product analytics since `sinceMs` (inclusive), oldest first; the booking id is the event's own id. */
async function bookingsFromAnalytics(sinceMs: number): Promise<Read> {
  const team = TEAM_EMAIL_DOMAINS.map((d) => `not (ifNull(person.properties.email, '') ilike '%@${safe(d)}')`).join(' and ') || '1';
  const who = SHOW_FIRST_NAME_AND_COMPANY ? `toString(person.properties.${safe(NAME_PROPERTY)}), toString(person.properties.${safe(COMPANY_PROPERTY)})` : `'', ''`;
  const tp = TOUCH_PREFIXES.flatMap((p) => TOUCH_FIELDS.map((f) => `toString(properties.${safe(p + f)})`));
  const rows = await hogql(`select toString(uuid), toString(person_id), toUnixTimestamp64Milli(timestamp), toString(properties.$pathname), ${who}${tp.length ? ', ' + tp.join(', ') : ''}
    from events where event in (${BOOKING_EVENTS.map(sqlStr).join(', ')}) and timestamp >= toDateTime('${utc(sinceMs)}', 'UTC') and ${team}
    order by timestamp limit ${MAX_BOOKINGS_PER_RUN * 2}`);
  const list = rows.map((r): Booking => {
    const eventTouches = TOUCH_PREFIXES.map((_, k) => {
      const v = (f: string) => str(r[6 + k * TOUCH_FIELDS.length + TOUCH_FIELDS.indexOf(f)]);
      const lp = v('landing_path');
      const at = TOUCH_TIME_FIELDS.map((f) => touchTime(v(f))).find((x) => x !== null) ?? null;
      return { at, host: '', path: lp, source: v('utm_source'), medium: v('utm_medium').toLowerCase(), campaign: v('utm_campaign'), content: v('utm_content'), term: v('utm_term'), clickId: CLICK_IDS.find((c) => v(c)) ?? '' };
    });
    return { id: str(r[0]), pid: str(r[1]), bookedAt: Number(r[2]), meetingAt: null, where: maskPath(str(r[3])), name: firstName(str(r[4])), company: short(str(r[5]), 60), eventTouches };
  });
  const capped = rows.length >= MAX_BOOKINGS_PER_RUN * 2;
  return { list, read: rows.length, capped, lastAt: capped ? Number(rows[rows.length - 1][2]) : null };
}

/** Bookings created since `sinceMs` from the Cal.com API (v2), oldest first, matched to analytics people by attendee
 *  email. Emails are only used inside the analytics query; they are never logged or posted. The booking title is never
 *  read into the alert (Cal.com titles carry attendee names): only the event type slug. */
async function bookingsFromCalcom(sinceMs: number): Promise<Read> {
  const key = (process.env[CALCOM_KEY_ENV] || '').trim();
  if (!key) throw new Error('booking tool key not available in this run');
  const url = `https://api.cal.com/v2/bookings?sortCreated=asc&take=${MAX_BOOKINGS_PER_RUN}&afterCreatedAt=${encodeURIComponent(new Date(sinceMs).toISOString())}`;
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + key, 'cal-api-version': '2024-08-13' }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`booking tool answered ${r.status}`);
  const all: any[] = ((await r.json()) as any)?.data ?? [];
  const capped = all.length >= MAX_BOOKINGS_PER_RUN;
  const lastAt = capped ? Math.max(...all.map((b) => Date.parse(b.createdAt)).filter(Number.isFinite)) : null;
  const fresh = all.filter((b) => Date.parse(b.createdAt) >= sinceMs && !/cancel|reject/i.test(str(b.status)));
  const items = fresh.map((b) => {
    const a = (b.attendees ?? []).find((x: any) => str(x.email) && !teamEmail(str(x.email))) ?? null;
    return { b, email: str(a?.email).toLowerCase(), name: str(a?.name) };
  }).filter((x) => /^[^\s@'\\]+@[^\s@'\\]+\.[a-z]{2,}$/i.test(x.email));
  if (!items.length) return { list: [], read: all.length, capped, lastAt };
  const rows = await hogql(`select toString(id), lower(toString(properties.email)) from persons where lower(toString(properties.email)) in (${[...new Set(items.map((x) => x.email))].map(sqlStr).join(', ')}) limit 200`);
  const pidOf = new Map(rows.map((x) => [str(x[1]), str(x[0])] as const));
  const list = items.filter((x) => pidOf.has(x.email)).map((x): Booking => ({
    id: str(x.b.uid || x.b.id), pid: pidOf.get(x.email)!, bookedAt: Date.parse(x.b.createdAt), meetingAt: Date.parse(x.b.start) || null,
    where: /^[\w-]{1,60}$/.test(str(x.b.eventType?.slug)) ? `event type ${str(x.b.eventType.slug)}` : '', name: SHOW_FIRST_NAME_AND_COMPANY ? firstName(x.name) : '',
    company: SHOW_FIRST_NAME_AND_COMPANY ? short(str(x.b.bookingFieldsResponses?.[COMPANY_PROPERTY]), 60) : '', eventTouches: [],
  }));
  return { list, read: all.length, capped, lastAt };
}

type Touches = { views: Map<string, Touch[]>; initial: Map<string, Touch>; firstSeen: Map<string, number> };
/** Paid page views per person in the lookback, each person's initial (first-touch) campaign properties when paid, and
 *  when each person was first seen (the time of the initial touch). */
async function paidTouches(pids: string[]): Promise<Touches> {
  const ids = pids.filter(isUuid).map(sqlStr).join(', ');
  const out: Touches = { views: new Map(), initial: new Map(), firstSeen: new Map() };
  if (!ids) return out;
  const paid = `lower(ifNull(toString(properties.utm_medium), '')) in (${PAID_MEDIUMS.map(sqlStr).join(', ')}) or ${CLICK_IDS.map((c) => `ifNull(toString(properties.${c}), '') != ''`).join(' or ')}`;
  const rows = await hogql(`select toString(person_id), toUnixTimestamp64Milli(timestamp), toString(properties.$host), toString(properties.$pathname), toString(properties.utm_source),
      toString(properties.utm_medium), toString(properties.utm_campaign), toString(properties.utm_content), toString(properties.utm_term), ${CLICK_IDS.map((c) => `ifNull(toString(properties.${c}), '') != ''`).join(', ')}
    from events where event = '$pageview' and person_id in (${ids}) and timestamp > now() - interval ${TOUCH_LOOKBACK_DAYS + 1} day and (${paid})
    order by timestamp limit 3000`);
  for (const r of rows) {
    const t: Touch = { at: Number(r[1]), host: str(r[2]), path: str(r[3]), source: str(r[4]), medium: str(r[5]).toLowerCase(), campaign: str(r[6]), content: str(r[7]), term: str(r[8]), clickId: CLICK_IDS.find((_, i) => !!r[9 + i]) ?? '' };
    out.views.set(str(r[0]), [...(out.views.get(str(r[0])) ?? []), t]);
  }
  const init = await hogql(`select toString(id), toUnixTimestamp(created_at) * 1000, toString(properties.$initial_current_url), toString(properties.$initial_utm_source), toString(properties.$initial_utm_medium),
      toString(properties.$initial_utm_campaign), toString(properties.$initial_utm_content), toString(properties.$initial_utm_term)
    from persons where id in (${ids}) limit 500`);
  for (const r of init) {
    let host = '', path = '', clickId = '';
    try { const u = new URL(str(r[2])); host = u.hostname; path = maskPath(u.pathname); clickId = CLICK_IDS.find((c) => u.searchParams.get(c)) ?? ''; } catch { /* no initial URL */ }
    const t: Touch = { at: Number(r[1]) || null, host, path, source: str(r[3]), medium: str(r[4]).toLowerCase(), campaign: str(r[5]), content: str(r[6]), term: str(r[7]), clickId };
    if (t.at !== null) out.firstSeen.set(str(r[0]), t.at);
    if (isPaid(t)) out.initial.set(str(r[0]), t);
  }
  return out;
}
const isPaid = (t: Touch) => !!t.clickId || PAID_MEDIUMS.includes(t.medium);

// ---------- decide and write ----------
const DAY = 86_400_000;
/** Values from analytics are untrusted: links, email addresses and mentions are removed before posting. */
const clean = (s: string, n = 80) => short(cleanModelText(s), n);
const fmtTime = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: REPORT_TIMEZONE, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
const span = (ms: number) => { const h = ms / 3600_000; return h < 1 ? `${Math.max(1, Math.round(ms / 60_000))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`; };

type Verdict = { earliest: Touch; latest: Touch; firstWasPaid: boolean };
/** Paid touches in the TOUCH_LOOKBACK_DAYS before the booking. The person's initial properties and the first
 *  TOUCH_PREFIXES entry are the first touch; page views and the other prefixes are later touches. A touch with its own
 *  time counts when that time is in the lookback; one without (an event touch with no time field) counts only when the
 *  person was first seen in the lookback, since no touch comes before that. Null when no touch counts. */
function judge(b: Booking, touches: Touches): Verdict | null {
  const lo = b.bookedAt - TOUCH_LOOKBACK_DAYS * DAY, hi = b.bookedAt + 60_000;
  const seen = touches.firstSeen.get(b.pid) ?? null;
  const inWindow = (t: Touch) => (t.at !== null ? t.at >= lo && t.at <= hi : seen !== null && seen >= lo);
  const views = (touches.views.get(b.pid) ?? []).filter((t) => t.at !== null && inWindow(t));
  const init = touches.initial.get(b.pid) ?? null;
  const initial = init && inWindow(init) ? init : null;
  const evFirst = b.eventTouches[0] && isPaid(b.eventTouches[0]) && inWindow(b.eventTouches[0]) ? b.eventTouches[0] : null;
  const evLater = b.eventTouches.slice(1).filter((t) => isPaid(t) && inWindow(t));
  const firstWasPaid = !!(initial || evFirst);
  const ordered = [initial, evFirst, ...views, ...evLater].filter((t): t is Touch => !!t);
  if (!ordered.length) return null;
  const timed = ordered.filter((t) => t.at !== null).sort((x, y) => x.at! - y.at!);
  return { earliest: timed[0] ?? ordered[0], latest: views[views.length - 1] ?? evLater[evLater.length - 1] ?? timed[timed.length - 1] ?? ordered[ordered.length - 1], firstWasPaid };
}

function alertBlock(b: Booking, v: Verdict): string {
  const ad = [v.latest, v.earliest].find((t) => t.campaign || t.source) ?? v.latest;
  const who = SHOW_FIRST_NAME_AND_COMPANY && (b.name || b.company) ? `, ${[clean(b.name, 30), clean(b.company, 60)].filter(Boolean).join(' at ')}` : '';
  const parts = [
    [clean(ad.source, 40), clean(ad.medium, 30)].filter(Boolean).join(' / ') || 'ad click',
    ad.campaign && `campaign "${clean(ad.campaign)}"`, ad.content && `ad "${clean(ad.content)}"`, ad.term && `term "${clean(ad.term)}"`,
    ad.clickId && `click id ${ad.clickId}`,
  ].filter(Boolean);
  const lp = [v.earliest, v.latest].find((t) => t.path && t.host) ?? [v.earliest, v.latest].find((t) => t.path);
  const landing = lp ? (lp.host ? lp.host.replace(/^www\./, '') : '') + lp.path.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '(email)') : '';
  const timing = v.earliest.at !== null
    ? `${span(Math.max(0, b.bookedAt - v.earliest.at))} after the first ad click${v.latest.at !== null && v.latest.at !== v.earliest.at ? `, ${span(Math.max(0, b.bookedAt - v.latest.at))} after the latest` : ''}`
    : 'time of the ad click not recorded';
  return [
    `**Meeting booked after an ad click**${who}: booked ${fmtTime(b.bookedAt)}${b.meetingAt ? `, meeting ${fmtTime(b.meetingAt)}` : ''} (${REPORT_TIMEZONE})`,
    `- Ad: ${parts.join(', ')}`,
    `- Landing page: ${landing ? short(landing, 100) : 'not recorded'}`,
    `- Ad click to booking: ${timing}`,
    `- Touch: ${v.firstWasPaid ? 'the first visit came from an ad' : 'the first visit was not from an ad; a later visit was'}`,
    ...(b.where ? [`- Booked via: ${clean(b.where)}`] : []),
  ].join('\n');
}

async function main() {
  const prev: any = (await lastState()) ?? {};
  const seen: string[] = Array.isArray(prev.seen) ? prev.seen : [];
  const recent: Record<string, number> = prev.recentPeople && typeof prev.recentPeople === 'object' ? { ...prev.recentPeople } : {};
  // After a capped run the cursor is the last booking handled and the next read starts exactly there; otherwise it
  // re-reads OVERLAP_MS before the last run for late events. Seen ids keep the overlap from alerting twice.
  const sinceMs = typeof prev.cursor === 'number' ? (prev.cursorExact ? prev.cursor : prev.cursor - OVERLAP_MS) : NOW.getTime() - FIRST_RUN_LOOKBACK_HOURS * 3600_000;

  let stage = BOOKING_SOURCE === 'calcom' ? 'booking tool (Cal.com)' : 'booking events in product analytics';
  let read = 0, fresh: Booking[] = [], touches: Touches = { views: new Map(), initial: new Map(), firstSeen: new Map() };
  let cursor = NOW.getTime(), cursorExact = false;
  try {
    const got = BOOKING_SOURCE === 'calcom' ? await bookingsFromCalcom(sinceMs) : await bookingsFromAnalytics(sinceMs);
    read = got.read;
    const unseen = got.list.filter((b) => b.id && b.pid && !seen.includes(b.id)).sort((a, b) => a.bookedAt - b.bookedAt);
    fresh = unseen.slice(0, MAX_BOOKINGS_PER_RUN);
    // Capped: the cursor moves only to the last booking actually handled (or the last row read), never to now.
    if (unseen.length > fresh.length) { cursor = fresh[fresh.length - 1].bookedAt; cursorExact = true; }
    else if (got.capped && got.lastAt !== null && Number.isFinite(got.lastAt)) { cursor = Math.max(got.lastAt, sinceMs); cursorExact = true; }
    stage = 'ad touches in product analytics';
    if (fresh.length) touches = await paidTouches([...new Set(fresh.map((b) => b.pid))]);
  } catch (e) {
    // Nothing is advanced on failure, so the next good run re-reads the missed window. One notice after a streak.
    const streak = (Number(prev.failStreak) || 0) + 1;
    const msg = short((e as any)?.message ?? e, 160);
    console.error(`failed reading ${stage}: ${msg} (streak ${streak})`);
    if (streak === FAIL_ALERT_STREAK) await post(`Ad booking alert could not read ${stage} for ${streak} runs in a row: ${msg}. The cursor has not moved, so once a read works again it starts where the last good run stopped.${MENTION ? ' ' + MENTION : ''}`);
    await saveState({ ...prev, failStreak: streak, lastError: `${stage}: ${msg}` });
    return;
  }

  const alerts: string[] = [];
  let duplicates = 0, notFromAds = 0;
  for (const b of fresh) {
    if (recent[b.pid] && Math.abs(b.bookedAt - recent[b.pid]) < SAME_PERSON_MS) { duplicates++; continue; }
    recent[b.pid] = b.bookedAt;
    const v = judge(b, touches);
    if (!v) { notFromAds++; continue; }
    alerts.push(alertBlock(b, v));
  }
  console.log(`bookings read ${read}, new ${fresh.length}, from ads ${alerts.length}, not from ads ${notFromAds}, same-person repeats ${duplicates}` +
    (cursorExact ? `; more bookings than one run handles, the next run starts at ${new Date(cursor).toISOString()}` : ''));

  if (alerts.length) {
    const shown = alerts.slice(0, MAX_ALERTS_SHOWN);
    const more = alerts.length - shown.length;
    await post([
      ...(alerts.length > 1 ? [`**${alerts.length} meetings booked after an ad click**`, ''] : []),
      shown.join('\n\n'),
      ...(more > 0 ? ['', `And ${more} more booked after an ad click in this check, not shown.`] : []),
      ...(cursorExact ? ['', `More bookings came in than one check reads (${MAX_BOOKINGS_PER_RUN}); the rest are checked in the next run.`] : []),
      ...(MENTION ? ['', MENTION] : []),
    ].join('\n'));
  }
  const keepAfter = NOW.getTime() - 7 * DAY;
  await saveState({
    cursor, cursorExact, seen: [...seen, ...fresh.map((b) => b.id)].slice(-500), failStreak: 0, savedAt: NOW.toISOString(),
    recentPeople: Object.fromEntries(Object.entries(recent).filter(([, t]) => t > keepAfter).slice(-500)),
  });
}
await main();
