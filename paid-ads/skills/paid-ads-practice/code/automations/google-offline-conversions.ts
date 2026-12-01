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

// Google offline conversions: once a day, reads the conversions that matter (signup, purchase, ...) from PostHog,
// keeps the ones that came from a Google ad click (gclid, gbraid or wbraid captured on the visit), and uploads them to
// Google Ads as click conversions, so bidding learns from real outcomes. Each conversion has a stable order_id (one per
// person and action, or one per analytics event for repeatable events) and an entry in this Automation's ledger
// (state), so it is sent once. What leaves your systems: the click id, the conversion time, value and currency, and,
// only with SEND_HASHED_EMAIL, the SHA-256 of the normalised email. Posts one short message when something failed, or a
// daily count if you ask for it. Changes nothing else in the ad account.
// Schedule: cron "37 12 * * *" (daily). Guide: ../../references/google-offline-conversions.md.

// ----- Configuration -----
const POSTHOG_HOST = '__POSTHOG_HOST__'; // your PostHog API host, e.g. 'https://us.posthog.com' or 'https://eu.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // the numeric project id, e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // NAME of the env var with a read-only personal API key, e.g. 'POSTHOG_PERSONAL_API_KEY'
const GOOGLE_ADS_CUSTOMER_ID = '__GOOGLE_ADS_CUSTOMER_ID__'; // the ad account that owns the conversion actions, digits only, e.g. '1234567890'
const GOOGLE_ADS_LOGIN_CUSTOMER_ID = '__GOOGLE_ADS_LOGIN_CUSTOMER_ID__'; // the manager account you sign in through, e.g. '9876543210', or '' if none
// NAMES of the env vars (set by the Automation's Connection) holding the Google Ads OAuth client and developer token.
const GOOGLE_ADS_ENV = {
  clientId: '__GOOGLE_ADS_CLIENT_ID_ENV__', // e.g. 'GOOGLE_ADS_CLIENT_ID'
  clientSecret: '__GOOGLE_ADS_CLIENT_SECRET_ENV__', // e.g. 'GOOGLE_ADS_CLIENT_SECRET'
  refreshToken: '__GOOGLE_ADS_REFRESH_TOKEN_ENV__', // e.g. 'GOOGLE_ADS_REFRESH_TOKEN'
  developerToken: '__GOOGLE_ADS_DEV_TOKEN_ENV__', // e.g. 'GOOGLE_ADS_DEV_TOKEN'
};
const GOOGLE_ADS_API_VERSION = 'v25'; // a supported Google Ads REST version; move it up when Google retires this one

type Conversion = {
  action: string; // conversion action resource name in Google Ads (type: Import, source: clicks)
  label: string; // short name used in messages
  valueProperty?: string; // event property holding the value, e.g. 'amount'
  valueDivisor?: number; // 100 when the value property is in cents
  defaultValue?: number; // value when the event has none (leave out to use the action's own default)
  currency?: string; // ISO code, e.g. 'USD'
  // false (default): one conversion per person for this action, so a signup event that fires twice is sent once.
  // true: one per analytics event, for things a person does more than once (a purchase, a renewal).
  repeatable?: boolean;
};
// PostHog event name -> Google Ads conversion action. Example:
// { signed_up: { action: 'customers/1234567890/conversionActions/111111111', label: 'Signup' },
//   payment_succeeded: { action: 'customers/1234567890/conversionActions/222222222', label: 'Purchase', valueProperty: 'amount_cents', valueDivisor: 100, currency: 'USD', repeatable: true } }
const CONVERSIONS: Record<string, Conversion> = __CONVERSIONS__;

// Enhanced conversions: also send the SHA-256 of the normalised email with gclid conversions. Turn on only after the
// account accepted the customer data terms, the action has enhanced conversions for leads on, and your privacy policy
// allows it. The raw email is never sent or logged.
const SEND_HASHED_EMAIL = false;
const EMAIL_PROPERTY = 'email'; // person property holding the email
// Consent: choose this at setup. The person property that is true ('true', '1', 'yes' or 'granted') when the person
// agreed to ad tracking, e.g. 'ad_consent': people without a true value are skipped and counted, the rest are sent with
// ad_user_data consent GRANTED. '' is an explicit opt-out of the check (no consent signal is sent): use it only when
// your privacy policy and the law where your users live let you send without one.
const CONSENT_PROPERTY = '__CONSENT_PROPERTY__';
const TEAM_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // your own and test domains to leave out, e.g. ['northwind.example']

