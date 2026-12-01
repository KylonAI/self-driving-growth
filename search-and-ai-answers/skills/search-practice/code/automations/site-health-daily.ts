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

// ===== Site health daily: one morning check of the website that posts only when something is broken. =====
// Plain HTTP only (no JavaScript runs, so nothing reaches analytics or ad pixels), nothing is submitted, nothing is
// changed. Checks: key URLs down or slow; the pages paid traffic lands on (exact ad URLs, UTM query kept) not answering
// 200, losing their UTM tags on a redirect or missing their main call to action; redirects and short links that stop
// pointing to the right place; sitemap, robots.txt and llms.txt; optional form or booking endpoints; optional analytics
// (one event's last 24 hours against its 7-day daily average). Every failure is re-checked once before it counts, and
// every recovery too. A failure already open yesterday says "still failing since <date>"; a recovery gets one line.
// No failure and no recovery: nothing is posted. No data catalog or model calls are made.

type KeyUrl = {
  url: string;
  expect?: number;      // expected status, default 200; use 301 or 308 with `to` for a redirect you rely on (http to https)
  to?: string;          // for a redirect: the exact target
  mustContain?: string; // text the raw HTML must contain, e.g. '<header' so navigation is in the server HTML
  critical?: boolean;   // the site is down for everyone (home page, main locale): listed first, with CRITICAL_MENTION
};
type PaidLanding = { url: string; cta: string }; // the exact URL the ads send people to, and its main call to action text
type Redirect = {
  url: string;
  to?: string;             // exact target
  toPrefix?: string;       // or: the target must start with this (keeps the check stable when UTM values change)
  fallbackMarker?: string; // text in the target that means the short link service is in fallback mode (still redirects, clicks not recorded)
};
type FormCheck = { url: string; method?: 'GET' | 'HEAD' | 'OPTIONS'; expect?: number[]; mustContain?: string };

// The site's origin, no trailing slash, e.g. 'https://acme.example'. sitemap.xml, robots.txt and llms.txt are read from here.
const SITE = '__SITE__';
// Key URLs, e.g. [{ url: 'https://acme.example/', critical: true, mustContain: '<header' }, { url: 'https://acme.example/pricing' },
//   { url: 'http://acme.example/', expect: 308, to: 'https://acme.example/' }, { url: 'https://docs.acme.example/' }]
const KEY_URLS: KeyUrl[] = __KEY_URLS__;
// Pages paid traffic lands on, exactly as the ads link them, e.g.
// [{ url: 'https://acme.example/lp/spring?utm_source=google&utm_medium=cpc&utm_campaign=spring', cta: 'Start free trial' }]
const PAID_LANDINGS: PaidLanding[] = __PAID_LANDINGS__;
// Redirects and short links you rely on, e.g. [{ url: 'https://acme.example/demo-video', toPrefix: 'https://acme.example/lp/video?utm_source=youtube' },
//   { url: 'https://go.acme.example/no-such-link-check', fallbackMarker: 'fallback=' }, { url: 'https://acme.example/login', to: 'https://app.acme.example/sign-in' }]
const REDIRECTS: Redirect[] = __REDIRECTS__;
// Agent and crawler files under SITE. Each must answer 200 with the file itself, not an HTML page.
const SITE_FILES = ['/sitemap.xml', '/robots.txt', '/llms.txt'];
// Optional: form and booking endpoints, read with GET, HEAD or OPTIONS only (never submitted), e.g.
// [{ url: 'https://acme.example/demo', mustContain: 'Book a demo' }, { url: 'https://acme.example/api/contact', method: 'OPTIONS', expect: [200, 204, 405] }]
const FORM_CHECKS: FormCheck[] = [];
// Optional analytics check (PostHog HogQL). Off by default. When on, the Automation must run with a read-only PostHog
// personal API key in the environment variable named by keyEnv (the code reads the variable, never a pasted key).
const ANALYTICS = {
  enabled: false,
  host: 'https://us.posthog.com',      // or https://eu.posthog.com, or your own PostHog host
  projectId: '__POSTHOG_PROJECT_ID__', // e.g. '12345'
  keyEnv: 'POSTHOG_READ_KEY',          // name of the environment variable holding the key
  siteHost: '__SITE_HOST__',           // counts only events from this host, e.g. 'acme.example'; '' for all hosts
  events: ['$pageview'],               // each event alerts when the last 24 h fall under dropRatio of its 7-day daily average
  dropRatio: 0.4,
  minDailyAvg: 10,                     // ignore events rarer than this a day: a quiet day is not an outage
};
const CRITICAL_MENTION = ''; // optional, added to the first line when a critical URL fails, e.g. '@oncall'; '' for none

