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
// Every hour: reads new conversion events from product analytics (PostHog HogQL), builds Conversions API events with
// hashed identifiers, sends them in batches to your Meta dataset (pixel) and keeps a ledger in state, so each
// conversion is sent once. Schedule: cron "7 * * * *" (hourly). Guide: ../../references/meta-conversions.md.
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
const EMAIL_PROP = 'email'; // person property with the email
const PHONE_PROP = ''; // person property with the phone in international form, '' when you do not collect one
const FBC_PROPS: string[] = __FBC_PROPS__; // event properties that may hold the _fbc cookie, first non-empty wins, e.g. ['fbc']
const FBP_PROPS: string[] = __FBP_PROPS__; // event properties that may hold the _fbp cookie, e.g. ['fbp']
const CLICK_ID_PROPS = ['fbclid', '$session_entry_fbclid']; // event properties with a raw Meta click id, used when there is no _fbc
const PERSON_CLICK_ID_PROP = '$initial_fbclid'; // last fallback: the person's first-touch click id
const BROWSER_LIB = 'web'; // $lib value of browser events: only these carry the visitor's IP and user agent

const LOOKBACK_H = 3; // each run reads at least the last 3 hours; the ledger absorbs the overlap
const OVERLAP_H = 1; // and reaches 1 hour behind where the last run stopped
const MAX_AGE_S = 7 * 86_400 - 3600; // Meta rejects a whole request if one event is older than 7 days
const MAX_ROWS = 2000; // per analytics query
const MAX_SEND = 1000; // events per run; the rest wait for the next run
const BATCH = 200; // events per Conversions API request
const MAX_ATTEMPTS = 3; // a send that keeps failing is reported after this many runs
const SINGLE_CAP = 50; // a rejected batch is retried one event at a time, at most this many per run

type Entry = { s: 'sent' | 'skipped' | 'failed' | 'retry'; t: number; m: string; n?: number; r?: string };
type Day = { sent: Record<string, number>; skipped: Record<string, number>; failed: Record<string, number> };
type Row = Record<string, string>;
type Built = { lk: string; ev?: any; skip?: string; t: number; m: string; why?: string };

const nowS = Math.floor(NOW.getTime() / 1000);
const MODE = TEST_EVENT_CODE ? 'test:' : ''; // test sends keep their own ledger, so going live sends them again
const prev = (await lastState()) ?? {};
const ledger: Record<string, Entry> = { ...(prev.ledger ?? {}) };
const marks: Record<string, number> = { ...(prev.marks ?? {}) };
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
const safeProp = (p: string) => p.replace(/[^\w$.-]/g, '');
const prop = (p: string) => `ifNull(toString(properties['${safeProp(p)}']), '')`;
const pprop = (p: string) => (p ? `ifNull(toString(person.properties['${safeProp(p)}']), '')` : "''");
const firstOf = (exprs: string[]) => (exprs.length ? `coalesce(${exprs.map((e) => `nullIf(${e}, '')`).join(', ')}, '')` : "''");
const sqlTime = (s: number) => `toDateTime('${new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ')}', 'UTC')`;
const sqlStr = (s: string) => `'${s.replace(/\\/g, '').replace(/'/g, "''")}'`;
const pageUrl = (u: string) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return ''; } }; // query strings can carry personal data

/** One HogQL query. Returns rows as objects keyed by the column aliases; throws a named error. */
async function hogql(sql: string, names: string[]): Promise<Row[]> {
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
        if (j?.error || !Array.isArray(j?.results)) throw new Error('analytics query error: ' + short(j?.error ?? 'no results', 120));
        return j.results.map((a: unknown[]) => Object.fromEntries(names.map((n, k) => [n, String(a[k] ?? '').trim()])));
      }
      if (r.status < 500 && r.status !== 429) throw new Error(`analytics ${r.status}: ${short(await r.text(), 120)}`);
    } catch (e) { if (/auth|query error|analytics 4/.test(String(e)) || i === 1) throw e; }
    await sleep(10_000);
  }
  throw new Error('analytics query failed twice');
}

