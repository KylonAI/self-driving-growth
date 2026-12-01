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

// ===== meta-conversions: send product conversions to Meta through the Conversions API =====
// Every hour: reads new conversion events from product analytics (PostHog HogQL), builds Conversions API events and
// sends them in batches to your Meta dataset (pixel), keeping a ledger in state so each conversion is sent once.
// Schedule: cron "7 * * * *" (hourly). Guide: ../../references/meta-conversions.md.
// What leaves your systems, per event and only when analytics has it: SHA-256 of the normalised email, phone and
// analytics user id; the fbc (Meta click id) and fbp (browser id) cookies; and for browser events the visitor's IP
// address, user agent and the page URL without its query string. Meta's Conversions API takes those last values
// unhashed by design. People without ad consent (CONSENT_PROPERTY) are skipped.
// The only external write is the upload to Meta. With DRY_RUN it prints what would be sent and sends nothing.
// Never logs an email, phone, IP, user agent or click id: only counts and the first characters of hashes.

type Conversion = {
  key: string; // short stable name for this mapping, used in the ledger and in messages
  event: string; // the analytics event name
  metaEvent: string; // a Meta standard event (CompleteRegistration, Purchase, Schedule, Lead, StartTrial, Subscribe) or a custom name
  // Event id: 'person' = one per person (a signup), 'event' = the analytics event's own id (repeatable, a purchase), or
  // 'property:<name>' = the id your browser pixel sent for the same event, so Meta keeps one of the two.
  idFrom: string;
  valueProperty?: string; // event property holding the value
  valueDivisor?: number; // 100 when the value is stored in cents
  fixedValue?: number; // a fixed value instead, e.g. 0 for a signup
  currencyProperty?: string; // event property holding the currency code
  currency?: string; // default currency when the event carries none
};
// An activation: the person did the signup event and then every step event within N days. Sent once per person, at
// the time the last step happened.
type Activation = { key: string; metaEvent: string; signupEvent: string; steps: string[]; withinDays: number };

const CONVERSIONS: Conversion[] = __CONVERSIONS__;
// e.g. [{ key: 'signup', event: 'account_created', metaEvent: 'CompleteRegistration', idFrom: 'person', fixedValue: 0, currency: 'USD' },
//       { key: 'purchase', event: 'payment_succeeded', metaEvent: 'Purchase', idFrom: 'event', valueProperty: 'amount_cents', valueDivisor: 100, currencyProperty: 'currency', currency: 'USD' },
//       { key: 'demo', event: 'demo_booked', metaEvent: 'Schedule', idFrom: 'property:meta_event_id' }]
const ACTIVATION: Activation | null = __ACTIVATION__;
// e.g. { key: 'activated', metaEvent: 'QualifiedSignup', signupEvent: 'account_created', steps: ['onboarding_completed', 'first_project_created'], withinDays: 7 }, or null
const INTERNAL_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: your own and test accounts, never sent
const DATASET_ID = '__META_DATASET_ID__'; // the Meta dataset (pixel) id from Events Manager, e.g. '123456789012345'
const META_TOKEN_ENV = '__META_TOKEN_ENV__'; // env var with the Conversions API access token, attached through a Connection, e.g. 'META_CAPI_ACCESS_TOKEN'
const TEST_EVENT_CODE = '__TEST_EVENT_CODE__'; // Events Manager > Test events code, e.g. 'TEST12345'; '' sends live events
const GRAPH_VERSION = 'v24.0';
const SITE_URL = '__SITE_URL__'; // used as event_source_url when a browser event has no page URL, e.g. 'https://northwind.example/'
// Product analytics (PostHog). The key is a personal API key with query read access, attached through a Connection.
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY'
// Consent: person property that is true ('true', '1', 'yes' or 'granted') when the person agreed to ad tracking, e.g.
// 'ad_consent'. People without a true value are skipped and counted ("no ad consent"). '' is an explicit opt-out of the
// check: use it only when your privacy policy and the law where your users live let you send without one.
const CONSENT_PROPERTY = '__CONSENT_PROPERTY__';
// Limited Data Use for US state privacy laws: null = off. { country: 0, state: 0 } lets Meta geolocate each event (it
// needs the IP, so server events without one are not covered); { country: 1, state: 1000 } marks every event California.
const LIMITED_DATA_USE: { country: number; state: number } | null = null;
const EMAIL_PROP = 'email'; // person property with the email
const PHONE_PROP = ''; // person property with the phone, '' when you do not collect one
// Digits of the country calling code put in front of phone numbers stored without '+' or '00' (national numbers), so
// Meta gets E.164 digits, e.g. '1' (US, Canada) or '44' (UK); '' leaves national numbers out.
const DEFAULT_COUNTRY_CODE = '__DEFAULT_COUNTRY_CODE__';
const FBC_PROPS: string[] = __FBC_PROPS__; // event properties that may hold the _fbc cookie, first non-empty wins, e.g. ['fbc']
const FBP_PROPS: string[] = __FBP_PROPS__; // event properties that may hold the _fbp cookie, e.g. ['fbp']
// Event properties with a raw Meta click id, used when there is no _fbc. Facebook adds fbclid to organic (unpaid) links
// too; Meta still accepts it as a click id.
const CLICK_ID_PROPS = ['fbclid', '$session_entry_fbclid'];
const PERSON_CLICK_ID_PROP = '$initial_fbclid'; // last fallback: the person's first-touch click id, first seen when the person was
const BROWSER_LIB = 'web'; // $lib value of browser events: only these carry the visitor's IP and user agent

