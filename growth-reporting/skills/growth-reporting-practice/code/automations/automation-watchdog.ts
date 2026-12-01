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

// Automation watchdog. Every 30 minutes it reads the Automations in the Rooms listed below through the workspace API
// (their on/off state, schedule and latest runs) and posts one message when something changed: an Automation newly
// fails (with its error line and a link to the run), is paused by the platform or deleted, or has not finished
// successfully within its expected interval. It posts one line when a reported problem clears, and nothing at all when
// nothing changed. It reads only; its one write is the message in its own Room (plus its own state).

// ---- Configuration ----
const WS = '__WORKSPACE_ID__'; // the workspace id, for example 'a1b2c3d4e5f6'
const RUNTIME_CREDENTIAL_ENV = '__RUNTIME_CREDENTIAL_ENV__'; // variable name from `workflow help` (Data APIs)
// Rooms to watch: room id -> the name shown in messages. Example: { 'r00000000001': 'growth-ops', 'r00000000002': 'crm' }
const ROOMS: Record<string, string> = __WATCHED_ROOMS__;
// Link to one run, with {room}, {automation} and {run} filled in. Example:
// 'https://app.acme.example/rooms/{room}/automations/{automation}/runs/{run}'. Leave '' to show the run id instead.
const RUN_URL_TEMPLATE = '__RUN_URL_TEMPLATE__';
// Automation ids never reported (a scratch job, this watchdog's own test copy). Example: ['w00000000001']
const IGNORE: string[] = __IGNORED_AUTOMATION_IDS__;
// Per Automation expected interval in minutes, overriding the one read from its schedule; 0 = never judge it overdue.
// Example: { 'w00000000002': 180 } for a job that runs every 15 minutes but often has nothing to do for hours.
const EXPECTED_MINUTES: Record<string, number> = __EXPECTED_MINUTES_OVERRIDES__;
const GRACE_FACTOR = 1.5; // overdue once the time since the last success exceeds interval x factor + GRACE_MINUTES
const GRACE_MINUTES = 60; // covers slow runs and this watchdog's own 30 minute rhythm
const REPORT_MANUAL_PAUSES = false; // true also reports Automations a person paused (the platform's pauses are always reported)
const REMIND_EVERY_HOURS = 24; // repeat a still failing or still overdue Automation this often; 0 = only once
const DISPLAY_TZ = 'UTC'; // IANA time zone for times in messages, for example 'Europe/Berlin'
const MAX_ROOMS = 25; // Rooms read per run
const MAX_RUN_READS = 150; // run lists read per run (only Automations that ran since the last check are read)
const RUNS_PER_READ = 10;
const MAX_LINES = 30; // lines per message; the rest are counted

const P2 = (process.env.P2_API_BASE || '').replace(/\/$/, '');
const runtimeIdentity = (): string => process.env[RUNTIME_CREDENTIAL_ENV] || '';
const MIN = 60_000;
const H = 60 * MIN;
const T_NOW = NOW.getTime();
const SUCCESS = new Set(['delivered', 'no_action']);
const FAILED = new Set(['failed', 'error', 'guardrail_stopped']);
// The platform's own "the Agent did not run" reasons. These group into one line per Agent, so an Agent outage is one
// line, not twenty. Kept narrow on purpose: an Automation's own "API returned 429" is that Automation's failure.
const UNREACHABLE = /agent couldn'?t be reached|agent could not be reached|usage_exhausted|weekly limit|agent_unreachable|(computer|agent) (is |was )?(unreachable|offline)|computer could not run the script|platform fallback did not start/i;
const PAUSE_REASONS: Record<string, string> = {
  failure_threshold: 'paused by the platform after repeated failures',
  guardrail: 'stopped by a guardrail',
  credit_protection: 'paused by credit protection',
  manual: 'paused by a person',
};

/** One read-only call to the workspace API. Retries 429 and 5xx twice; returns the status and parsed body. */
async function wsGet(path: string): Promise<{ status: number; json: any }> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${P2}/workspaces/${WS}${path}`, {
      headers: { Authorization: 'Bearer ' + runtimeIdentity() },
      signal: AbortSignal.timeout(30_000),
    });
    if ((r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
    let json: any = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  }
}

// ---- Small pure helpers ----
const ms = (v: unknown): number => { const n = typeof v === 'number' ? v : Date.parse(String(v ?? '')); return Number.isFinite(n) ? n : NaN; };
const fmt = (t: number) => Number.isFinite(t)
  ? new Intl.DateTimeFormat('en-US', { timeZone: DISPLAY_TZ, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)) + ' ' + DISPLAY_TZ
  : 'unknown time';
const span = (d: number) => d >= 48 * H ? `${Math.round(d / (24 * H))} days` : d >= H ? `${Math.round((d / H) * 10) / 10} h` : `${Math.max(1, Math.round(d / MIN))} min`;
/** An error line fit for a message: first line, no emails, no long numbers, no query strings, nobody tagged. */
const errorLine = (s: unknown) => short(String(s ?? '').split('\n')[0]
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/\d{6,}/g, '[number]')
  .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1').replace(/[@`]/g, ''), 200);
