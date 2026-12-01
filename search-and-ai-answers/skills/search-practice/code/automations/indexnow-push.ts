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

// ===== IndexNow push =====
// Runs daily. Reads each site's sitemaps, compares every URL's <lastmod> with the last run, and submits the URLs that
// are new, changed or gone to IndexNow, the one endpoint shared by Bing, Yandex, Seznam, Naver and other engines, so
// they recrawl within a day. The first run per host only records a baseline. One message, and only when something was
// submitted, a host failed or changed URLs were held back. The single external write is the IndexNow submission; with
// DRY_RUN it is only logged.

type Site = { host: string; sitemaps: string[] };
// The hosts to push and their sitemaps (a sitemap index is followed). IndexNow takes URLs of one host per request, so
// list each subdomain as its own site, e.g. [{ host: 'acme.example', sitemaps: ['https://acme.example/sitemap.xml'] },
// { host: 'docs.acme.example', sitemaps: ['https://docs.acme.example/sitemap.xml'] }]
const SITES: Site[] = __SITES__;
// Name of the environment variable (a workspace secret) that holds the IndexNow key, e.g. 'INDEXNOW_KEY'. The key itself
// is never written in this file.
const INDEXNOW_KEY_ENV = '__INDEXNOW_KEY_ENV__';
// Where each site serves the key file; it must contain exactly the key. {host} and {key} are filled in. Keep the key file
// at the root of each host (the IndexNow default below): a key file under a path only covers URLs under that same path
// (a key at https://{host}/docs/{key}.txt is valid for /docs/... URLs only), so engines reject every other URL of the host.
const KEY_FILE_URL = 'https://{host}/{key}.txt';

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/IndexNow';
const MAX_PER_REQUEST = 10_000; // the protocol's limit per submission
const MAX_URLS_PER_RUN = 5_000; // per host; the rest wait in state for the next run, oldest first
const MAX_PENDING = 20_000; // per host; when more are waiting, the oldest waiting URLs are dropped (the newest are kept)
const MAX_SITEMAP_FILES = 25; // per host, sitemap index children included
const MAX_URLS_PER_SITE = 50_000; // keeps the saved state small; a bigger sitemap stops that host with a note
// A sitemap that suddenly loses this share of its URLs (and at least REMOVAL_GUARD_MIN) is treated as a broken build,
// not a mass deletion: nothing is submitted for that host and its state is kept. When the same URLs stay gone for
// REMOVAL_ACCEPT_RUNS runs in a row, the removal is taken as deliberate and submitted.
const REMOVAL_GUARD_SHARE = 0.3;
const REMOVAL_GUARD_MIN = 50;
const REMOVAL_ACCEPT_RUNS = 3;
// Some sitemaps stamp every URL with the build time, so every deploy "changes" every page. When more than
// STAMP_CHANGED_SHARE of the known URLs changed (and at least STAMP_MIN) and STAMP_SAME_SHARE of them carry one and the
// same lastmod, the changed URLs are held back (not submitted) and the message says why; new and removed URLs still go.
const STAMP_CHANGED_SHARE = 0.5;
const STAMP_SAME_SHARE = 0.8;
const STAMP_MIN = 20;
const EXAMPLES = 5; // example URLs per host in the message
const USER_AGENT = 'IndexNowPush/1.0';

// removalGuard: the removed set the guard last held back (count and fingerprint) and how many runs in a row saw it.
type HostState = {
  lastmod: Record<string, string>; baselineAt: string; lastPushAt?: string; pending?: string[];
  removalGuard?: { count: number; fingerprint: string; runs: number; since: string };
};
type Saved = { hosts: Record<string, HostState> };
type Outcome = {
  host: string;
  kind: 'baseline' | 'unchanged' | 'submitted' | 'failed';
  total: number; added: number; changed: number; removed: number; carried: number; sent: number; waiting: number;
  held: number; // changed URLs held back because the sitemap looks build-stamped
  examples: string[];
  note?: string;
};
const emptyOutcome = (host: string): Outcome => ({ host, kind: 'failed', total: 0, added: 0, changed: 0, removed: 0, carried: 0, sent: 0, waiting: 0, held: 0, examples: [] });

