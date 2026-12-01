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

// ===== meta-feed-health: did yesterday's conversions reach Meta? =====
// Daily: counts what product analytics (PostHog HogQL) recorded yesterday for each event mapped in meta-conversions,
// reads Meta's own per-event counts for the same day from the dataset stats endpoint (Graph API), and posts one short
// message when an event is missing or far off, with the likely cause. Quiet when everything lines up.
// Schedule: cron "15 10 * * *" (daily, after Meta's stats for yesterday have settled). Guide: ../../references/meta-feed-health.md.
// Read only: one analytics query per event, one or a few Graph API reads, state for "already posted today".

type Conversion = { key: string; event: string; metaEvent: string };
type Activation = { key: string; metaEvent: string; signupEvent: string; steps: string[]; withinDays: number };
// Paste the same two values as in meta-conversions (extra fields there are ignored here).
const CONVERSIONS: Conversion[] = __CONVERSIONS__;
// e.g. [{ key: 'signup', event: 'account_created', metaEvent: 'CompleteRegistration' }, { key: 'purchase', event: 'payment_succeeded', metaEvent: 'Purchase' }]
const ACTIVATION: Activation | null = __ACTIVATION__;
// e.g. { key: 'activated', metaEvent: 'QualifiedSignup', signupEvent: 'account_created', steps: ['onboarding_completed'], withinDays: 7 }, or null
const INTERNAL_EMAIL_DOMAINS: string[] = __TEAM_EMAIL_DOMAINS__; // e.g. ['northwind.example']: left out of the analytics side, as the sender does
const DATASET_ID = '__META_DATASET_ID__'; // the Meta dataset (pixel) id, e.g. '123456789012345'
// A token that can read the dataset (ads_read on the ad account or business that owns it), attached through a
// Connection. A Conversions API token made in Events Manager can usually only send, not read stats.
const META_READ_TOKEN_ENV = '__META_READ_TOKEN_ENV__'; // e.g. 'META_ADS_READ_TOKEN'
const GRAPH_VERSION = 'v24.0';
const POSTHOG_HOST = '__POSTHOG_HOST__'; // e.g. 'https://us.posthog.com'
const POSTHOG_PROJECT_ID = '__POSTHOG_PROJECT_ID__'; // e.g. '12345'
const POSTHOG_KEY_ENV = '__POSTHOG_KEY_ENV__'; // e.g. 'POSTHOG_PERSONAL_API_KEY'
const FBC_PROPS: string[] = __FBC_PROPS__; // as in meta-conversions, e.g. ['fbc']
const FBP_PROPS: string[] = __FBP_PROPS__; // e.g. ['fbp']
const CLICK_ID_PROPS = ['fbclid', '$session_entry_fbclid'];
const PERSON_CLICK_ID_PROP = '$initial_fbclid';
const EMAIL_PROP = 'email';
const PHONE_PROP = ''; // as in meta-conversions: person property with the phone, '' when you do not collect one
// As in meta-conversions: the person property that is true when the person agreed to ad tracking; the sender skips
// everyone else, so they are not counted as sendable here. '' only if the sender uses '' too.
const CONSENT_PROPERTY = '__CONSENT_PROPERTY__';
const UTC_OFFSET_HOURS = 0; // the day compared: 0 = the UTC day, -8 = a Pacific day (Meta stats are hourly, so any offset works)

const MIN_EVENTS = 3; // below this on both sides an event is too small to judge
const LOW_RATIO = 0.5; // Meta under half of what analytics could send: far off
const HIGH_RATIO = 2; // Meta over twice the analytics count: double counting
const MAX_PAGES = 10; // Graph API pages read for one day of stats

// ---------- the day ----------
const OFF = UTC_OFFSET_HOURS * 3600;
const dayStartS = Math.floor((NOW.getTime() / 1000 + OFF) / 86_400) * 86_400 - OFF - 86_400; // yesterday, local midnight
const dayEndS = dayStartS + 86_400;
const DAY = new Date((dayStartS + OFF) * 1000).toISOString().slice(0, 10);
const prev = (await lastState()) ?? {};
if (prev.lastDay === DAY) { console.log(`already checked ${DAY}`); process.exit(0); }

// ---------- analytics ----------
const safeProp = (p: string) => p.replace(/[^\w$.-]/g, '');
const prop = (p: string) => `ifNull(toString(properties['${safeProp(p)}']), '')`;
const pprop = (p: string) => `ifNull(toString(person.properties['${safeProp(p)}']), '')`;
const sqlTime = (s: number) => `toDateTime('${new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ')}', 'UTC')`;
const sqlStr = (s: string) => `'${s.replace(/\\/g, '').replace(/'/g, "''")}'`;
const email = `lower(${pprop(EMAIL_PROP)})`;
const internal = INTERNAL_EMAIL_DOMAINS.length
  ? `(${INTERNAL_EMAIL_DOMAINS.map((d) => `endsWith(${email}, ${sqlStr('@' + d.toLowerCase())}) OR endsWith(${email}, ${sqlStr('.' + d.toLowerCase())})`).join(' OR ')})`
  : '0';