const runRef = (room: string, wf: string, run: string) => RUN_URL_TEMPLATE.includes('{run}')
  ? `[run](${RUN_URL_TEMPLATE.replace('{room}', room).replace('{automation}', wf).replace('{run}', run)})`
  : `run ${run}`;

const DOW_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MON_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** One cron field as a set of numbers, or null for '*'. */
function cronField(spec: string, lo: number, hi: number, names: string[] = [], base = 0): Set<number> | null {
  if (spec === '*' || spec === '?') return null;
  const val = (x: string) => { const i = names.indexOf(x.toLowerCase()); return i >= 0 ? i + base : Number(x); };
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const [range, stepS] = part.split('/');
    const step = stepS ? Number(stepS) : 1;
    let a = lo, b = hi;
    if (range !== '*') { const [x, y] = range.split('-'); a = val(x); b = y !== undefined ? val(y) : stepS ? hi : a; }
    if (![a, b, step].every(Number.isFinite) || step < 1) return new Set();
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}
/** The longest normal gap between two runs of a 5 field cron expression, in ms (null when it cannot be read).
 *  Walks 15 days (400 when day of month or month is restricted); the time zone does not change the gaps. */
function cronGapMs(expr: string): number | null {
  const f = String(expr || '').trim().split(/\s+/);
  if (f.length !== 5) return null;
  const mins = cronField(f[0], 0, 59), hrs = cronField(f[1], 0, 23);
  const dom = cronField(f[2], 1, 31), mon = cronField(f[3], 1, 12, MON_NAMES, 1);
  const dowRaw = cronField(f[4], 0, 7, DOW_NAMES);
  const dow = dowRaw ? new Set([...dowRaw].map((d) => d % 7)) : null;
  const dayMinutes: number[] = [];
  for (let h = 0; h < 24; h++) if (!hrs || hrs.has(h)) for (let m = 0; m < 60; m++) if (!mins || mins.has(m)) dayMinutes.push(h * 60 + m);
  if (!dayMinutes.length) return null;
  const days = dom || mon ? 400 : 15;
  const anchor = Date.UTC(2025, 0, 1);
  let prev = -1, maxGap = 0, fires = 0;
  for (let d = 0; d < days; d++) {
    const date = new Date(anchor + d * 24 * H);
    if (mon && !mon.has(date.getUTCMonth() + 1)) continue;
    const domOk = dom ? dom.has(date.getUTCDate()) : null, dowOk = dow ? dow.has(date.getUTCDay()) : null;
    if (!(domOk === null && dowOk === null ? true : domOk === null ? dowOk : dowOk === null ? domOk : domOk || dowOk)) continue;
    for (const m of dayMinutes) { const t = d * 1440 + m; if (prev >= 0) maxGap = Math.max(maxGap, t - prev); prev = t; fires++; }
  }
  return fires >= 2 ? maxGap * MIN : null;
}
/** Expected interval of an Automation in ms, or null when it is started by events (webhook, record change, by hand). */
function expectedMs(wf: any): number | null {
  if (wf.id in EXPECTED_MINUTES) return EXPECTED_MINUTES[wf.id] > 0 ? EXPECTED_MINUTES[wf.id] * MIN : null;
  const s = wf.schedule;
  if (s?.kind === 'every') return num(s.everyMs);
  if (s?.kind === 'cron') return cronGapMs(s.expr);
  return null;
}

// ---- State ----
type Seen = { name: string; room: string; enabled: boolean; lastRunAt: number; lastSuccessAt: number; latest: { id: string; outcome: string; at: number; reason: string } | null; enabledSince: number };
type Incident = { since: number; alertedAt: number; run?: string };
type Kind = 'failing' | 'paused' | 'overdue';
const prev = await lastState();
const seen: Record<string, Seen> = prev?.seen ?? {};
const open: Record<string, Partial<Record<Kind, Incident>>> = prev?.open ?? {};
const roomsDown: Record<string, Incident> = prev?.roomsDown ?? {};
const seenFailed = new Set<string>(prev?.seenFailed ?? []);