/** A short fingerprint of a URL set (FNV-1a over the sorted URLs), so the state need not keep the whole set. */
function fingerprint(urls: string[]): string {
  let h = 0x811c9dc5;
  const s = [...urls].sort().join('\n');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${urls.length}:${h.toString(16)}`;
}

// ---------- reading ----------

async function fetchText(url: string): Promise<{ ok: boolean; status: number; body: string }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      return { ok: r.ok, status: r.status, body: await r.text() };
    } catch (e) {
      if (attempt === 2) return { ok: false, status: 0, body: String((e as any)?.message ?? e).slice(0, 120) };
      await sleep(2000 * (attempt + 1));
    }
  }
  return { ok: false, status: 0, body: '' };
}

const xmlText = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (block: string, name: string) => { const m = block.match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`)); return m ? xmlText(m[1]) : ''; };

/** All URLs and their lastmod ('' when the sitemap gives none) across a site's sitemaps. Throws on any unreadable file,
 *  because a partial read would look like mass removal. */
async function readSitemaps(site: Site): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const queue = [...site.sitemaps];
  const seen = new Set<string>();
  while (queue.length) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    if (seen.size >= MAX_SITEMAP_FILES) throw new Error(`more than ${MAX_SITEMAP_FILES} sitemap files, raise MAX_SITEMAP_FILES`);
    seen.add(url);
    const r = await fetchText(url);
    if (!r.ok) throw new Error(`sitemap unreadable (${short(url, 80)}, HTTP ${r.status || r.body || 'error'})`);
    if (/<sitemapindex[\s>]/.test(r.body)) {
      for (const m of r.body.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)) { const loc = tag(m[1], 'loc'); if (loc) queue.push(loc); }
      continue;
    }
    if (!/<urlset[\s>]/.test(r.body)) throw new Error(`not a sitemap (${short(url, 80)}); gzipped sitemaps are not read`);
    for (const m of r.body.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = tag(m[1], 'loc');
      if (loc) out[loc] = tag(m[1], 'lastmod');
    }
    if (Object.keys(out).length > MAX_URLS_PER_SITE) throw new Error(`more than ${MAX_URLS_PER_SITE} URLs, raise MAX_URLS_PER_SITE`);
  }
  if (!Object.keys(out).length) throw new Error('sitemap has no URLs');
  return out;
}

const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };

// ---------- the one external write ----------

const REJECTED: Record<number, string> = {
  400: 'bad request', 403: 'key not valid (key file missing or different)', 422: 'URLs do not belong to the host',
  429: 'too many requests',
};

/** Submits urls for one host in chunks. With DRY_RUN nothing is sent; the request it would make is logged instead. */
async function submit(host: string, key: string, keyLocation: string, urls: string[]): Promise<void> {
  for (let i = 0; i < urls.length; i += MAX_PER_REQUEST) {
    const urlList = urls.slice(i, i + MAX_PER_REQUEST);
    if (DRY_RUN) {
      console.log(`[dry-run] not submitted: POST ${INDEXNOW_ENDPOINT} host=${host} keyLocation=${keyLocation.replace(key, '<key>')} urls=${urlList.length}`);
      continue;
    }
    let status = 0;
    let body = '';
    try {
      const r = await fetch(INDEXNOW_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'User-Agent': USER_AGENT },
        body: JSON.stringify({ host, key, keyLocation, urlList }),
        signal: AbortSignal.timeout(60_000),
      });
      status = r.status;
      body = await r.text().catch(() => '');
    } catch (e) { body = String((e as any)?.message ?? e); }
    // 200 is accepted, 202 is accepted while the engine still checks the key file.
    if (status !== 200 && status !== 202) {
      const sentBefore = i ? `, ${i} URLs in earlier requests were accepted` : '';
      throw new Error(`IndexNow HTTP ${status || 'error'}${REJECTED[status] ? ` (${REJECTED[status]})` : ''} ${short(body, 120)}${sentBefore}`.trim());
    }
  }
}

// ---------- one host ----------