const DAILY_COUNT = false; // true: one count message every day; false: a message only when something failed
const LOOKBACK_DAYS = 30; // events read from PostHog each run
const CLICK_WINDOW_DAYS = 80; // Google takes conversions up to 90 days after the click (fewer if the action's window is shorter); keep a margin
const MAX_ATTEMPTS = 3; // a conversion that keeps failing for a temporary reason is tried on this many runs, then reported
const MAX_UPLOADS_PER_RUN = 500; // oldest first; the rest wait for the next run
const CHUNK = 200; // conversions per upload request (Google allows up to 2000)

// ----- Small helpers -----
type Entry = { s: 'sent' | 'retry' | 'failed'; n: number; t: string; a: string; e?: string; d: string };
type UploadFail = { fail: string; stop: boolean };
type Cand = {
  key: string; label: string; action: string; eventIso: string; clickType: 'gclid' | 'gbraid' | 'wbraid'; clickId: string;
  emailHash: string | null; value: number | null; currency: string | null; consent: boolean;
};
const PROP_NAME = /^\$?[A-Za-z_][A-Za-z0-9_]*$/;
const env = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`env var ${name} is not set`); // the name only, never the value
  return v;
};
async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
/** Google's email normalisation: trim, lower case, and for gmail.com / googlemail.com drop the dots before the @. */
function normEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1 || at === e.length - 1 || /\s/.test(e)) return null;
  let local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}
const clean = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v).trim(); return s === 'null' || s === '(null)' ? '' : s; };
const validClick = (v: string) => v.length > 20; // real click ids are long; short values are test noise
/** PostHog timestamps come back as 'YYYY-MM-DD HH:MM:SS(.fff)' in UTC (forced in the query). */
const utc = (s: string): Date | null => { const d = new Date(s.replace(' ', 'T').replace(/(\.\d+)?(Z|[+-]\d\d:?\d\d)?$/, '') + 'Z'); return Number.isNaN(d.getTime()) ? null : d; };
const googleTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ') + '+00:00';
const errText = (e: unknown) => short((e as any)?.message ?? e, 160);

// ----- 1. Read conversions from PostHog (HogQL) -----
const COLS = ['event', 'ts', 'g', 'gb', 'wb', 'ig', 'igb', 'iwb', 'email', 'pca', 'consent', 'value', 'pid', 'uuid'];
function buildSql(): string {
  const events = Object.keys(CONVERSIONS);
  const props = [EMAIL_PROPERTY, CONSENT_PROPERTY, ...events.map((e) => CONVERSIONS[e].valueProperty ?? '')].filter(Boolean);
  for (const p of props) if (!PROP_NAME.test(p)) throw new Error(`property name not allowed: ${p}`);
  for (const e of events) if (!/^[\w$.:\- ]+$/.test(e)) throw new Error(`event name not allowed: ${e}`);
  const valueExpr = events.some((e) => CONVERSIONS[e].valueProperty)
    ? `multiIf(${events.filter((e) => CONVERSIONS[e].valueProperty).map((e) => `event = '${e}', toString(properties.${CONVERSIONS[e].valueProperty})`).join(', ')}, '')`
    : `''`;
  const nonce = Math.random().toString(36).slice(2, 10); // PostHog caches identical query text; make every run unique
  // Timestamps are forced to UTC: a project in another time zone otherwise returns local wall time, and sending that
  // as UTC puts conversions hours before their click (Google then rejects them).
  return `SELECT event, toString(toTimeZone(timestamp, 'UTC')), toString(properties.gclid), toString(properties.gbraid),
  toString(properties.wbraid), toString(person.properties.$initial_gclid), toString(person.properties.$initial_gbraid),
  toString(person.properties.$initial_wbraid), toString(person.properties.${EMAIL_PROPERTY}),
  toString(toTimeZone(person.created_at, 'UTC')), ${CONSENT_PROPERTY ? `toString(person.properties.${CONSENT_PROPERTY})` : `''`}, ${valueExpr},
  toString(person_id), toString(uuid)
FROM events
WHERE '${nonce}' = '${nonce}' AND event IN (${events.map((e) => `'${e}'`).join(', ')})
  AND timestamp >= now() - INTERVAL ${LOOKBACK_DAYS} DAY
  AND (length(toString(properties.gclid)) > 20 OR length(toString(properties.gbraid)) > 20 OR length(toString(properties.wbraid)) > 20
    OR length(toString(person.properties.$initial_gclid)) > 20 OR length(toString(person.properties.$initial_gbraid)) > 20
    OR length(toString(person.properties.$initial_wbraid)) > 20)
ORDER BY timestamp
LIMIT 10000`;
}