// ---- Read the Rooms' Automations ----
const lines: string[] = [];
let newProblems = 0;
const overdueLines: string[] = []; // listed after failures, pauses and deletions, which matter more
const recoveries: string[] = [];
const notes: string[] = [];
const current: Record<string, any> = {};
const readRooms = new Set<string>();
const nextRoomsDown: Record<string, Incident> = {};
const roomIds = Object.keys(ROOMS).slice(0, MAX_ROOMS);
for (const room of roomIds) {
  let why = '';
  try {
    const r = await wsGet(`/rooms/${room}/workflows`);
    if (r.status === 200 && Array.isArray(r.json?.workflows)) {
      readRooms.add(room);
      for (const wf of r.json.workflows) if (wf?.id && !IGNORE.includes(wf.id) && !wf.archivedAt) current[wf.id] = wf;
    } else why = `HTTP ${r.status}`;
  } catch (e) { why = short((e as any)?.message ?? e, 80); }
  if (!why) { if (roomsDown[room]) recoveries.push(`Recovered: Room #${ROOMS[room]} can be read again.`); continue; }
  nextRoomsDown[room] = roomsDown[room] ?? { since: T_NOW, alertedAt: T_NOW };
  if (!roomsDown[room]) { newProblems++; lines.push(`- Room **#${ROOMS[room]}** could not be read (${why}). Is the Agent running this watchdog still a member?`); }
  console.error(`room ${ROOMS[room]}: ${why}`);
}
if (!readRooms.size) throw new Error(`no watched Room could be read (${Object.keys(nextRoomsDown).length} tried); nothing judged, state kept`);

// Run lists only for Automations that ran since the last check (or are new to the watchdog and switched on), most
// recent first. Everything else is judged from what the last check learned.
const toRead = Object.values(current)
  .filter((wf) => (seen[wf.id] || wf.enabled !== false) && Number.isFinite(ms(wf.lastRunAt)) && !(ms(wf.lastRunAt) <= (seen[wf.id]?.lastRunAt ?? -Infinity)))
  .sort((a, b) => ms(b.lastRunAt) - ms(a.lastRunAt));
const deferred = Math.max(0, toRead.length - MAX_RUN_READS);
const runsOf: Record<string, any[]> = {};
const runErrors: string[] = [];
await pool(toRead.slice(0, MAX_RUN_READS), 4, async (wf) => {
  try {
    const r = await wsGet(`/rooms/${wf.roomId}/workflows/${wf.id}/runs?limit=${RUNS_PER_READ}`);
    if (r.status === 200 && Array.isArray(r.json?.runs)) runsOf[wf.id] = r.json.runs;
    else runErrors.push(`${short(wf.name, 40)} (HTTP ${r.status})`);
  } catch (e) { runErrors.push(`${short(wf.name, 40)} (${short((e as any)?.message ?? e, 60)})`); }
});

// Agent display names, read only for Rooms where an Agent could not be reached.
const agentNames: Record<string, string> = {};
async function agentName(room: string, id: string): Promise<string> {
  if (!(id in agentNames)) {
    try {
      const r = await wsGet(`/rooms/${room}/members`);
      for (const m of r.json?.members ?? []) if (m.memberType === 'agent' && m.agentDefId) agentNames[m.agentDefId] = m.displayName || m.agentDefId;
    } catch { /* the id is shown instead */ }
    agentNames[id] ??= id;
  }
  return agentNames[id];
}

// ---- Judge each Automation ----
const nextSeen: Record<string, Seen> = {};
const nextOpen: Record<string, Partial<Record<Kind, Incident>>> = {};
const unreachable: Record<string, { room: string; names: string[] }> = {};
const remind = (inc: Incident) => REMIND_EVERY_HOURS > 0 && T_NOW - inc.alertedAt >= REMIND_EVERY_HOURS * H;