// Columns read for every conversion; the match keys come from the event (or, for an activation, from the signup).
const KEY_COLS: [string, string][] = [
  ['email', pprop(EMAIL_PROP)], ['phone', pprop(PHONE_PROP)], ['lib', prop('$lib')], ['ip', prop('$ip')],
  ['ua', prop('$raw_user_agent')], ['url', prop('$current_url')], ['fbc', firstOf(FBC_PROPS.map(prop))],
  ['fbp', firstOf(FBP_PROPS.map(prop))], ['click', firstOf([...CLICK_ID_PROPS.map(prop), pprop(PERSON_CLICK_ID_PROP)])],
];

/** Earliest event time this mapping must read: the last 3 hours, where the last run stopped, and any pending retry. */
function windowStart(key: string, metaEvent: string): number {
  let lo = Math.min(nowS - LOOKBACK_H * 3600, (marks[MODE + key] ?? nowS) - OVERLAP_H * 3600);
  for (const e of Object.values(ledger)) if (e.s === 'retry' && e.m === metaEvent) lo = Math.min(lo, e.t - 60);
  return Math.max(lo, nowS - MAX_AGE_S);
}

async function readConversion(c: Conversion): Promise<Row[]> {
  const lo = windowStart(c.key, c.metaEvent);
  const idProp = c.idFrom.startsWith('property:') ? prop(c.idFrom.slice(9)) : "''";
  const cols: [string, string][] = [['uuid', 'toString(uuid)'], ['pid', 'toString(person_id)'], ['did', 'toString(distinct_id)'],
    ['ts', 'toString(toUnixTimestamp(timestamp))'], ...KEY_COLS, ['value', c.valueProperty ? prop(c.valueProperty) : "''"],
    ['currency', c.currencyProperty ? prop(c.currencyProperty) : "''"], ['idprop', idProp]];
  const rows = await hogql(`SELECT ${cols.map(([n, e]) => `${e} AS ${n}`).join(', ')} FROM events WHERE event = ${sqlStr(c.event)} ` +
    `AND timestamp >= ${sqlTime(lo)} AND timestamp < ${sqlTime(nowS)} ORDER BY timestamp ASC LIMIT ${MAX_ROWS}`, cols.map((x) => x[0]));
  // A full page means more rows wait: the next run starts from the last one read.
  marks[MODE + c.key] = rows.length >= MAX_ROWS ? Number(rows[rows.length - 1].ts) : nowS;
  if (rows.length >= MAX_ROWS) errors.push(`${c.key}: read capped at ${MAX_ROWS} rows, the rest follows next run`);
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
  marks[MODE + a.key] = rows.length >= MAX_ROWS ? Number(rows[rows.length - 1].ts) : nowS;
  if (rows.length >= MAX_ROWS) errors.push(`${a.key}: read capped at ${MAX_ROWS} rows, the rest follows next run`);
  return rows;
}