const USER_AGENT = 'Mozilla/5.0 (compatible; SiteHealthCheck/1.0; read-only daily check)';
const TIMEOUT_MS = 25_000;      // a request with no full answer by then is down
const SLOW_MS = 8_000;          // slower than this (on the check and the re-check) is reported as slow
const RECHECK_AFTER_MS = 30_000; // every failure and every recovery is re-checked once after this pause, so a blip is not an alert
const MAX_HOPS = 5;             // redirects followed for paid landing pages and site files
const MAX_CHECKS = 120;         // hard cap on checks per run
const CONCURRENCY = 6;
const ERROR_TEXT = ['Application error', 'Something went wrong', 'This page could not be found', 'Internal Server Error'];
const CONTROL_URL = 'https://www.gstatic.com/generate_204'; // when every request fails, this tells "site down" from "no network"

type Group = 'key' | 'paid' | 'redirect' | 'file' | 'form' | 'analytics';
const GROUP_ORDER: Group[] = ['key', 'paid', 'redirect', 'file', 'form', 'analytics'];
type Check = { id: string; group: Group; label: string; critical: boolean; run: () => Promise<string | null> };
type Problem = { id: string; group: Group; label: string; critical: boolean; detail: string };
type Hit = { url: string; status: number | null; location: string; ms: number; body: string; type: string; error: string };

/** One request without following redirects. Never throws. */
async function hit(url: string, method: 'GET' | 'HEAD' | 'OPTIONS' = 'GET'): Promise<Hit> {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { method, redirect: 'manual', headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const loc = r.headers.get('location');
    const isRedirect = r.status >= 300 && r.status < 400;
    let body = '';
    if (method === 'GET' && !isRedirect) body = (await r.text()).slice(0, 3_000_000);
    else await r.arrayBuffer().catch(() => null); // drain, only the status and headers count
    return { url, status: r.status, location: loc ? new URL(loc, url).toString() : '', ms: Date.now() - t0, body, type: r.headers.get('content-type') ?? '', error: '' };
  } catch (e: any) {
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    const error = timedOut ? `no answer within ${TIMEOUT_MS / 1000} s` : short(e?.cause?.code || e?.cause?.message || e?.message || e, 100);
    return { url, status: null, location: '', ms: Date.now() - t0, body: '', type: '', error };
  }
}

/** Follow redirects by hand (at most MAX_HOPS) and return the last answer plus the URLs passed through. */
async function follow(url: string): Promise<{ last: Hit; chain: string[] }> {
  const chain = [url];
  let h = await hit(url);
  for (let i = 0; i < MAX_HOPS && h.status !== null && h.status >= 300 && h.status < 400 && h.location; i++) {
    if (chain.includes(h.location)) return { last: { ...h, error: `redirect loop at ${h.location}` }, chain };
    chain.push(h.location);
    h = await hit(h.location);
  }
  return { last: h, chain };
}

const isRedirect = (h: Hit) => h.status !== null && h.status >= 300 && h.status < 400;
const sameUrl = (a: string, b: string) => a.replace(/\/$/, '') === b.replace(/\/$/, '');
const looksHtml = (h: Hit) => /text\/html/i.test(h.type) || /^\s*(<!doctype html|<html)/i.test(h.body);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const statusText = (h: Hit) => (h.error ? h.error : `status ${h.status}`);

/** The text a visitor sees: scripts, styles and tags removed, common entities decoded, lowercased. */
function visibleText(html: string): string {
  return html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/\s+/g, ' ').toLowerCase();
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Problems shared by every page that should answer 200: empty, error text, slow. */
function pageProblem(h: Hit, mustContain?: string): string | null {
  if (h.body.trim().length < 200) return `answers ${h.status} but the page is empty`;
  // Visible text only: frameworks ship their not-found and error templates inside scripts on every page.
  const seen = looksHtml(h) ? visibleText(h.body.slice(0, 500_000)) : '';
  const err = ERROR_TEXT.find((t) => seen.includes(t.toLowerCase()));
  if (err) return `error text in the page ("${err}")`;
  if (mustContain && !h.body.includes(mustContain)) return `the page is missing "${mustContain}"`;
  if (h.ms > SLOW_MS) return `slow: ${secs(h.ms)}`;
  return null;
}