async function readPostHog(): Promise<Record<string, string>[]> {
  const key = env(POSTHOG_KEY_ENV);
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`${POSTHOG_HOST.replace(/\/+$/, '')}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: { kind: 'HogQLQuery', query: buildSql() } }),
        signal: AbortSignal.timeout(180_000),
      });
      const j: any = await r.json().catch(() => null);
      if (r.ok && Array.isArray(j?.results)) {
        if (j.results.length >= 10000) throw new Error('hit the 10000 row cap; shorten LOOKBACK_DAYS');
        return j.results.map((row: unknown[]) => Object.fromEntries(COLS.map((c, i) => [c, clean(row[i])])));
      }
      last = `http ${r.status} ${short(j?.detail ?? j?.error ?? '', 120)}`;
      if (r.status < 500) break; // a bad key or query does not get better on retry
    } catch (e) { last = errText(e); if (last.includes('row cap')) break; }
    await sleep(5000);
  }
  throw new Error(`PostHog query failed: ${last}`);
}

type Skips = Record<string, number>;
async function toCandidates(rows: Record<string, string>[], skips: Skips): Promise<Cand[]> {
  const skip = (why: string) => { skips[why] = (skips[why] ?? 0) + 1; };
  const out: Cand[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const conv = CONVERSIONS[r.event];
    const at = utc(r.ts);
    if (!conv || !at) { skip('unreadable event'); continue; }
    // The click id on the event itself (same visit) wins; else the first click id on the person, whose first-seen
    // time stands in for the click time.
    const fromEvent = validClick(r.g) ? ['gclid', r.g] : validClick(r.gb) ? ['gbraid', r.gb] : validClick(r.wb) ? ['wbraid', r.wb] : null;
    const fromPerson = validClick(r.ig) ? ['gclid', r.ig] : validClick(r.igb) ? ['gbraid', r.igb] : validClick(r.iwb) ? ['wbraid', r.iwb] : null;
    const click = fromEvent ?? fromPerson;
    if (!click) { skip('no click id'); continue; }
    const clickAt = fromEvent ? at : utc(r.pca);
    if (!clickAt || daysSince(clickAt.toISOString()) > CLICK_WINDOW_DAYS) { skip('older than the click window'); continue; }
    const email = r.email ? normEmail(r.email) : null;
    if (email && TEAM_EMAIL_DOMAINS.some((d) => email.endsWith('@' + d.toLowerCase()) || email.endsWith('.' + d.toLowerCase()))) { skip('team or test account'); continue; }
    const consent = CONSENT_PROPERTY ? ['true', '1', 'yes', 'granted'].includes(r.consent.toLowerCase()) : false;
    if (CONSENT_PROPERTY && !consent) { skip('no ad consent'); continue; }
    const eventIso = at.toISOString().slice(0, 19) + 'Z';
    // Stable, and also the order_id: per person and action (a signup firing twice is one conversion), or per analytics
    // event for repeatable actions. Rows come oldest first, so the first event of a person wins.
    const who = conv.repeatable ? r.uuid : r.pid;
    if (!who) { skip('no person or event id'); continue; }
    const key = (await sha256(`${conv.repeatable ? 'event' : 'person'}|${who}|${conv.action.split('/').pop()}`)).slice(0, 32);
    if (seen.has(key)) continue;
    seen.add(key);
    const raw = num(r.value);
    const v = raw === null ? null : Math.round((raw / (conv.valueDivisor || 1)) * 100) / 100;
    out.push({
      key, label: conv.label, action: conv.action, eventIso, clickType: click[0] as Cand['clickType'], clickId: click[1],
      // Google takes user identifiers with gclid conversions only, not with gbraid or wbraid.
      emailHash: SEND_HASHED_EMAIL && email && click[0] === 'gclid' ? await sha256(email) : null,
      value: v ?? conv.defaultValue ?? null, currency: conv.currency ?? null, consent,
    });
  }
  return out;
}

// ----- 2. Upload to Google Ads -----
async function googleToken(): Promise<string> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env(GOOGLE_ADS_ENV.clientId), client_secret: env(GOOGLE_ADS_ENV.clientSecret),
      refresh_token: env(GOOGLE_ADS_ENV.refreshToken), grant_type: 'refresh_token',
    }).toString(),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  if (!j?.access_token) throw new Error(`Google sign-in failed (http ${r.status} ${short(j?.error ?? '', 60)})`);
  return j.access_token;
}

/** Error code of one Google Ads error, e.g. 'EXPIRED_EVENT' (codes only: messages can quote the click id). */
const codeOf = (err: any): string => String(Object.values(err?.errorCode ?? {})[0] ?? 'UNKNOWN');
// Already in Google: the order_id was used before, so the conversion counts as sent.
const ALREADY_THERE = new Set(['ORDER_ID_ALREADY_IN_USE', 'DUPLICATE_ORDER_ID', 'CLICK_CONVERSION_ALREADY_EXISTS']);
// Temporary: worth another try on the next run (a very recent click, a busy API, a request that failed as a whole).
const TRY_AGAIN = new Set(['REQUEST_FAILED', 'UNMATCHED_PARTIAL_FAILURE', 'TOO_RECENT_EVENT', 'TOO_RECENT_CONVERSION_ACTION', 'EVENT_NOT_FOUND', 'INTERNAL_ERROR', 'TRANSIENT_ERROR', 'RESOURCE_EXHAUSTED', 'CONCURRENT_MODIFICATION', 'DEADLINE_EXCEEDED']);

/** One uploadClickConversions request with partial_failure. Returns per-row error codes (null = accepted), or a
 *  request-level failure. `stop` is true when the request itself cannot work (sign-in, permission, a retired API
 *  version, a wrong customer id, any other 4xx on the whole request): nothing in it was judged, so it is not a try and
 *  the run sends nothing more. 429, 5xx and network errors are temporary and count as a try. */
async function upload(token: string, devToken: string, rows: Cand[]): Promise<{ perRow: (string | null)[] } | UploadFail> {
  const conversions = rows.map((c) => ({
    conversionAction: c.action,
    conversionDateTime: googleTime(new Date(c.eventIso)),
    [c.clickType]: c.clickId,
    orderId: c.key,
    ...(c.value !== null ? { conversionValue: c.value } : {}),
    ...(c.currency ? { currencyCode: c.currency } : {}),
    ...(c.emailHash ? { userIdentifiers: [{ hashedEmail: c.emailHash }] } : {}),
    ...(c.consent ? { consent: { adUserData: 'GRANTED' } } : {}),
  }));
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`, 'developer-token': devToken, 'Content-Type': 'application/json',
  };
  if (GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers['login-customer-id'] = GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/-/g, '');
  let r: Response;
  try {
    r = await fetch(`https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${GOOGLE_ADS_CUSTOMER_ID.replace(/-/g, '')}:uploadClickConversions`, {
      method: 'POST', headers, body: JSON.stringify({ conversions, partialFailure: true, validateOnly: false }), signal: AbortSignal.timeout(120_000),
    });
  } catch (e) {
    return { fail: `network error (${String((e as any)?.name ?? 'Error')})`, stop: false }; // may have landed; order_id makes a resend safe
  }
  const j: any = await r.json().catch(() => null);
  if (!r.ok) {
    const first = (j?.error?.details ?? []).flatMap((d: any) => d?.errors ?? [])[0];
    return { fail: `http ${r.status}${first ? ' ' + codeOf(first) : j?.error?.status ? ' ' + j.error.status : ''}`, stop: r.status !== 429 && r.status < 500 };
  }
  const perRow: (string | null)[] = rows.map(() => null);
  for (const d of j?.partialFailureError?.details ?? []) {
    for (const err of d?.errors ?? []) {
      const idx = (err?.location?.fieldPathElements ?? []).find((f: any) => f?.fieldName === 'conversions')?.index;
      if (Number.isInteger(idx) && idx < perRow.length) perRow[idx] = codeOf(err);
    }
  }
  // A partial failure that could not be tied to a row: keep the unmatched empty results for another try.
  if (j?.partialFailureError && !perRow.some((x) => x !== null)) {
    (j?.results ?? []).forEach((res: any, i: number) => { if (!res || !Object.keys(res).length) perRow[i] = 'UNMATCHED_PARTIAL_FAILURE'; });
  }
  return { perRow };
}