/** One analytics row to one Conversions API event, or the reason it is skipped. */
async function build(key: string, metaEvent: string, idFrom: string, r: Row, c?: Conversion): Promise<Built> {
  const t = Number(r.ts);
  const id = idFrom === 'person' ? `${key}-${(await sha(r.pid)).slice(0, 32)}` : idFrom === 'event' ? r.uuid : r.idprop;
  const lk = `${MODE}${metaEvent}|${id}`;
  const out: Built = { lk, t, m: metaEvent };
  if (!id) return { ...out, skip: 'no event id' };
  const email = r.email.toLowerCase();
  if (email && INTERNAL_EMAIL_DOMAINS.some((d) => email.endsWith('@' + d.toLowerCase()) || email.endsWith('.' + d.toLowerCase()))) return { ...out, skip: 'internal account' };
  if (!Number.isFinite(t) || t < nowS - MAX_AGE_S) return { ...out, skip: 'older than 7 days' };
  const user: Record<string, unknown> = {};
  if (email) user.em = [await sha(email)];
  const phone = r.phone.replace(/\D/g, '').replace(/^00/, '');
  if (phone.length >= 8) user.ph = [await sha(phone)]; // digits with country code, as Meta requires
  if (r.did) user.external_id = [await sha(r.did)];
  const tMs = Number(c ? r.ts : r.signup_ts) * 1000; // an activation keeps the signup's click time
  if (FBC_RE.test(r.fbc)) user.fbc = r.fbc;
  else if (r.click) user.fbc = `fb.1.${tMs}.${r.click}`;
  if (r.fbp) user.fbp = r.fbp;
  if (!user.em && !user.ph && !user.fbc && !user.fbp) return { ...out, skip: 'no identifier' };
  const web = r.lib === BROWSER_LIB && !!r.ua; // a server event's IP is your own server's: never sent as user data
  if (web) { user.client_user_agent = r.ua; if (r.ip) user.client_ip_address = r.ip; }
  const ev: Record<string, unknown> = { event_name: metaEvent, event_time: t, event_id: id, action_source: web ? 'website' : 'system_generated', user_data: user };
  if (web) ev.event_source_url = pageUrl(r.url) || SITE_URL;
  if (c) {
    const raw = c.valueProperty ? num(r.value) : null;
    const value = raw !== null ? raw / (c.valueDivisor || 1) : c.fixedValue;
    const currency = (r.currency || c.currency || '').toUpperCase();
    if (value !== undefined && value !== null && currency) ev.custom_data = { value: Math.round(value * 100) / 100, currency };
  }
  return { ...out, ev };
}