// "Consented": has ad consent (everyone when CONSENT_PROPERTY is ''). "Sendable": consented and carries at least one
// match key (email, phone, a Meta click id or cookie), the sender's own rule. The rest never reach Meta by design.
const consented = CONSENT_PROPERTY ? `(lower(${pprop(CONSENT_PROPERTY)}) IN ('true', '1', 'yes', 'granted'))` : '1';
const keyExprs = [`notEmpty(${pprop(EMAIL_PROP)})`, ...(PHONE_PROP ? [`notEmpty(${pprop(PHONE_PROP)})`] : []),
  ...[...FBC_PROPS, ...FBP_PROPS, ...CLICK_ID_PROPS].map((p) => `notEmpty(${prop(p)})`), `notEmpty(${pprop(PERSON_CLICK_ID_PROP)})`];
const sendable = `(${consented} AND (${keyExprs.join(' OR ')}))`;

async function hogql(sql: string): Promise<any[][]> {
  const key = (process.env[POSTHOG_KEY_ENV] || '').trim();
  if (!key) throw new Error('analytics key not available in this run');
  let last = '';
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`${POSTHOG_HOST}/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql } }), signal: AbortSignal.timeout(120_000),
      });
      if (r.status === 401 || r.status === 403) throw new Error(`analytics auth ${r.status}`);
      const j: any = await r.json().catch(() => null);
      if (r.ok && Array.isArray(j?.results)) return j.results;
      last = `analytics ${r.status}: ${short(j?.error ?? j?.detail ?? 'no results', 120)}`;
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { if (/auth/.test(String(e))) throw e; last = short(String((e as any)?.message ?? e), 120); }
    await sleep(10_000);
  }
  throw new Error(last || 'analytics query failed');
}

type Side = { recorded: number; consented: number; sendable: number };
const analytics: Record<string, Side> = {}; // by Meta event name
const errors: string[] = [];
const add = (m: string, s: Side) => { const a = (analytics[m] ??= { recorded: 0, consented: 0, sendable: 0 }); a.recorded += s.recorded; a.consented += s.consented; a.sendable += s.sendable; };
for (const c of CONVERSIONS) {
  try {
    const [[rec, con, snd]] = await hogql(`SELECT countIf(NOT ${internal}), countIf(NOT ${internal} AND ${consented}), countIf(NOT ${internal} AND ${sendable}) ` +
      `FROM events WHERE event = ${sqlStr(c.event)} AND timestamp >= ${sqlTime(dayStartS)} AND timestamp < ${sqlTime(dayEndS)}`);
    add(c.metaEvent, { recorded: Number(rec) || 0, consented: Number(con) || 0, sendable: Number(snd) || 0 });
  } catch (e) { errors.push(`analytics ${c.key}: ${short(String((e as any)?.message ?? e), 140)}`); }
}
if (ACTIVATION) {
  const a = ACTIVATION;
  const back = sqlTime(dayStartS - (a.withinDays + 1) * 86_400), hi = sqlTime(dayEndS);
  const at = a.steps.length > 1 ? `greatest(${a.steps.map((_, i) => `s${i}.t`).join(', ')})` : 's0.t';
  try {
    const [[rec, con, snd]] = await hogql(`SELECT countIf(NOT su.internal), countIf(NOT su.internal AND su.con), countIf(NOT su.internal AND su.ok) FROM (SELECT person_id AS pid, min(timestamp) AS t0, ` +
      `argMin(${internal}, timestamp) AS internal, argMin(${consented}, timestamp) AS con, argMin(${sendable}, timestamp) AS ok FROM events WHERE event = ${sqlStr(a.signupEvent)} ` +
      `AND timestamp >= ${back} AND timestamp < ${hi} GROUP BY pid) AS su ` +
      a.steps.map((ev, i) => `INNER JOIN (SELECT person_id AS pid, min(timestamp) AS t FROM events WHERE event = ${sqlStr(ev)} AND timestamp >= ${back} ` +
        `AND timestamp < ${hi} GROUP BY pid) AS s${i} ON s${i}.pid = su.pid`).join(' ') +
      ` WHERE ${a.steps.map((_, i) => `s${i}.t >= su.t0`).join(' AND ')} AND ${at} >= ${sqlTime(dayStartS)} AND ${at} < ${hi} AND ${at} < su.t0 + INTERVAL ${Math.round(a.withinDays)} DAY`);
    add(a.metaEvent, { recorded: Number(rec) || 0, consented: Number(con) || 0, sendable: Number(snd) || 0 });
  } catch (e) { errors.push(`analytics ${a.key}: ${short(String((e as any)?.message ?? e), 140)}`); }
}

// ---------- Meta: the dataset's own event counts for the same hours ----------
const meta: Record<string, number> = {};
let metaError = '';
try {
  const token = (process.env[META_READ_TOKEN_ENV] || '').trim();
  if (!token) throw new Error('Meta read token not available in this run');
  let url: string | null = `https://graph.facebook.com/${GRAPH_VERSION}/${DATASET_ID}/stats?aggregation=event&start_time=${dayStartS}&end_time=${dayEndS}`;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const r: Response = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(60_000) });
    const j: any = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(j?.data)) throw new Error(`HTTP ${r.status}${j?.error?.code ? ` code ${j.error.code}` : ''}: ${short(j?.error?.message ?? 'unexpected body', 120)}`);
    for (const bucket of j.data) {
      const t = Date.parse(String(bucket?.start_time ?? '').replace(/\+0000$/, 'Z')) / 1000;
      if (Number.isFinite(t) && (t < dayStartS || t >= dayEndS)) continue; // keep only the day's hours
      for (const x of bucket?.data ?? []) meta[String(x.value)] = (meta[String(x.value)] ?? 0) + (Number(x.count) || 0);
    }
    url = j?.paging?.next && String(j.paging.next).startsWith('https://graph.facebook.com/') ? j.paging.next : null;
    if (url && page === MAX_PAGES - 1) errors.push(`Meta stats: more than ${MAX_PAGES} pages, counts may be low`);
  }
} catch (e) { metaError = cleanModelText(short(String((e as any)?.message ?? e), 200)); }