// ----- 3. The run -----
async function main() {
  const prev = (await lastState()) ?? {};
  const ledger: Record<string, Entry> = { ...(prev.ledger ?? {}) };
  const problems: string[] = []; // run-level failures, named
  const failedNow: string[] = []; // conversions that failed for good this run: 'Signup EXPIRED_EVENT'
  const skips: Skips = {};

  // Entries whose event fell out of the PostHog window can never come back: drop them to keep state small.
  for (const [k, e] of Object.entries(ledger)) {
    if (daysSince(e.t) > LOOKBACK_DAYS + 3) {
      if (e.s === 'retry') failedNow.push(`${e.a} ${e.e ?? 'not confirmed'} (left the ${LOOKBACK_DAYS}-day window before it went through)`);
      delete ledger[k];
    }
  }

  let cands: Cand[] = [];
  try { cands = await toCandidates(await readPostHog(), skips); } catch (e) { problems.push(`could not read conversions from PostHog: ${errText(e)}`); }

  const per: Record<string, { found: number; done: number; held: number; todo: number; sent: number; retry: number; failed: number }> = {};
  const stat = (label: string) => (per[label] ??= { found: 0, done: 0, held: 0, todo: 0, sent: 0, retry: 0, failed: 0 });
  const todo: Cand[] = [];
  for (const c of cands) {
    const s = stat(c.label);
    s.found++;
    const e = ledger[c.key];
    if (e?.s === 'sent') s.done++;
    else if (e?.s === 'failed') s.held++; // failed for good earlier: a person decides, never resent automatically
    else { s.todo++; todo.push(c); }
  }
  todo.sort((a, b) => a.eventIso.localeCompare(b.eventIso));
  const batch = todo.slice(0, MAX_UPLOADS_PER_RUN);
  const waiting = todo.length - batch.length;

  const mark = (c: Cand, code: string | null, countsAsAttempt = true) => {
    const before = ledger[c.key];
    const n = (before?.n ?? 0) + (countsAsAttempt ? 1 : 0);
    const base = { t: c.eventIso, a: c.label, d: TODAY };
    if (code === null || ALREADY_THERE.has(code)) { ledger[c.key] = { s: 'sent', n, ...base }; stat(c.label).sent++; return; }
    if (!countsAsAttempt || (TRY_AGAIN.has(code) && n < MAX_ATTEMPTS)) { ledger[c.key] = { s: 'retry', n, e: code, ...base }; stat(c.label).retry++; return; }
    ledger[c.key] = { s: 'failed', n, e: code, ...base };
    stat(c.label).failed++;
    failedNow.push(`${c.label} ${code}${TRY_AGAIN.has(code) ? ` after ${n} tries` : ''}`);
  };

  if (DRY_RUN) {
    const byAction: Record<string, number> = {};
    for (const c of batch) byAction[c.label] = (byAction[c.label] ?? 0) + 1;
    console.log(`[dry-run] ${cands.length} click conversions found; would upload ${batch.length} (${JSON.stringify(byAction)}), ${waiting} waiting for the next run`);
    for (const c of batch.slice(0, 5)) {
      console.log(`[dry-run] would send ${c.label} order_id ${c.key.slice(0, 8)}… at ${googleTime(new Date(c.eventIso))} via ${c.clickType}` +
        `${c.value !== null ? ` value ${c.value} ${c.currency ?? ''}` : ''}${c.emailHash ? ` email hash ${c.emailHash.slice(0, 8)}…` : ''}`);
    }
  } else if (batch.length) {
    // A sign-in or request-level problem stops sending for this run and costs no try: the conversions wait in the
    // ledger as retry with their try count unchanged.
    let token = '', devToken = '';
    try { devToken = env(GOOGLE_ADS_ENV.developerToken); token = await googleToken(); } catch (e) { problems.push(`${errText(e)}; nothing was uploaded, ${batch.length} conversions wait for the next run (not counted as a try)`); }
    if (token) {
      for (let i = 0; i < batch.length; i += CHUNK) {
        const rows = batch.slice(i, i + CHUNK);
        const res = await upload(token, devToken, rows);
        if ('fail' in res && res.stop) {
          const left = batch.slice(i);
          problems.push(`upload stopped: ${res.fail}; ${left.length} conversions wait for the next run (not counted as a try). Check the sign-in, the customer id and GOOGLE_ADS_API_VERSION`);
          for (const c of left) mark(c, 'REQUEST_FAILED', false);
          break;
        }
        if ('fail' in res) {
          problems.push(`upload of ${rows.length} conversions failed: ${res.fail} (temporary, counted as a try)`);
          for (const c of rows) mark(c, 'REQUEST_FAILED');
        } else rows.forEach((c, k) => mark(c, res.perRow[k]));
      }
    }
  }
  // ----- 4. One short message, only when it is worth one -----
  const sum = (f: 'sent' | 'retry' | 'failed' | 'done' | 'held') => Object.values(per).reduce((a, s) => a + s[f], 0);
  const sentBy = Object.entries(per).filter(([, s]) => s.sent).map(([l, s]) => `${l} ${s.sent}`).join(', ');
  const skipText = Object.entries(skips).map(([w, n]) => `${w} ${n}`).join(', ');
  const counts = DRY_RUN
    ? `${batch.length} would be uploaded${waiting ? `, ${waiting} waiting` : ''}, ${sum('done')} already sent`
    : `${sum('sent')} uploaded${sentBy ? ` (${sentBy})` : ''}, ${sum('done')} already sent${sum('retry') ? `, ${sum('retry')} to retry next run` : ''}${waiting ? `, ${waiting} waiting` : ''}`;
  const lines: string[] = [];
  if (problems.length || failedNow.length) {
    lines.push(`Google Ads offline conversions, ${TODAY}: something needs a look.`);
    for (const p of problems) lines.push(`- ${p}`);
    if (failedNow.length) {
      const grouped: Record<string, number> = {};
      for (const f of failedNow) grouped[f] = (grouped[f] ?? 0) + 1;
      lines.push(`- ${failedNow.length} conversion${failedNow.length === 1 ? '' : 's'} failed for good: ${Object.entries(grouped).map(([f, n]) => `${f} x${n}`).join('; ')}. Failed conversions are not resent automatically.`);
    }
    lines.push(`Today: ${counts}${skipText ? `; skipped: ${skipText}` : ''}.`);
  } else if (DAILY_COUNT || DRY_RUN) {
    lines.push(`Google Ads offline conversions, ${TODAY}: ${counts}${skipText ? `; skipped: ${skipText}` : ''}.`);
  }
  if (lines.length) await post(lines.join('\n'));

  // Saved after the post: if the post fails, the next run sends again and Google answers ORDER_ID_ALREADY_IN_USE for
  // anything that already landed, which the ledger then records as sent.
  await saveState({ ledger, lastRun: { date: TODAY, found: cands.length, sent: sum('sent'), retry: sum('retry'), failed: failedNow.length, held: sum('held'), skips, problems: problems.length } });
}

await main();