for (const wf of Object.values(current)) {
  const old = seen[wf.id];
  const label = `**${short(wf.name, 80)}** in #${ROOMS[wf.roomId] ?? wf.roomId}`;
  const was = open[wf.id] ?? {};
  const cur: Partial<Record<Kind, Incident>> = {};
  const runs = runsOf[wf.id];
  const runsKnown = !!runs || !toRead.includes(wf);
  const s: Seen = {
    name: wf.name, room: wf.roomId, enabled: wf.enabled !== false,
    lastRunAt: runsKnown ? ms(wf.lastRunAt) : old?.lastRunAt ?? NaN,
    lastSuccessAt: old?.lastSuccessAt ?? NaN, latest: old?.latest ?? null,
    enabledSince: wf.enabled === false ? NaN : old && old.enabled ? old.enabledSince : old ? T_NOW : ms(wf.createdAt),
  };
  let oldestRead = NaN;
  if (runs) {
    const done = runs.map((r: any) => ({ id: String(r.id), outcome: String(r.outcome), at: ms(r.createdAt), reason: String(r.failureReason || r.error || '') }))
      .filter((r) => Number.isFinite(r.at) && (SUCCESS.has(r.outcome) || FAILED.has(r.outcome))).sort((a, b) => b.at - a.at);
    const ok = done.find((r) => SUCCESS.has(r.outcome));
    if (ok && !(ok.at <= s.lastSuccessAt)) s.lastSuccessAt = ok.at;
    if (done[0]) s.latest = { ...done[0], reason: errorLine(done[0].reason) };
    if (runs.length >= RUNS_PER_READ) oldestRead = Math.min(...runs.map((r: any) => ms(r.createdAt)).filter(Number.isFinite));
    // A failure that already cleared between two checks: one line, once (not on the first run, which has no baseline).
    const latestOk = !!s.latest && SUCCESS.has(s.latest.outcome);
    for (const r of done) {
      if (!FAILED.has(r.outcome) || seenFailed.has(r.id)) continue;
      seenFailed.add(r.id);
      if (prev && latestOk && r.at > T_NOW - 2 * H && !was.failing) {
        lines.push(`- ${label} failed at ${fmt(r.at)}, then succeeded again: \`${errorLine(r.reason) || r.outcome}\` (${runRef(wf.roomId, wf.id, r.id)})`);
        newProblems++;
      }
    }
  }
  nextSeen[wf.id] = s;

  // Failing: the latest finished run failed. Not judged while its newest runs could not be read, and not for an
  // Automation that was already switched off when first seen (its last failure is old news).
  if (!runsKnown) { if (was.failing) cur.failing = was.failing; }
  else if (s.latest && FAILED.has(s.latest.outcome) && (s.enabled || (!!old && !!runs) || !!was.failing)) {
    const reason = s.latest.reason || s.latest.outcome;
    if (!was.failing) {
      cur.failing = { since: s.latest.at, alertedAt: T_NOW, run: s.latest.id };
      newProblems++;
      if (UNREACHABLE.test(reason) && wf.agentDefId) {
        (unreachable[wf.agentDefId] ??= { room: wf.roomId, names: [] }).names.push(short(wf.name, 50));
      } else {
        const streak = num(wf.consecutiveFailures) ?? 0;
        lines.push(`- ${label} failed at ${fmt(s.latest.at)}${streak > 1 ? ` (${streak} in a row)` : ''}: \`${reason}\` (${runRef(wf.roomId, wf.id, s.latest.id)})`);
      }
    } else if (remind(was.failing)) {
      cur.failing = { ...was.failing, alertedAt: T_NOW };
      lines.push(`- Still failing: ${label} since ${fmt(was.failing.since)}. Latest: \`${reason}\` (${runRef(wf.roomId, wf.id, s.latest.id)})`);
    } else cur.failing = was.failing;
  } else if (was.failing && s.latest) {
    recoveries.push(`Recovered: ${label} finished successfully at ${fmt(s.latest.at)}.`);
  }

  // Paused: reported when it changes from on to off (a pause that was already there on the first run is the baseline).
  const pauseReason = String(wf.disabledReason || '');
  if (!s.enabled) {
    const reportable = pauseReason !== 'manual' || REPORT_MANUAL_PAUSES;
    if (was.paused) cur.paused = was.paused;
    else if (old?.enabled && reportable) {
      const at = ms(wf.disabledAt);
      cur.paused = { since: Number.isFinite(at) ? at : T_NOW, alertedAt: T_NOW };
      newProblems++;
      const last = Number.isFinite(s.lastSuccessAt) ? ` Last success ${fmt(s.lastSuccessAt)}.` : '';
      const fail = wf.lastFailureReason && pauseReason !== 'manual' ? ` Last error: \`${errorLine(wf.lastFailureReason)}\`` : '';
      const how = PAUSE_REASONS[pauseReason] ?? (pauseReason ? `paused (${pauseReason})` : 'switched off (no reason recorded)');
      lines.push(`- ${label} was ${how}${Number.isFinite(at) ? ` at ${fmt(at)}` : ''}.${last}${fail}`);
    }
  } else if (was.paused) recoveries.push(`Recovered: ${label} is switched on again.`);

  // Overdue: switched on, scheduled, not already reported as failing, and no success for longer than allowed.
  const gap = expectedMs(wf);
  if (s.enabled && gap && !cur.failing && runsKnown) {
    const allowed = gap * GRACE_FACTOR + GRACE_MINUTES * MIN;
    const ref = Math.max(...[s.lastSuccessAt, s.enabledSince, Number.isFinite(s.lastSuccessAt) ? NaN : oldestRead].filter(Number.isFinite));
    if (Number.isFinite(ref) && T_NOW - ref > allowed) {
      const what = Number.isFinite(s.lastSuccessAt) ? `has not finished successfully for ${span(T_NOW - s.lastSuccessAt)}` : `has no successful run since ${fmt(ref)}`;
      const latest = s.latest && !SUCCESS.has(s.latest.outcome) ? ` Latest run: ${s.latest.outcome} at ${fmt(s.latest.at)}.` : '';
      const tail = `(expected every ${span(gap)}, flagged after ${span(allowed)}).${latest}`;
      if (!was.overdue) { cur.overdue = { since: ref, alertedAt: T_NOW }; newProblems++; overdueLines.push(`- ${label} ${what} ${tail}`); }
      else if (remind(was.overdue)) { cur.overdue = { ...was.overdue, alertedAt: T_NOW }; overdueLines.push(`- Still overdue: ${label} ${what} ${tail}`); }
      else cur.overdue = was.overdue;
    } else if (was.overdue) recoveries.push(`Recovered: ${label} finished successfully${Number.isFinite(s.lastSuccessAt) ? ` at ${fmt(s.lastSuccessAt)}` : ''}.`);
  } else if (was.overdue && !cur.failing && !runsKnown) cur.overdue = was.overdue;
  if (Object.keys(cur).length) nextOpen[wf.id] = cur;
}