// Read window. Each run reads the last 24 hours and back to 1 hour before where the last run stopped; the ledger holds
// every event id already sent, so the overlap is never sent twice. An event that reaches analytics more than 24 hours
// after it happened (a late import, an offline client) is outside the window and is NOT sent: raise LOOKBACK_H (at
// most 160) if yours arrive later. Cost: each hourly query scans that many hours of the event.
const LOOKBACK_H = 24;
const OVERLAP_H = 1;
const MAX_AGE_S = 7 * 86_400 - 3600; // Meta rejects a whole request if one event is older than 7 days
const FBC_MAX_AGE_S = 7 * 86_400; // an fbc whose click was first seen more than 7 days before the event is left out
const MAX_ROWS = 2000; // per analytics query
const MAX_SEND = 1000; // events per run; the rest wait for the next run
const BATCH = 200; // events per Conversions API request
const MAX_ATTEMPTS = 3; // a send that keeps failing for a temporary reason is reported after this many tries
const SINGLE_CAP = 50; // a rejected batch is retried one event at a time, at most this many per run

// The ledger holds sent, failed and waiting events only; skipped events are counts per day.
type Entry = { s: 'sent' | 'failed' | 'retry'; t: number; m: string; n?: number; r?: string };
type Day = { sent: Record<string, number>; skipped: Record<string, number>; failed: Record<string, number> };
type Row = Record<string, string>;
type Built = { lk: string; key: string; ev?: any; skip?: string; t: number; m: string };
type SendResult = { kind: 'ok' | 'stop' | 'transient' | 'rejected'; why: string };

const nowS = Math.floor(NOW.getTime() / 1000);
const MODE = TEST_EVENT_CODE ? 'test:' : ''; // test sends keep their own ledger, so going live sends them again
const prev = (await lastState()) ?? {};
const ledger: Record<string, Entry> = { ...(prev.ledger ?? {}) };
const marks: Record<string, number> = { ...(prev.marks ?? {}) };
const prevMarks: Record<string, number> = { ...marks }; // where each read stopped last run: older skips were counted then
const capped: Record<string, boolean> = { ...(prev.capped ?? {}) };
const days: Record<string, Day> = { ...(prev.days ?? {}) };
const today: Day = days[TODAY] ?? { sent: {}, skipped: {}, failed: {} };
days[TODAY] = today;
const bump = (o: Record<string, number>, k: string, by = 1) => { o[k] = (o[k] ?? 0) + by; };
const errors: string[] = []; // run-level problems, each named by its source
const newFailures: { m: string; why: string }[] = [];

// ---------- helpers ----------
async function sha(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const FBC_RE = /^fb\.\d\.\d{10,13}\.\S+$/; // the _fbc cookie as the Meta Pixel writes it
const GRANTED = ['true', '1', 'yes', 'granted'];
const safeProp = (p: string) => p.replace(/[^\w$.-]/g, '');
const prop = (p: string) => `ifNull(toString(properties['${safeProp(p)}']), '')`;
const pprop = (p: string) => (p ? `ifNull(toString(person.properties['${safeProp(p)}']), '')` : "''");
const firstOf = (exprs: string[]) => (exprs.length ? `coalesce(${exprs.map((e) => `nullIf(${e}, '')`).join(', ')}, '')` : "''");
const sqlTime = (s: number) => `toDateTime('${new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ')}', 'UTC')`;
const sqlStr = (s: string) => `'${s.replace(/\\/g, '').replace(/'/g, "''")}'`;
const pageUrl = (u: string) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return ''; } }; // query strings can carry personal data
const errName = (e: unknown) => short(String((e as any)?.message ?? e), 160);