/** One Conversions API request. Never logs the body (it carries the token and hashed identifiers). */
async function sendBatch(events: any[]): Promise<{ ok: boolean; transient: boolean; auth: boolean; why: string }> {
  const token = (process.env[META_TOKEN_ENV] || '').trim();
  if (!token) return { ok: false, transient: true, auth: true, why: 'Meta access token not available in this run' };
  try {
    const r = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${DATASET_ID}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ data: events, access_token: token, ...(TEST_EVENT_CODE ? { test_event_code: TEST_EVENT_CODE } : {}) }),
    });
    const j: any = await r.json().catch(() => null);
    if (r.ok && Number(j?.events_received) === events.length) return { ok: true, transient: false, auth: false, why: '' };
    const e = j?.error ?? {};
    const why = cleanModelText(`HTTP ${r.status}${e.code ? ` code ${e.code}` : ''}: ${short(e.error_user_msg || e.message || (r.ok ? 'events_received missing' : 'no error body'), 160)}`);
    const auth = [190, 102, 10, 200].includes(Number(e.code)) || r.status === 401 || r.status === 403;
    return { ok: false, transient: auth || r.ok || r.status >= 500 || r.status === 429 || !!e.is_transient, auth, why };
  } catch (err) {
    return { ok: false, transient: true, auth: false, why: 'network or timeout: ' + short(String((err as any)?.message ?? err), 100) };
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
const built: Built[] = [];
const read: Record<string, number> = {};
for (const c of CONVERSIONS) {
  try {
    const rows = await readConversion(c);
    read[c.key] = rows.length;
    for (const r of rows) built.push(await build(c.key, c.metaEvent, c.idFrom, r, c));
  } catch (e) { errors.push(`${c.key} (${c.event}): ${short(String((e as any)?.message ?? e), 160)}`); }
}
if (ACTIVATION) {
  try {
    const rows = await readActivation(ACTIVATION);
    read[ACTIVATION.key] = rows.length;
    for (const r of rows) built.push(await build(ACTIVATION.key, ACTIVATION.metaEvent, 'person', { ...r, uuid: '', value: '', currency: '', idprop: '' }));
  } catch (e) { errors.push(`${ACTIVATION.key} (activation): ${short(String((e as any)?.message ?? e), 160)}`); }
}

const queue: Built[] = [];
const seen = new Set<string>();
const skippedRun: Record<string, number> = {};
for (const b of built) {
  if (seen.has(b.lk)) continue;
  seen.add(b.lk);
  const had = ledger[b.lk];
  if (had && had.s !== 'retry') continue; // sent, skipped or failed before: never again
  if (b.skip) {
    ledger[b.lk] = { s: 'skipped', t: b.t, m: b.m, r: b.skip }; bump(today.skipped, b.skip); bump(skippedRun, b.skip);
    continue;
  }
  queue.push(b);
}
// Over the per-run cap: park the rest as pending, so the next run reads back far enough to send them.
for (const b of queue.splice(MAX_SEND)) ledger[b.lk] = { s: 'retry', t: b.t, m: b.m, n: ledger[b.lk]?.n ?? 0 };

// ---------- 3. send ----------
const sentRun: Record<string, number> = {};
const settle = (b: Built, res: { ok: boolean; transient: boolean; why: string }) => {
  if (res.ok) { ledger[b.lk] = { s: 'sent', t: b.t, m: b.m }; bump(today.sent, b.m); bump(sentRun, b.m); return; }
  const n = (ledger[b.lk]?.n ?? 0) + 1;
  if (!res.transient || n >= MAX_ATTEMPTS) {
    ledger[b.lk] = { s: 'failed', t: b.t, m: b.m, n, r: res.why }; bump(today.failed, b.m); newFailures.push({ m: b.m, why: res.why });
  } else ledger[b.lk] = { s: 'retry', t: b.t, m: b.m, n, r: res.why };
};
if (DRY_RUN) {
  console.log(`[dry-run] would send ${queue.length} event(s) to dataset ${DATASET_ID}${TEST_EVENT_CODE ? ' with test_event_code' : ''}; nothing is sent`);
  for (const b of queue.slice(0, 25)) {
    const u = b.ev.user_data;
    console.log(`[dry-run] ${b.ev.event_name} t=${new Date(b.ev.event_time * 1000).toISOString()} id=${short(b.ev.event_id, 20)} ${b.ev.action_source}` +
      ` em=${u.em ? u.em[0].slice(0, 6) : '-'} ph=${u.ph ? 'yes' : '-'} ext=${u.external_id ? 'yes' : '-'} fbc=${u.fbc ? 'yes' : '-'} fbp=${u.fbp ? 'yes' : '-'}` +
      ` ip=${u.client_ip_address ? 'yes' : '-'} ua=${u.client_user_agent ? 'yes' : '-'} url=${b.ev.event_source_url ? 'yes' : '-'}` +
      `${b.ev.custom_data ? ` value=${b.ev.custom_data.value} ${b.ev.custom_data.currency}` : ''}`);
  }
  for (const b of queue) settle(b, { ok: true, transient: false, why: '' }); // in memory only, so the message preview is real
} else {
  let singles = 0;
  for (let i = 0; i < queue.length; i += BATCH) {
    const chunk = queue.slice(i, i + BATCH);
    const res = await sendBatch(chunk.map((b) => b.ev));
    if (res.ok || res.transient || chunk.length === 1) { for (const b of chunk) settle(b, res); if (res.auth) errors.push('Meta: ' + res.why); continue; }
    // A rejected batch: one bad event fails the whole request, so send one at a time to find it.
    for (const b of chunk) {
      if (singles++ >= SINGLE_CAP) { settle(b, { ok: false, transient: true, why: res.why }); continue; }
      settle(b, await sendBatch([b.ev]));
    }
  }
}

// ---------- 4. message: failures, or the first send of the day ----------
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
  if (pending) lines.push(`- ${pending} event(s) waiting to retry (at most ${MAX_ATTEMPTS} tries, Meta drops duplicates by event id)`);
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
console.log(JSON.stringify({ read, built: built.length, queued: queue.length, sent: sentRun, skipped: skippedRun, failedNew: newFailures.length, errors: errors.length }));
if (lines.length) await post(lines.join('\n'));

// ---------- 5. state: ledger trimmed to what can still be read back (8 days) ----------
for (const [k, e] of Object.entries(ledger)) if (e.t < nowS - 8 * 86_400) delete ledger[k];
for (const d of Object.keys(days)) if (daysSince(d + 'T00:00:00Z') > 8) delete days[d];
await saveState({ v: 1, ledger, marks, days, summaryDay: firstToday ? TODAY : prev.summaryDay ?? null, lastErrors: errors.length ? errorSig : '', lastRun: NOW.toISOString() });