// One line per Agent that could not run its Automations, instead of one per Automation.
for (const [agent, g] of Object.entries(unreachable)) {
  const names = g.names.slice(0, 6).join(', ') + (g.names.length > 6 ? ` and ${g.names.length - 6} more` : '');
  lines.push(`- Agent **${await agentName(g.room, agent)}** could not be reached, so ${g.names.length} Automation${g.names.length > 1 ? 's' : ''} failed: ${names}.`);
}

// Gone: known last time, in a Room that was read now, and no longer listed (deleted or archived).
for (const [id, old] of Object.entries(seen)) {
  if (current[id] || !readRooms.has(old.room) || !(old.room in ROOMS) || IGNORE.includes(id)) continue;
  newProblems++;
  lines.push(`- **${short(old.name, 80)}** in #${ROOMS[old.room]} was deleted or archived. If that was on purpose, nothing to do.`);
}
// Automations in a Room that could not be read this time keep their last record.
for (const [id, old] of Object.entries(seen)) if (!current[id] && !readRooms.has(old.room) && old.room in ROOMS) { nextSeen[id] = old; if (open[id]) nextOpen[id] = open[id]; }

// ---- Post (only when something changed), then save ----
const watched = Object.keys(current).length;
if (runErrors.length) notes.push(`Run history not read for ${runErrors.length} Automation${runErrors.length > 1 ? 's' : ''}: ${runErrors.slice(0, 3).join('; ')}${runErrors.length > 3 ? '; ...' : ''}. Judged next time.`);
if (deferred) notes.push(`${deferred} Automations over the per run read cap are checked next time.`);
console.log(JSON.stringify({ rooms: roomIds.length, roomsRead: readRooms.size, watched, runReads: Object.keys(runsOf).length, runErrors: runErrors.length, deferred, newProblems, lines: lines.length + overdueLines.length, recoveries: recoveries.length, open: Object.keys(nextOpen).length }));

const body = [...lines, ...overdueLines, ...recoveries.map((r) => '- ' + r)];
if (body.length) {
  const counts = [newProblems ? `${newProblems} new problem${newProblems === 1 ? '' : 's'}` : '', recoveries.length ? `${recoveries.length} recovered` : ''].filter(Boolean).join(', ') || 'reminders';
  const head = `**Automation watchdog**: ${counts} (${watched} Automations in ${readRooms.size} Rooms)`;
  const shown = body.slice(0, MAX_LINES);
  if (body.length > MAX_LINES) shown.push(`- and ${body.length - MAX_LINES} more.`);
  await post([head, '', ...shown, ...(notes.length ? ['', ...notes.map((n) => '_' + n + '_')] : [])].join('\n'));
} else if (notes.length) console.log(notes.join('\n'));

await saveState({
  checkedAt: NOW.toISOString(), seen: nextSeen, open: nextOpen, roomsDown: nextRoomsDown,
  seenFailed: [...seenFailed].slice(-1500),
});