/** Phone as E.164 digits (country code, no '+'), or '' when it cannot be made one. '+' or '00' marks an international
 *  number; anything else is national: its trunk 0 is dropped and DEFAULT_COUNTRY_CODE put in front. */
function normPhone(raw: string): string {
  const s = String(raw ?? '').trim();
  let d = s.replace(/\D/g, '');
  if (!d) return '';
  if (s.startsWith('+')) { /* already international */ } else if (d.startsWith('00')) d = d.slice(2);
  else {
    const cc = DEFAULT_COUNTRY_CODE.replace(/\D/g, '');
    if (!cc) return '';
    d = d.replace(/^0+/, '');
    const hasCc = cc === '1' ? d.length === 11 && d.startsWith('1') : d.startsWith(cc) && d.length + cc.length > 15;
    if (!hasCc) d = cc + d;
  }
  if (d.startsWith('1') && d.length !== 11) return ''; // country code 1 (US, Canada) is always 11 digits
  return d.length >= 8 && d.length <= 15 && !d.startsWith('0') ? d : '';
}

/** fbc for one event: the _fbc cookie, or fb.1.<ms the click id was first seen>.<click id>. Left out when that time is
 *  unknown, more than 7 days before the event, or after it. Candidates are tried in order. */
function fbcFor(cookie: string, clicks: { id: string; seenS: number | null }[], eventS: number): string {
  const fresh = (s: number | null) => s !== null && Number.isFinite(s) && s >= eventS - FBC_MAX_AGE_S && s <= eventS + 60;
  if (FBC_RE.test(cookie)) {
    const raw = Number(cookie.split('.')[2]);
    if (fresh(raw >= 1e12 ? Math.floor(raw / 1000) : raw)) return cookie;
  }
  for (const c of clicks) if (c.id && fresh(c.seenS)) return `fb.1.${c.seenS! * 1000}.${c.id}`;
  return '';
}

/** One HogQL query. Returns rows as objects keyed by the column aliases; throws a named error. `quiet` keeps
 *  PostHog's error text out of the error (for queries that carry click ids). */