// ---------- compare ----------
const issues: string[] = [];
const table: string[] = [];
const names = [...new Set([...CONVERSIONS.map((c) => c.metaEvent), ...(ACTIVATION ? [ACTIVATION.metaEvent] : [])])];
for (const m of names) {
  const a = analytics[m];
  if (!a) continue; // the analytics side failed, named in errors
  const got = meta[m] ?? 0;
  const noKey = a.consented - a.sendable;
  table.push(`${m}: analytics ${a.recorded} (${CONSENT_PROPERTY ? `${a.consented} with ad consent, ` : ''}${a.sendable} sendable with a match key), Meta ${metaError ? 'n/a' : got}`);
  if (metaError) continue;
  if (a.sendable >= MIN_EVENTS && got === 0) {
    issues.push(`**${m} missing**: analytics ${a.sendable} sendable, Meta 0. Likely: the sender did not run or failed (expired or wrong token, wrong dataset id), the event is sent under another name, or a test_event_code is still set (test events do not count).`);
  } else if (a.sendable >= MIN_EVENTS && got < a.sendable * LOW_RATIO) {
    issues.push(`**${m} low**: analytics ${a.sendable} sendable, Meta ${got}. Likely: part of the sends failed or are waiting to retry, events reached analytics later than the sender's read window (24 hours by default), or an error in a batch rejected the whole request; check the sender's ledger and messages.`);
  } else if (got >= MIN_EVENTS && got > Math.max(a.recorded, 1) * HIGH_RATIO) {
    issues.push(`**${m} high**: analytics ${a.recorded}, Meta ${got}. Likely: the browser pixel and the server both send it without the same event_id, so Meta counts both, or internal and test traffic reaches the pixel.`);
  }
  if (a.consented >= MIN_EVENTS && noKey > a.consented / 2) issues.push(`**${m} weak match keys**: ${noKey} of ${a.consented}${CONSENT_PROPERTY ? ' with consent' : ''} had no email, phone or Meta click id or cookie, so they cannot be sent.`);
}
const anyAnalytics = Object.values(analytics).some((a) => a.sendable >= MIN_EVENTS);
const allMissing = !metaError && anyAnalytics && names.every((m) => !(meta[m] ?? 0));
console.log(JSON.stringify({ day: DAY, analytics, metaNames: Object.keys(meta).length, metaError: !!metaError, issues: issues.length, errors: errors.length }));

const lines: string[] = [];
if (metaError) lines.push(`**Meta feed check, ${DAY}**: could not read Meta's event counts (${metaError}), so nothing was compared.`);
else if (allMissing) lines.push(`**Meta feed check, ${DAY}**: none of the mapped events reached Meta. Likely the sender is stopped, its token expired, or the dataset id is wrong.`);
else if (issues.length) lines.push(`**Meta feed check, ${DAY}**: ${issues.length} event(s) off.`, ...issues.map((i) => `- ${i}`));
if (lines.length || errors.length) {
  if (!lines.length) lines.push(`**Meta feed check, ${DAY}**: part of the check failed.`);
  for (const e of errors) lines.push(`- ${e}`);
  lines.push('', ...table.map((t) => `- ${t}`), 'Meta counts include browser pixel events with the same name; Meta keeps one when both carry the same event_id.');
  await post(lines.join('\n'));
} else console.log(`all mapped events line up for ${DAY}; no message`);
await saveState({ v: 1, lastDay: DAY, analytics, meta: Object.fromEntries(names.map((m) => [m, meta[m] ?? null])), lastRun: NOW.toISOString() });