async function checkKeyUrl(k: KeyUrl): Promise<string | null> {
  const h = await hit(k.url);
  const expect = k.expect ?? 200;
  if (h.error) return h.error;
  if (h.status !== expect) return `status ${h.status}, expected ${expect}` + (h.location ? ` (redirects to ${h.location})` : '');
  if (k.to && !sameUrl(h.location, k.to)) return `redirects to ${h.location || 'nowhere'}, expected ${k.to}`;
  if (expect === 200) return pageProblem(h, k.mustContain);
  return h.ms > SLOW_MS ? `slow: ${secs(h.ms)}` : null;
}

async function checkPaidLanding(p: PaidLanding): Promise<string | null> {
  const { last, chain } = await follow(p.url);
  const via = chain.length > 1 ? ` after redirecting to ${last.url}` : '';
  if (last.error) return last.error + via;
  if (last.status !== 200) return `answers ${last.status}${via}: paid clicks land on an error`;
  // Every utm_ tag the ad sends must still be on the final URL, or the visit loses its campaign.
  const want = [...new URL(p.url).searchParams].filter(([k]) => k.toLowerCase().startsWith('utm_'));
  const got = new URL(last.url).searchParams;
  const lost = want.filter(([k, v]) => got.get(k) !== v).map(([k]) => k);
  if (lost.length) return `the redirect to ${last.url} drops ${lost.join(', ')}: paid visits lose their campaign`;
  if (!visibleText(last.body).includes(norm(p.cta))) return `answers 200 but the call to action "${p.cta}" is missing`;
  return pageProblem(last);
}

async function checkRedirect(r: Redirect): Promise<string | null> {
  const h = await hit(r.url);
  if (h.error) return h.error;
  if (!isRedirect(h)) return `answers ${h.status} instead of redirecting`;
  if (!h.location) return `answers ${h.status} with no target`;
  if (r.fallbackMarker && h.location.includes(r.fallbackMarker)) return `redirects to its fallback target (${h.location}): the link service is not reading its data and clicks are not recorded`;
  if (r.to && !sameUrl(h.location, r.to)) return `redirects to ${h.location}, expected ${r.to}`;
  if (r.toPrefix && !h.location.startsWith(r.toPrefix)) return `redirects to ${h.location}, expected ${r.toPrefix}...`;
  return h.ms > SLOW_MS ? `slow: ${secs(h.ms)}` : null;
}

/** robots.txt blocks the whole site when the group for every crawler (*) has "Disallow: /". */
function robotsBlocksAll(txt: string): boolean {
  let agents: string[] = [];
  let inRules = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') { if (inRules) { agents = []; inRules = false; } agents.push(val); continue; }
    inRules = true;
    if (key === 'disallow' && val === '/' && agents.includes('*')) return true;
  }
  return false;
}

async function checkSiteFile(path: string): Promise<string | null> {
  const { last, chain } = await follow(SITE + path);
  const via = chain.length > 1 ? ` (after redirecting to ${last.url})` : '';
  if (last.error) return last.error + via;
  if (last.status !== 200) return `answers ${last.status}${via}`;
  if (last.body.trim().length < 20) return 'answers 200 but is empty';
  if (/^\s*(<!doctype html|<html)/i.test(last.body)) return 'answers with an HTML page instead of the file';
  if (path.endsWith('.xml') && !(/<(urlset|sitemapindex)\b/i.test(last.body) && /<loc>/i.test(last.body))) return 'is not a sitemap with at least one <loc>';
  if (path.endsWith('robots.txt') && robotsBlocksAll(last.body)) return 'blocks every crawler from the whole site (User-agent: * with Disallow: /)';
  return last.ms > SLOW_MS ? `slow: ${secs(last.ms)}` : null;
}