async function runSite(site: Site, prev: HostState | undefined, key: string | undefined): Promise<{ outcome: Outcome; next?: HostState }> {
  const host = site.host.toLowerCase();
  const o = emptyOutcome(host);
  let now: Record<string, string>;
  try { now = await readSitemaps(site); } catch (e) { o.note = `${String((e as any)?.message ?? e)}; nothing submitted, state kept`; return { outcome: o }; }
  // IndexNow rejects a request holding another host's URLs, so those are left out.
  const offHost = Object.keys(now).filter((u) => hostOf(u) !== host);
  for (const u of offHost) delete now[u];
  o.total = Object.keys(now).length;
  if (offHost.length && !o.total) {
    // Usually www against the bare domain: recording an empty baseline would hide every later change.
    o.note = `all ${offHost.length} sitemap URLs are on another host (${[...new Set(offHost.map(hostOf))].slice(0, 2).join(', ') || 'unreadable'}), none on ${host}; set the host in SITES to the one the sitemap uses; nothing submitted, state kept`;
    return { outcome: o };
  }
  const notes: string[] = offHost.length ? [`${offHost.length} URLs on other hosts skipped`] : [];

  if (!prev) {
    o.kind = 'baseline';
    o.note = [`baseline of ${o.total} URLs recorded, nothing submitted`, ...notes].join('; ');
    return { outcome: o, next: { lastmod: now, baselineAt: NOW.toISOString() } };
  }

  const known = Object.keys(prev.lastmod).length;
  const added = Object.keys(now).filter((u) => !(u in prev.lastmod));
  const changed = Object.keys(now).filter((u) => u in prev.lastmod && now[u] && now[u] !== prev.lastmod[u]);
  const removed = Object.keys(prev.lastmod).filter((u) => !(u in now));
  Object.assign(o, { added: added.length, changed: changed.length, removed: removed.length, carried: prev.pending?.length ?? 0 });
  // The guard state lives only while the same removal is being held back; any other run clears it.
  const { removalGuard: lastGuard, ...base } = prev;
  if (removed.length >= Math.max(REMOVAL_GUARD_MIN, known * REMOVAL_GUARD_SHARE)) {
    const fp = fingerprint(removed);
    const runs = lastGuard?.fingerprint === fp ? lastGuard.runs + 1 : 1;
    if (runs < REMOVAL_ACCEPT_RUNS) {
      o.note = `${removed.length} of ${known} URLs left the sitemap at once, looks like a broken build; nothing submitted, state kept ` +
        `(run ${runs} of ${REMOVAL_ACCEPT_RUNS}: if the same URLs are still gone ${REMOVAL_ACCEPT_RUNS - runs === 1 ? 'next run' : `for ${REMOVAL_ACCEPT_RUNS - runs} more runs`}, the removal is taken as deliberate and submitted)`;
      return { outcome: o, next: { ...base, removalGuard: { count: removed.length, fingerprint: fp, runs, since: runs > 1 && lastGuard ? lastGuard.since : TODAY } } };
    }
    notes.push(`${removed.length} removed URLs accepted as a deliberate removal after ${runs} runs in a row (held back since ${lastGuard?.since ?? TODAY})`);
  }

  // A sitemap that stamps every URL with the build time makes every page look changed on each deploy.
  let sendChanged = changed;
  if (changed.length >= STAMP_MIN && changed.length > known * STAMP_CHANGED_SHARE) {
    const counts = new Map<string, number>();
    for (const u of changed) counts.set(now[u], (counts.get(now[u]) ?? 0) + 1);
    const [stamp, n] = [...counts].sort((x, y) => y[1] - x[1])[0];
    if (n >= changed.length * STAMP_SAME_SHARE) {
      o.held = changed.length;
      sendChanged = [];
      notes.push(`${changed.length} changed URLs held back and not submitted: ${n} of them carry the same lastmod (${short(stamp, 30)}), which looks like a build time stamp, not real edits; new and removed URLs still go. Give each page its real last-edit date in the sitemap`);
    }
  }

  // Oldest first: URLs waiting from earlier runs, then this run's new, changed and removed URLs.
  const all = [...new Set([...(prev.pending ?? []), ...added, ...sendChanged, ...removed])];
  if (!all.length) { o.kind = 'unchanged'; o.note = notes.join('; ') || undefined; return { outcome: o, next: { ...base, lastmod: now, pending: [] } }; }

  const batch = all.slice(0, MAX_URLS_PER_RUN);
  let rest = all.slice(MAX_URLS_PER_RUN);
  if (rest.length > MAX_PENDING) {
    notes.push(`${rest.length - MAX_PENDING} of the oldest waiting URLs dropped (more than ${MAX_PENDING} waiting)`);
    rest = rest.slice(rest.length - MAX_PENDING); // keep the newest
  }
  if (!key) { o.note = `no IndexNow key in the environment variable ${INDEXNOW_KEY_ENV}; ${all.length} URLs not submitted, state kept`; return { outcome: o }; }
  const keyLocation = KEY_FILE_URL.replace('{host}', host).replace('{key}', key);
  // Engines fetch the key file to prove the site owns the key; without it every submission is rejected.
  const kf = await fetchText(keyLocation);
  if (!kf.ok || kf.body.trim() !== key) {
    o.note = `key file not live at the key location (HTTP ${kf.status || 'error'}${kf.ok ? ', wrong content' : ''}); ${all.length} URLs not submitted, state kept so they go once it is fixed`;
    return { outcome: o };
  }
  try { await submit(host, key, keyLocation, batch); } catch (e) {
    o.note = `${String((e as any)?.message ?? e)}; state kept, the next run retries`;
    return { outcome: o };
  }
  o.kind = 'submitted';
  o.sent = batch.length;
  o.waiting = rest.length;
  // Examples favour new, then changed, then removed pages, so the message shows a bit of each.
  o.examples = [...new Set([...added.slice(0, 2), ...sendChanged.slice(0, 2), ...removed.slice(0, 1), ...batch])].filter((u) => batch.includes(u)).slice(0, EXAMPLES);
  o.note = notes.join('; ') || undefined;
  return { outcome: o, next: { ...base, lastmod: now, lastPushAt: NOW.toISOString(), pending: rest } };
}