async function hogql(sql: string, names: string[], quiet = false): Promise<Row[]> {
  const key = (process.env[POSTHOG_KEY_ENV] || '').trim();
  if (!key) throw new Error('analytics key not available in this run');
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`${POSTHOG_HOST}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql } }), signal: AbortSignal.timeout(120_000),
      });
      if (r.status === 401 || r.status === 403) throw new Error(`analytics auth ${r.status}`);
      if (r.ok) {
        const j: any = await r.json();
        if (j?.error || !Array.isArray(j?.results)) throw new Error('analytics query error' + (quiet ? '' : ': ' + short(j?.error ?? 'no results', 120)));
        return j.results.map((a: unknown[]) => Object.fromEntries(names.map((n, k) => [n, String(a[k] ?? '').trim()])));
      }
      if (r.status < 500 && r.status !== 429) throw new Error(`analytics ${r.status}` + (quiet ? '' : ': ' + short(await r.text(), 120)));
    } catch (e) { if (/auth|query error|analytics 4/.test(String(e)) || i === 1) throw e; }
    await sleep(10_000);
  }
  throw new Error('analytics query failed twice');
}

// Columns read for every conversion; the match keys come from the event (or, for an activation, from the signup).
const KEY_COLS: [string, string][] = [
  ['email', pprop(EMAIL_PROP)], ['phone', pprop(PHONE_PROP)], ['consent', pprop(CONSENT_PROPERTY)], ['lib', prop('$lib')],
  ['ip', prop('$ip')], ['ua', prop('$raw_user_agent')], ['url', prop('$current_url')], ['fbc', firstOf(FBC_PROPS.map(prop))],
  ['fbp', firstOf(FBP_PROPS.map(prop))], ['click', firstOf(CLICK_ID_PROPS.map(prop))], ['pclick', pprop(PERSON_CLICK_ID_PROP)],
  ['pseen', 'toString(toUnixTimestamp(person.created_at))'], ['ets', 'toString(toUnixTimestamp(timestamp))'],
];

/** Earliest event time this mapping must read: the last LOOKBACK_H hours and 1 hour before where the last run stopped,
 *  or exactly where a capped read stopped; and any pending retry. */
function windowStart(key: string, metaEvent: string): number {
  const mark = marks[MODE + key];
  let lo = capped[MODE + key] && mark ? mark : Math.min(nowS - LOOKBACK_H * 3600, (mark ?? nowS) - OVERLAP_H * 3600);
  for (const e of Object.values(ledger)) if (e.s === 'retry' && e.m === metaEvent) lo = Math.min(lo, e.t - 60);
  return Math.max(lo, nowS - MAX_AGE_S);
}
/** A full page means more rows wait: the next run starts exactly at the last one read. */
function setMark(key: string, rows: Row[]) {
  const full = rows.length >= MAX_ROWS;
  marks[MODE + key] = full ? Number(rows[rows.length - 1].ts) : nowS;
  capped[MODE + key] = full;
  if (full) errors.push(`${key}: read capped at ${MAX_ROWS} rows, the rest follows next run`);
}

async function readConversion(c: Conversion): Promise<Row[]> {
  const lo = windowStart(c.key, c.metaEvent);
  const idProp = c.idFrom.startsWith('property:') ? prop(c.idFrom.slice(9)) : "''";
  const cols: [string, string][] = [['uuid', 'toString(uuid)'], ['pid', 'toString(person_id)'], ['did', 'toString(distinct_id)'],
    ['ts', 'toString(toUnixTimestamp(timestamp))'], ...KEY_COLS, ['value', c.valueProperty ? prop(c.valueProperty) : "''"],
    ['currency', c.currencyProperty ? prop(c.currencyProperty) : "''"], ['idprop', idProp]];
  const rows = await hogql(`SELECT ${cols.map(([n, e]) => `${e} AS ${n}`).join(', ')} FROM events WHERE event = ${sqlStr(c.event)} ` +
    `AND timestamp >= ${sqlTime(lo)} AND timestamp < ${sqlTime(nowS)} ORDER BY timestamp ASC LIMIT ${MAX_ROWS}`, cols.map((x) => x[0]));
  setMark(c.key, rows);
  return rows;
}

async function readActivation(a: Activation): Promise<Row[]> {
  const lo = windowStart(a.key, a.metaEvent);
  const back = sqlTime(lo - (a.withinDays + 1) * 86_400), hi = sqlTime(nowS);
  const at = a.steps.length > 1 ? `greatest(${a.steps.map((_, i) => `s${i}.t`).join(', ')})` : 's0.t';
  const signupCols = [['did', 'toString(distinct_id)'] as [string, string], ...KEY_COLS];
  const joins = a.steps.map((ev, i) => `INNER JOIN (SELECT person_id AS pid, min(timestamp) AS t FROM events WHERE event = ${sqlStr(ev)} ` +
    `AND timestamp >= ${back} AND timestamp < ${hi} GROUP BY pid) AS s${i} ON s${i}.pid = su.pid`).join(' ');
  const sql = `SELECT toString(su.pid) AS pid, toString(toUnixTimestamp(su.t0)) AS signup_ts, toString(toUnixTimestamp(${at})) AS ts, ` +
    signupCols.map(([n]) => `su.${n} AS ${n}`).join(', ') +
    ` FROM (SELECT person_id AS pid, min(timestamp) AS t0, ${signupCols.map(([n, e]) => `argMin(${e}, timestamp) AS ${n}`).join(', ')} ` +
    `FROM events WHERE event = ${sqlStr(a.signupEvent)} AND timestamp >= ${back} AND timestamp < ${hi} GROUP BY pid) AS su ${joins} ` +
    `WHERE ${a.steps.map((_, i) => `s${i}.t >= su.t0`).join(' AND ')} AND ${at} >= ${sqlTime(lo)} AND ${at} < ${hi} ` +
    `AND ${at} < su.t0 + INTERVAL ${Math.round(a.withinDays)} DAY ORDER BY ${at} ASC LIMIT ${MAX_ROWS}`;
  const rows = await hogql(sql, ['pid', 'signup_ts', 'ts', ...signupCols.map((x) => x[0])]);
  setMark(a.key, rows);
  return rows;
}

/** When each raw click id was first seen in analytics (unix seconds), searched from 7 days before the oldest event.
 *  Null when the lookup failed: those click ids then have no known time and give no fbc. */
async function clicksFirstSeen(ids: string[], fromS: number): Promise<Map<string, number> | null> {
  const out = new Map<string, number>();
  const uniq = [...new Set(ids.filter((x) => x && x.length <= 500))];
  if (!uniq.length || !CLICK_ID_PROPS.length) return out;
  try {
    for (let i = 0; i < uniq.length; i += 300) {
      const list = uniq.slice(i, i + 300).map(sqlStr).join(', ');
      const rows = await hogql(`SELECT c, toString(toUnixTimestamp(min(ts))) FROM (SELECT arrayJoin([${CLICK_ID_PROPS.map(prop).join(', ')}]) AS c, ` +
        `timestamp AS ts FROM events WHERE timestamp >= ${sqlTime(fromS)} AND timestamp < ${sqlTime(nowS)} AND ` +
        `(${CLICK_ID_PROPS.map((p) => `${prop(p)} IN (${list})`).join(' OR ')})) WHERE c IN (${list}) GROUP BY c LIMIT 10000`, ['c', 'at'], true);
      for (const r of rows) if (num(r.at) !== null) out.set(r.c, Number(r.at));
    }
    return out;
  } catch (e) { errors.push(`click time lookup: ${errName(e)}; raw click ids sent no fbc this run`); return null; }
}

/** One analytics row to one Conversions API event, or the reason it is skipped. */
async function build(key: string, metaEvent: string, idFrom: string, r: Row, seen: Map<string, number> | null, c?: Conversion): Promise<Built> {
  const t = Number(r.ts);
  const id = idFrom === 'person' ? `${key}-${(await sha(r.pid)).slice(0, 32)}` : idFrom === 'event' ? r.uuid : r.idprop;
  const lk = `${MODE}${metaEvent}|${id}`;
  const out: Built = { lk, key, t, m: metaEvent };
  if (!id) return { ...out, skip: 'no event id' };
  const email = r.email.toLowerCase();
  if (email && INTERNAL_EMAIL_DOMAINS.some((d) => email.endsWith('@' + d.toLowerCase()) || email.endsWith('.' + d.toLowerCase()))) return { ...out, skip: 'internal account' };
  if (CONSENT_PROPERTY && !GRANTED.includes(r.consent.toLowerCase())) return { ...out, skip: 'no ad consent' };
  if (!Number.isFinite(t) || t < nowS - MAX_AGE_S) return { ...out, skip: 'older than 7 days' };
  const user: Record<string, unknown> = {};
  if (email) user.em = [await sha(email)];
  const phone = normPhone(r.phone);
  if (phone) user.ph = [await sha(phone)];
  if (r.did) user.external_id = [await sha(r.did)];
  // The event's own click id was seen on this event (ets) or earlier; the person's first click id when the person was.
  const ets = num(r.ets), pseen = num(r.pseen);
  const evSeen = r.click && seen && ets !== null ? Math.min(seen.get(r.click) ?? ets, ets) : null;
  const fbc = fbcFor(r.fbc, [{ id: r.click, seenS: evSeen }, { id: r.pclick, seenS: r.pclick === r.click && evSeen !== null ? Math.min(evSeen, pseen ?? evSeen) : pseen }], t);
  if (fbc) user.fbc = fbc;
  if (r.fbp) user.fbp = r.fbp;
  if (!user.em && !user.ph && !user.fbc && !user.fbp) return { ...out, skip: 'no identifier' };
  const web = r.lib === BROWSER_LIB && !!r.ua; // a server event's IP is your own server's: never sent as user data
  if (web) { user.client_user_agent = r.ua; if (r.ip) user.client_ip_address = r.ip; }
  const ev: Record<string, unknown> = { event_name: metaEvent, event_time: t, event_id: id, action_source: web ? 'website' : 'system_generated', user_data: user };
  if (web) ev.event_source_url = pageUrl(r.url) || SITE_URL;
  if (LIMITED_DATA_USE) Object.assign(ev, { data_processing_options: ['LDU'], data_processing_options_country: LIMITED_DATA_USE.country, data_processing_options_state: LIMITED_DATA_USE.state });
  if (c) {
    const raw = c.valueProperty ? num(r.value) : null;
    const value = raw !== null ? raw / (c.valueDivisor || 1) : c.fixedValue;
    const currency = (r.currency || c.currency || '').toUpperCase();
    if (value !== undefined && value !== null && currency) ev.custom_data = { value: Math.round(value * 100) / 100, currency };
  }
  return { ...out, ev };
}

// Graph API error codes that mean the request itself cannot work this run (nothing about the events was judged):
// token (190, 102), permissions (10, 200-299), a retired or wrong API version (12, 2635), a wrong dataset id (803, and
// 100 with subcode 33). Rate limits and Meta-side trouble are temporary.
const STOP_CODES = new Set([190, 102, 10, 12, 2635, 803]);
const TRANSIENT_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 80004]);
/** One Conversions API request. Never logs the body (it carries the token and hashed identifiers). Reports Meta's error
 *  code and subcode only, never its text, which can quote values that were sent. */
async function sendBatch(events: any[]): Promise<SendResult> {
  const token = (process.env[META_TOKEN_ENV] || '').trim();
  if (!token) return { kind: 'stop', why: 'Meta access token not available in this run' };
  try {
    const r = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${DATASET_ID}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ data: events, access_token: token, ...(TEST_EVENT_CODE ? { test_event_code: TEST_EVENT_CODE } : {}) }),
    });
    const j: any = await r.json().catch(() => null);
    if (r.ok && Number(j?.events_received) === events.length) return { kind: 'ok', why: '' };
    const e = j?.error ?? {};
    const code = Number(e.code) || 0, sub = Number(e.error_subcode) || 0;
    const why = `HTTP ${r.status}${code ? ` code ${code}` : ''}${sub ? ` subcode ${sub}` : ''}${r.ok ? ' events_received missing' : ''}`;
    if (r.status === 401 || r.status === 403 || r.status === 404 || STOP_CODES.has(code) || (code >= 200 && code <= 299) || (code === 100 && sub === 33)) return { kind: 'stop', why };
    if (r.ok || r.status >= 500 || r.status === 429 || e.is_transient === true || TRANSIENT_CODES.has(code)) return { kind: 'transient', why };
    return { kind: 'rejected', why };
  } catch (err) {
    return { kind: 'transient', why: `network error or timeout (${String((err as any)?.name ?? 'Error')})` };
  }
}

// ---------- 1. retries that are now too old become failures ----------
for (const [k, e] of Object.entries(ledger)) {
  if (e.s === 'retry' && e.t < nowS - MAX_AGE_S) {
    ledger[k] = { ...e, s: 'failed', r: 'older than 7 days before it could be sent' };
    newFailures.push({ m: e.m, why: 'older than 7 days before it could be sent' }); bump(today.failed, e.m);
  }
}

// ---------- 2. read and build ----------
const rowsRead: { key: string; metaEvent: string; idFrom: string; r: Row; c?: Conversion }[] = [];
const read: Record<string, number> = {};
for (const c of CONVERSIONS) {
  try {
    const rows = await readConversion(c);
    read[c.key] = rows.length;
    for (const r of rows) rowsRead.push({ key: c.key, metaEvent: c.metaEvent, idFrom: c.idFrom, r, c });
  } catch (e) { errors.push(`${c.key} (${c.event}): ${errName(e)}`); }
}
if (ACTIVATION) {
  try {
    const rows = await readActivation(ACTIVATION);
    read[ACTIVATION.key] = rows.length;
    for (const r of rows) rowsRead.push({ key: ACTIVATION.key, metaEvent: ACTIVATION.metaEvent, idFrom: 'person', r: { ...r, uuid: '', value: '', currency: '', idprop: '' } });
  } catch (e) { errors.push(`${ACTIVATION.key} (activation): ${errName(e)}`); }
}
// When each raw click id on these events was first seen (the _fbc cookie carries its own time).
const needSeen = rowsRead.filter((x) => x.r.click);
const seenFrom = Math.max(Math.min(...needSeen.map((x) => Number(x.r.ets) || nowS), nowS) - FBC_MAX_AGE_S - 3600, nowS - MAX_AGE_S - FBC_MAX_AGE_S - 86_400);
const firstSeen = await clicksFirstSeen(needSeen.map((x) => x.r.click), seenFrom);
const built: Built[] = [];
for (const x of rowsRead) built.push(await build(x.key, x.metaEvent, x.idFrom, x.r, firstSeen, x.c));

const queue: Built[] = [];
const dedupe = new Set<string>();
const skippedRun: Record<string, number> = {};
for (const b of built) {
  if (dedupe.has(b.lk)) continue;
  dedupe.add(b.lk);
  const had = ledger[b.lk];
  if (had && had.s !== 'retry') continue; // sent or failed before: never again
  if (b.skip) {
    // Counted once: rows older than where last run's read stopped were counted by that run.
    if (b.t >= (prevMarks[MODE + b.key] ?? -Infinity)) { bump(today.skipped, b.skip); bump(skippedRun, b.skip); }
    continue;
  }
  queue.push(b);
}
// Over the per-run cap: park the rest as pending, so the next run reads back far enough to send them.
for (const b of queue.splice(MAX_SEND)) ledger[b.lk] = { s: 'retry', t: b.t, m: b.m, n: ledger[b.lk]?.n ?? 0 };

// ---------- 3. send ----------
const sentRun: Record<string, number> = {};
const settledNow = new Set<string>();
// Only a temporary failure of the events themselves counts as a try; a rejected event fails at once.
const settle = (b: Built, res: SendResult) => {
  settledNow.add(b.lk);
  if (res.kind === 'ok') { ledger[b.lk] = { s: 'sent', t: b.t, m: b.m }; bump(today.sent, b.m); bump(sentRun, b.m); return; }
  const n = (ledger[b.lk]?.n ?? 0) + 1;
  if (res.kind === 'rejected' || n >= MAX_ATTEMPTS) {
    ledger[b.lk] = { s: 'failed', t: b.t, m: b.m, n, r: res.why }; bump(today.failed, b.m); newFailures.push({ m: b.m, why: res.why });
  } else ledger[b.lk] = { s: 'retry', t: b.t, m: b.m, n, r: res.why };
};
let stopped = '';
if (DRY_RUN) {
  console.log(`[dry-run] would send ${queue.length} event(s) to dataset ${DATASET_ID}${TEST_EVENT_CODE ? ' with test_event_code' : ''}; nothing is sent`);
  for (const b of queue.slice(0, 25)) {
    const u = b.ev.user_data;
    console.log(`[dry-run] ${b.ev.event_name} t=${new Date(b.ev.event_time * 1000).toISOString()} id=${short(b.ev.event_id, 20)} ${b.ev.action_source}` +
      ` em=${u.em ? u.em[0].slice(0, 6) : '-'} ph=${u.ph ? 'yes' : '-'} ext=${u.external_id ? 'yes' : '-'} fbc=${u.fbc ? 'yes' : '-'} fbp=${u.fbp ? 'yes' : '-'}` +
      ` ip=${u.client_ip_address ? 'yes' : '-'} ua=${u.client_user_agent ? 'yes' : '-'} url=${b.ev.event_source_url ? 'yes' : '-'}` +
      `${b.ev.custom_data ? ` value=${b.ev.custom_data.value} ${b.ev.custom_data.currency}` : ''}`);
  }
  for (const b of queue) settle(b, { kind: 'ok', why: '' }); // in memory only, so the message preview is real
} else {
  let singles = 0;
  for (let i = 0; i < queue.length && !stopped; i += BATCH) {
    const chunk = queue.slice(i, i + BATCH);
    const res = await sendBatch(chunk.map((b) => b.ev));
    if (res.kind === 'stop') { stopped = res.why; break; }
    if (res.kind !== 'rejected' || chunk.length === 1) { for (const b of chunk) settle(b, res); continue; }
    // A rejected batch: one bad event fails the whole request, so send one at a time to find it.
    for (const b of chunk) {
      if (singles++ >= SINGLE_CAP) continue; // not tried this run: waits below, not counted as a try
      const one = await sendBatch([b.ev]);
      if (one.kind === 'stop') { stopped = one.why; break; }
      settle(b, one);
    }
  }
  // Everything not settled (sending stopped, or over the one-at-a-time cap) waits for the next run without using a try.
  let waiting = 0;
  for (const b of queue) if (!settledNow.has(b.lk)) { ledger[b.lk] = { s: 'retry', t: b.t, m: b.m, n: ledger[b.lk]?.n ?? 0, ...(ledger[b.lk]?.r ? { r: ledger[b.lk].r } : {}) }; waiting++; }
  if (stopped) errors.push(`Meta: ${stopped}; sending stopped for this run, ${waiting} event(s) wait for the next run (not counted as a try)`);
}

// ---------- 4. message text ----------
const fmt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';
const total = (o: Record<string, number>) => Object.values(o).reduce((s, v) => s + v, 0);
const lines: string[] = [];
errors.splice(0, errors.length, ...new Set(errors));
const errorSig = errors.map((e) => e.replace(/\d+/g, '#')).sort().join('|');
const newErrors = errors.length > 0 && errorSig !== (prev.lastErrors ?? '');
if (newFailures.length || newErrors) {
  lines.push(`**Conversions to Meta: something failed**${TEST_EVENT_CODE ? ' (test mode)' : ''}`);
  const byWhy: Record<string, number> = {};
  for (const f of newFailures) bump(byWhy, `${f.m}: ${f.why}`);
  for (const [k, v] of Object.entries(byWhy).slice(0, 8)) lines.push(`- ${v} not sent, ${k}`);
  for (const e of errors.slice(0, 6)) lines.push(`- ${e}`);
  const pending = Object.values(ledger).filter((e) => e.s === 'retry').length;
  if (pending) lines.push(`- ${pending} event(s) waiting to retry (at most ${MAX_ATTEMPTS} tries for temporary errors, Meta drops duplicates by event id)`);
}
const firstToday = total(sentRun) > 0 && prev.summaryDay !== TODAY;
if (firstToday) {
  const yday = new Date(NOW.getTime() - 86_400_000).toISOString().slice(0, 10);
  const y = days[yday];
  if (lines.length) lines.push('');
  lines.push(`**Conversions to Meta${TEST_EVENT_CODE ? ' (test mode, test_event_code set)' : ''}**${DRY_RUN ? ' (dry run: nothing sent)' : ''}`);
  if (y) lines.push(`- Yesterday (${yday}, UTC): sent ${total(y.sent)} (${fmt(y.sent)}); skipped ${total(y.skipped)} (${fmt(y.skipped)}); failed ${total(y.failed)}`);
  lines.push(`- First send today: ${total(sentRun)} (${fmt(sentRun)})${total(skippedRun) ? `; skipped ${total(skippedRun)} (${fmt(skippedRun)})` : ''}`);
  lines.push('Sent means Meta received the event, not that it matched an ad.');
}
if (typeof prev.unposted === 'string' && prev.unposted) lines.unshift('(Not posted last time:)', prev.unposted, '');
console.log(JSON.stringify({ read, built: built.length, queued: queue.length, sent: sentRun, skipped: skippedRun, failedNew: newFailures.length, errors: errors.length }));

// ---------- 5. state first, then the message ----------
// The ledger is saved right after sending, before anything is posted, so a failed post can never cause a resend. A
// save that does not confirm fails the run loudly (after the message, which says so).
for (const [k, e] of Object.entries(ledger)) if (e.t < nowS - 8 * 86_400) delete ledger[k];
for (const d of Object.keys(days)) if (daysSince(d + 'T00:00:00Z') > 8) delete days[d];
const nextState = { v: 2, ledger, marks, capped, days, summaryDay: firstToday ? TODAY : prev.summaryDay ?? null, lastErrors: errors.length ? errorSig : '', unposted: '', lastRun: NOW.toISOString() };
async function saveOrFail(value: Record<string, unknown>): Promise<string> {
  if (DRY_RUN) { await saveState(value); return ''; } // the shared helper: logs and saves nothing
  try { const s = await state.set(value, { businessDate: TODAY }); return s?.saved ? '' : 'state.set did not confirm'; } catch (e) { return 'state.set failed: ' + errName(e); }
}
const saveProblem = await saveOrFail(nextState);
if (saveProblem) {
  console.error(`ledger not saved: ${saveProblem}`);
  lines.push('', `**The ledger could not be saved** (${saveProblem}): the next run may send this run's events again. Meta drops a repeat of the same event id within 48 hours.`);
}
if (lines.length) {
  const text = lines.join('\n');
  try { await post(text); } catch (e) {
    // Best effort: the ledger is already saved, so nothing is resent. The message is kept and posted next run.
    console.error(`message not posted: ${errName(e)}`);
    if (!saveProblem) {
      const again = await saveOrFail({ ...nextState, unposted: text.slice(0, 3000) });
      if (again) console.error(`could not keep the unposted message: ${again}`);
    }
  }
}
if (saveProblem) throw new Error(`meta-conversions: ledger not saved (${saveProblem}); events sent this run may be sent again next run`);