async function checkForm(f: FormCheck): Promise<string | null> {
  const h = await hit(f.url, f.method ?? 'GET');
  const ok = f.expect ?? [200];
  if (h.error) return h.error;
  if (h.status === null || !ok.includes(h.status)) return `status ${h.status}, expected ${ok.join(' or ')}`;
  if (f.mustContain && !visibleText(h.body).includes(norm(f.mustContain))) return `answers ${h.status} but "${f.mustContain}" is missing`;
  return h.ms > SLOW_MS ? `slow: ${secs(h.ms)}` : null;
}

/** One HogQL read, test accounts filtered out. Throws with the cause when the key or the query fails. */
async function hogql(sql: string): Promise<any[][]> {
  const key = process.env[ANALYTICS.keyEnv];
  if (!key) throw new Error(`the environment variable ${ANALYTICS.keyEnv} is not set, so the analytics check could not run`);
  const r = await fetch(`${ANALYTICS.host.replace(/\/$/, '')}/api/projects/${ANALYTICS.projectId}/query/`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql, filters: { filterTestAccounts: true } } }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(`PostHog answered ${r.status}, so the analytics check could not run`);
  const out: any = await r.json();
  return Array.isArray(out?.results) ? out.results : [];
}

async function checkEvent(event: string): Promise<string | null> {
  const q = (s: string) => s.replace(/['\\]/g, '');
  const host = ANALYTICS.siteHost ? `and properties.$host = '${q(ANALYTICS.siteHost)}'` : '';
  const rows = await hogql(`select countIf(timestamp > now() - interval 1 day), countIf(timestamp <= now() - interval 1 day)
    from events where event = '${q(event)}' and timestamp > now() - interval 8 day ${host} and {filters}`);
  const last = num(rows[0]?.[0]) ?? 0;
  const avg = (num(rows[0]?.[1]) ?? 0) / 7;
  if (avg < ANALYTICS.minDailyAvg || last >= ANALYTICS.dropRatio * avg) return null;
  return `${last} in the last 24 h vs ${Math.round(avg)} a day over the 7 days before (${Math.round((100 * last) / avg)}%): tracking or traffic broke`;
}

/** A paid landing page as people read it: the page without its query, plus the campaign it is checked for. */
function paidLabel(url: string): string {
  try {
    const u = new URL(url);
    const campaign = u.searchParams.get('utm_campaign');
    return `${u.origin}${u.pathname}${campaign ? ` (utm_campaign ${campaign})` : ''}`;
  } catch { return url; }
}

// ---- Build the list of checks from the configuration (capped).
const checks: Check[] = [
  ...KEY_URLS.map((k): Check => ({ id: `key:${k.url}`, group: 'key', label: k.url, critical: !!k.critical, run: () => checkKeyUrl(k) })),
  // The full URL is the ID: two campaigns landing on the same page are two checks, told apart by utm_campaign.
  ...PAID_LANDINGS.map((p): Check => ({ id: `paid:${p.url}`, group: 'paid', label: `Paid landing page ${paidLabel(p.url)}`, critical: false, run: () => checkPaidLanding(p) })),
  ...REDIRECTS.map((r): Check => ({ id: `redirect:${r.url}`, group: 'redirect', label: `Redirect ${r.url}`, critical: false, run: () => checkRedirect(r) })),
  ...SITE_FILES.map((p): Check => ({ id: `file:${p}`, group: 'file', label: SITE + p, critical: false, run: () => checkSiteFile(p) })),
  ...FORM_CHECKS.map((f): Check => ({ id: `form:${f.url}`, group: 'form', label: `Form or booking endpoint ${f.url}`, critical: false, run: () => checkForm(f) })),
  ...(ANALYTICS.enabled ? ANALYTICS.events.slice(0, 5).map((e): Check => ({ id: `analytics:${e}`, group: 'analytics', label: `Analytics event ${e}`, critical: false, run: () => checkEvent(e) })) : []),
].slice(0, MAX_CHECKS);
const skippedByCap = KEY_URLS.length + PAID_LANDINGS.length + REDIRECTS.length + SITE_FILES.length + FORM_CHECKS.length + (ANALYTICS.enabled ? Math.min(5, ANALYTICS.events.length) : 0) - checks.length;
if (skippedByCap > 0) console.warn(`${skippedByCap} checks skipped: over the cap of ${MAX_CHECKS}`);

/** Run checks; a check that throws becomes a problem naming its cause, so one bad source never stops the run. */
async function runAll(list: Check[]): Promise<Problem[]> {
  const res = await pool(list, CONCURRENCY, async (c): Promise<Problem | null> => {
    try {
      const detail = await c.run();
      return detail ? { id: c.id, group: c.group, label: c.label, critical: c.critical, detail } : null;
    } catch (e: any) {
      return { id: c.id, group: c.group, label: c.label, critical: c.critical, detail: `check could not run: ${short(e?.message ?? e, 160)}` };
    }
  });
  return res.filter((p): p is Problem => p !== null);
}

const prev = (await lastState()) ?? {};
const open: Record<string, { since: string; label: string; detail: string }> = prev.open ?? {};

let problems = await runAll(checks);
console.log(`first pass: ${checks.length} checks, ${problems.length} failing`);

// No network at all looks like "everything is down": tell them apart before alerting anyone.
const httpChecks = checks.filter((c) => c.group !== 'analytics');
if (httpChecks.length && problems.filter((p) => p.group !== 'analytics').length === httpChecks.length) {
  const control = await hit(CONTROL_URL);
  if (control.error || control.status === null) throw new Error(`every check failed and ${CONTROL_URL} did not answer either (${control.error}): the checker has no network, nothing was alerted and the saved state is kept`);
}

// Re-check once after a pause: every failure (only what fails twice counts) and every open failure that passed (only
// what passes twice counts as recovered; one that fails the re-check stays open as still failing).
const firstFailing = new Set(problems.map((p) => p.id));
const recovering = checks.filter((c) => open[c.id] && !firstFailing.has(c.id)).map((c) => c.id);
if (problems.length || recovering.length) {
  await sleep(RECHECK_AFTER_MS);
  const again = new Set([...firstFailing, ...recovering]);
  problems = await runAll(checks.filter((c) => again.has(c.id)));
  const relapsed = problems.filter((p) => !firstFailing.has(p.id)).length;
  console.log(`re-check: ${firstFailing.size} failures re-checked, ${problems.length - relapsed} still failing; ${recovering.length} recoveries re-checked, ${recovering.length - relapsed} confirmed`);
}

// ---- Compare with yesterday: new, still failing, recovered.
const checkedIds = new Set(checks.map((c) => c.id));
const rank = (p: { critical: boolean; group: Group }) => (p.critical ? -1 : GROUP_ORDER.indexOf(p.group));
problems.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
const fresh = problems.filter((p) => !open[p.id]);
const still = problems.filter((p) => open[p.id]);
const failingIds = new Set(problems.map((p) => p.id));
// Only a check that ran this time can recover; an item whose check was removed from the configuration is dropped quietly.
const recovered = Object.entries(open).filter(([id]) => checkedIds.has(id) && !failingIds.has(id));

const nextOpen: Record<string, { since: string; label: string; detail: string }> = {};
for (const p of problems) nextOpen[p.id] = { since: open[p.id]?.since ?? TODAY, label: p.label, detail: p.detail };

const line = (p: Problem) => `- **${p.label}**: ${p.detail}`;
const lines: string[] = [];
if (problems.length) {
  const critical = problems.some((p) => p.critical);
  lines.push(`**Site health check, ${TODAY}: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}**${critical ? ', the site is down for visitors' : ''}${critical && CRITICAL_MENTION ? ' ' + CRITICAL_MENTION : ''}`);
  if (fresh.length) lines.push('', `New (failed twice, ${RECHECK_AFTER_MS / 1000} s apart):`, ...fresh.map(line));
  if (still.length) lines.push('', 'Still failing:', ...still.map((p) => `${line(p)} (still failing since ${open[p.id].since})`));
} else if (recovered.length) {
  lines.push(`**Site health check, ${TODAY}: all clear again**`);
}
if (recovered.length) lines.push('', ...recovered.map(([, o]) => `Recovered: ${o.label} works again (failing since ${o.since}).`));
if (lines.length && skippedByCap > 0) lines.push('', `${skippedByCap} configured checks were skipped (over the cap of ${MAX_CHECKS}).`);

if (lines.length) await post(lines.join('\n'));
else console.log(`all ${checks.length} checks passed, nothing to post`);
await saveState({ open: nextOpen, lastRun: NOW.toISOString(), checks: checks.length, failing: problems.length });
console.log(JSON.stringify({ checks: checks.length, failing: problems.length, new: fresh.length, still: still.length, recovered: recovered.length, posted: lines.length > 0 }));