// ---------- run ----------

const prev = (await lastState()) as Saved | null;
// Hosts no longer in SITES are dropped from the state, so it does not grow with every host ever listed.
const configured = new Set(SITES.map((s) => s.host.toLowerCase()));
const next: Saved = { hosts: Object.fromEntries(Object.entries(prev?.hosts ?? {}).filter(([h]) => configured.has(h))) };
const key = (process.env[INDEXNOW_KEY_ENV] ?? '').trim() || undefined;
const outcomes: Outcome[] = [];

for (const site of SITES) {
  const host = site.host.toLowerCase();
  let r: { outcome: Outcome; next?: HostState };
  try { r = await runSite(site, prev?.hosts?.[host], key); } catch (e) {
    r = { outcome: { ...emptyOutcome(host), note: `unexpected error: ${short((e as any)?.message ?? e, 160)}` } };
  }
  if (r.next) next.hosts[host] = r.next; // a failed host keeps last run's state, so its changes are found again next time
  outcomes.push(r.outcome);
  const o = r.outcome;
  console.log(`${host}: ${o.kind}, ${o.total} URLs, new ${o.added}, changed ${o.changed}, removed ${o.removed}, carried ${o.carried}, sent ${o.sent}, waiting ${o.waiting}, held ${o.held}${o.note ? `; ${o.note}` : ''}`);
}

const submitted = outcomes.filter((o) => o.kind === 'submitted');
const failed = outcomes.filter((o) => o.kind === 'failed');
const heldOnly = outcomes.filter((o) => o.kind === 'unchanged' && o.held); // nothing to send, but the sitemap needs a fix
if (submitted.length || failed.length || heldOnly.length) {
  const sent = submitted.reduce((n, o) => n + o.sent, 0);
  const verb = DRY_RUN ? 'would submit' : 'submitted';
  const head = `**IndexNow, ${TODAY}:** ${sent ? `${verb} ${sent} URLs on ${submitted.length} host${submitted.length > 1 ? 's' : ''}` : 'nothing submitted'}` +
    (failed.length ? `, ${failed.length} host${failed.length > 1 ? 's' : ''} failed` : '');
  const lines = [head, ''];
  for (const o of submitted) {
    const parts = [`new ${o.added}`, `changed ${o.changed}`, `removed ${o.removed}`];
    if (o.carried) parts.push(`carried over ${o.carried}`);
    lines.push(`- **${o.host}**: ${o.sent} ${DRY_RUN ? 'to send' : 'sent'} (${parts.join(', ')})${o.waiting ? `, ${o.waiting} waiting for the next run` : ''}${o.note ? `; ${o.note}` : ''}`);
    for (const u of o.examples) lines.push(`  - ${u}`);
  }
  for (const o of heldOnly) lines.push(`- **${o.host}**: nothing to send; ${o.note}`);
  for (const o of failed) lines.push(`- **${o.host}**: failed, ${o.note ?? 'unknown error'}`);
  await post(lines.join('\n'));
}
await saveState(next as unknown as Record<string, unknown>);
