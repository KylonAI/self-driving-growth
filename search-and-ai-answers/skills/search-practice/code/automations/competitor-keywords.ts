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

// ===== Competitor keywords: a page plan for competitor brand, alternatives, comparison and how-to searches. =====
// Every run (every few days is enough): scans public launch sources for new products in your category and recent news
// about the competitors you track, measures search demand for each competitor's brand, "alternatives", "vs", "pricing"
// and how-to queries, checks whether your site already has a page for each intent and where it ranks, and posts ONE plan
// for a person to approve: the few keyword groups worth a new page or an update, ranked by volume and gap, each with
// the page type, target URL and why now. It never creates, edits or publishes a page and never touches ads. A group
// already proposed is not proposed again unless its demand moved a lot since.

type Competitor = {
  name: string;      // brand as people search it, e.g. 'Northwind'
  domain?: string;   // their site, linked in the plan so the writer starts there, e.g. 'northwind.example'
  slug?: string;     // slug used in your URLs (default: name in lowercase with dashes)
};

// Your site's domain, e.g. 'acme.example'. Pages and rankings are checked against it.
const OUR_SITE = '__OUR_SITE__';
// Your brand as written in "vs" queries, e.g. 'Acme'
const OUR_BRAND = '__OUR_BRAND__';
// One line on the category, used to judge which launches count, e.g. 'a shared inbox where support teams and AI agents work together'
const CATEGORY = '__CATEGORY__';
// The competitors to track, for example [{ name: 'Northwind', domain: 'northwind.example' }, { name: 'Contoso AI', domain: 'contoso.example' }]
const COMPETITORS: Competitor[] = __COMPETITORS__;
// News and Show HN searches that find launches in your category, for example ['AI support agents startup raises', 'AI agents shared inbox launch']
const CATEGORY_QUERIES: string[] = __CATEGORY_QUERIES__;
// Path prefixes of translated copies of your pages, ignored when looking for an existing page (a /ja/ copy is the same
// page in another market), for example ['ja', 'de'] for /ja/... and /de/...; [] when the site has one language.
const LOCALE_PREFIXES: string[] = __LOCALE_PREFIXES__;
// Where each page type lives on your site; {slug} is the competitor slug. Change to match your URL scheme.
const URL_PATTERN: Record<PageType, string> = { alternatives: '/alternatives/{slug}', comparison: '/compare/{slug}', howto: '/blog/how-to-use-{slug}' };

const COUNTRY = 'us';                // search market for keyword volume and SERP checks
const LOOKBACK_HOURS = 72;           // launch and news items count if published in this window (match your schedule)
const MIN_VOLUME = 50;               // a group needs at least this much monthly search volume to be proposed
const DEMAND_CHANGE = 0.5;           // re-propose a group only when its volume moved at least 50% since it was proposed
const MIN_TUTORIAL_VIEWS = 10_000;   // a how-to page is proposed only when a tutorial video this popular exists to learn from
const MAX_PROPOSALS = 5;             // groups in one plan
const MAX_BRANDS = 12;               // brands researched per run (tracked plus newly launched)
const MAX_NEW_BRANDS = 2;            // newly launched products added per run
const MAX_COMPETITOR_NEWS = 8;       // per-competitor news searches per run
const MAX_SERP = 8;                  // SERP checks per run (top candidate groups only)
const MAX_TUTORIAL_CHECKS = 4;       // YouTube searches per run
const DISCOVERED_KEEP_DAYS = 30;     // a newly launched brand stays tracked this long (its demand often appears later)
const SEEN_KEEP = 1500;              // launch URLs remembered so the same item is not triaged twice

type PageType = 'alternatives' | 'comparison' | 'howto';
const TYPE_LABEL: Record<PageType, string> = { alternatives: 'alternatives page', comparison: 'comparison page', howto: 'how-to page' };
type Brand = { name: string; slug: string; domain?: string; launch?: { url: string; title: string; date: string } };
// latest: the newest month in the history; earlier: the month three before it (both null without that history)
type Kw = { keyword: string; volume: number | null; kd: number | null; latest: number | null; earlier: number | null };
type Group = {
  key: string; brand: Brand; type: PageType; keywords: Kw[]; support: Kw[]; volume: number; kd: number | null;
  missing: string[]; // target keywords with no data from the provider
  pages: string[]; rank: number | null; rankUrl: string | null; serpChecked: boolean;
  tutorial?: { title: string; url: string; views: number } | null; score: number; why: string[];
};
type Saved = {
  proposed: Record<string, { date: string; volume: number }>;
  volumes: Record<string, number>;
  seen: string[];
  discovered: { name: string; slug: string; date: string; url: string; title: string }[];
};

const errors: string[] = [];
const fail = (source: string, e: unknown) => { const m = `${source}: ${short((e as any)?.message ?? e, 120)}`; errors.push(m); console.error(m); };
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const site = OUR_SITE.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase();
const isOurs = (u: string) => { try { const h = new URL(u).hostname.toLowerCase().replace(/^www\./, ''); return h === site || h.endsWith('.' + site); } catch { return false; } };
const linkText = (t: unknown, n = 90) => short(cleanModelText(t), n).replace(/[[\]*_`|<>]/g, '').replace(/\s+/g, ' ').trim(); // safe as markdown link text
/** A URL safe to put in a markdown link: http(s) only, parsed and re-serialised, ( and ) percent-encoded; null otherwise. */
const safeUrl = (u: unknown): string | null => {
  try {
    const x = new URL(String(u ?? '').trim());
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null;
  } catch { return null; }
};
/** Markdown link when the URL is safe, plain text otherwise. */
const mdLink = (text: string, url: unknown) => { const u = safeUrl(url); return u ? `[${text}](${u})` : text; };
const fmt = (n: number | null) => (n === null ? 'n/a' : n.toLocaleString('en-US'));
const fresh = (iso: unknown) => { const t = Date.parse(String(iso ?? '')); return Number.isFinite(t) && NOW.getTime() - t <= LOOKBACK_HOURS * 3_600_000 && t <= NOW.getTime() + 3_600_000; };

const prev = ((await lastState()) ?? {}) as Partial<Saved>;
const saved: Saved = {
  proposed: { ...(prev.proposed ?? {}) },
  volumes: { ...(prev.volumes ?? {}) },
  seen: [...(prev.seen ?? [])],
  discovered: (prev.discovered ?? []).filter((d) => daysSince(d.date) <= DISCOVERED_KEEP_DAYS),
};
const seen = new Set(saved.seen);

// ---------- 1. Launches in the category and news about tracked competitors ----------
const tracked = new Set([OUR_BRAND, ...COMPETITORS.map((c) => c.name), ...saved.discovered.map((d) => d.name)].map((n) => n.toLowerCase()));
type Candidate = { title: string; url: string; text: string; date: string; source: string };
const candidates: Candidate[] = [];
const addCandidate = (c: Candidate) => {
  if (!c.url || seen.has(c.url) || candidates.some((x) => x.url === c.url)) return;
  const low = `${c.title} ${c.text}`.toLowerCase();
  if ([...tracked].some((n) => n && low.includes(n))) return; // already tracked or about us: not a new product
  candidates.push(c);
};

for (const q of CATEGORY_QUERIES.slice(0, 3)) {
  try {
    const out = await data('treg.web.search.news', { q, limit: 10 });
    for (const r of out?.results ?? []) if (fresh(r.published_date ?? r.date)) addCandidate({ title: String(r.title ?? ''), url: String(r.link ?? r.url ?? ''), text: String(r.snippet ?? ''), date: String(r.published_date ?? r.date), source: 'news' });
  } catch (e) { fail(`news "${q}"`, e); }
  try {
    const out = await data('crawl4ai.hackernews.search.stories', { query: q, tags: 'show_hn', sort: 'date', limit: 15 });
    for (const r of out?.rows ?? []) if (fresh(r.created)) addCandidate({ title: String(r.title ?? ''), url: String(r.url || r.hn_url || ''), text: String(r.text ?? ''), date: String(r.created), source: 'Hacker News' });
  } catch (e) { fail(`Hacker News "${q}"`, e); }
}
try {
  const out = await data('crawl4ai.producthunt.launches.today', { limit: 30 });
  for (const r of out?.rows ?? []) addCandidate({ title: `${r.name}: ${r.tagline ?? ''}`, url: String(r.url ?? ''), text: String(r.topic ?? ''), date: TODAY, source: 'Product Hunt' });
} catch (e) { fail('Product Hunt', e); }

// One tool-free model call decides which candidates are new products in the category. Everything it writes is cleaned.
// Configured competitors always take the first research slots; newly launched brands get what is left (at most
// MAX_NEW_BRANDS), and brands discovered on earlier runs the rest.
const configuredBrands = COMPETITORS.slice(0, MAX_BRANDS).length;
const newRoom = Math.min(MAX_NEW_BRANDS, MAX_BRANDS - configuredBrands);
const newBrands: Brand[] = [];
const later = new Set<string>(); // in-category hits over this run's room: left unseen, so the next run picks them up
const rejectedLines: string[] = [];
const triage = candidates.slice(0, 30);
if (triage.length) {
  const res = await modelJson(
    `You screen launch news for a team whose category is: ${CATEGORY}. For each numbered item decide whether it announces a new product, or a major launch or funding round of a product, that competes in that category. Single-user assistants, coding-only agents, model releases, frameworks and SDKs do not count unless the category says so. Return {"hits":[{"i":number,"product":"brand name as people would search it","what":"one plain line on what it is"}],"rejected":[[i,"product name","reason in at most five words"]]}. Keep it compact, no other fields. Use only the given text.`,
    triage.map((c, i) => ({ i, source: c.source, title: short(c.title, 200), text: short(c.text, 300) })),
    4000,
  );
  if (!res) errors.push('launch triage: model gave no answer, candidates are triaged again next run');
  else {
    for (const h of Array.isArray(res.hits) ? res.hits : []) {
      const c = triage[Number(h?.i)];
      const name = short(cleanModelText(h?.product), 40).replace(/[[\]*_`]/g, '');
      if (!c || !name || tracked.has(name.toLowerCase())) continue;
      if (newBrands.length >= newRoom) { later.add(c.url); continue; }
      tracked.add(name.toLowerCase());
      newBrands.push({ name, slug: slugOf(name), launch: { url: c.url, title: linkText(h.what || c.title), date: c.date.slice(0, 10) } });
    }
    if (later.size) console.log(`${later.size} more launches in the category left for the next run (at most ${newRoom} new brands per run)`);
    for (const r of res.rejected ?? []) {
      const [i, product, reason] = Array.isArray(r) ? r : [r?.i, r?.product, r?.reason];
      const c = triage[Number(i)];
      if (c) rejectedLines.push(`${linkText(product || c.title, 40)} (${linkText(reason, 50)})`);
    }
    for (const c of triage) if (!later.has(c.url)) seen.add(c.url); // triaged: not sent to the model again
  }
}

// News about the competitors already tracked: a recent launch or announcement is a reason to act now.
const LAUNCH_WORDS = /launch|announc|introduc|unveil|rais(es|ed)|funding|releas|rolls? out|debut|acquir/i;
const newsByBrand = new Map<string, { title: string; url: string; date: string }>();
for (const c of COMPETITORS.slice(0, MAX_COMPETITOR_NEWS)) {
  try {
    const out = await data('treg.web.search.news', { q: `"${c.name}"`, limit: 10 });
    const hit = (out?.results ?? []).find((r: any) => { const t = String(r.title ?? ''); return fresh(r.published_date ?? r.date) && t.toLowerCase().includes(c.name.toLowerCase()) && LAUNCH_WORDS.test(t); });
    if (hit) newsByBrand.set(c.name, { title: linkText(hit.title), url: String(hit.link ?? hit.url ?? ''), date: String(hit.published_date ?? hit.date).slice(0, 10) });
  } catch (e) { fail(`news "${c.name}"`, e); }
}

// ---------- 2. Keyword demand per brand ----------
// Configured competitors first, then this run's new brands, then the most recently discovered earlier ones in the slots left.
const discoveredRoom = Math.max(0, MAX_BRANDS - configuredBrands - newBrands.length);
const brands: Brand[] = [
  ...COMPETITORS.slice(0, MAX_BRANDS).map((c) => ({ name: c.name, slug: c.slug || slugOf(c.name), domain: c.domain })),
  ...newBrands,
  ...[...saved.discovered].sort((a, z) => z.date.localeCompare(a.date)).slice(0, discoveredRoom)
    .map((d) => ({ name: d.name, slug: d.slug, launch: { url: d.url, title: d.title, date: d.date } })),
];
const researched = new Set(brands.map((b) => b.slug));
const skippedDiscovered = saved.discovered.filter((d) => !researched.has(d.slug)).map((d) => d.name);

const terms = (b: Brand) => {
  const n = b.name.toLowerCase();
  return {
    head: n,
    alternatives: [`${n} alternatives`, `${n} alternative`],
    pricing: `${n} pricing`,
    comparison: [`${n} vs`, `${n} vs ${OUR_BRAND.toLowerCase()}`],
    howto: [`how to use ${n}`, `${n} tutorial`],
  };
};
const allKeywords = [...new Set(brands.flatMap((b) => { const t = terms(b); return [t.head, ...t.alternatives, t.pricing, ...t.comparison, ...t.howto]; }))];
const kwData = new Map<string, Kw>();
let volumeOk = brands.length > 0;
for (let i = 0; i < allKeywords.length; i += 50) {
  const batch = allKeywords.slice(i, i + 50);
  try {
    const out = await data('treg.google.keywords.volume', { keywords: batch, country: COUNTRY, language: 'en' });
    const rows: any[] = out?.rows ?? [];
    if (!rows.length) throw new Error('no rows returned');
    for (const r of rows) {
      const k = String(r.keyword ?? '').toLowerCase();
      if (!k) continue;
      // The provider answered and found no measurable demand: a real zero, unlike a keyword missing from the answer.
      if (r.is_data_found === false) { kwData.set(k, { keyword: k, volume: 0, kd: null, latest: null, earlier: null }); continue; }
      // Monthly history, oldest first: the latest month against the month three before it shows the direction of demand.
      const hist = Object.entries(r.history_trend ?? {}).sort(([a], [z]) => a.localeCompare(z)).map(([, v]) => num(v));
      const latest = hist.length >= 4 ? hist[hist.length - 1] : null;
      const earlier = hist.length >= 4 ? hist[hist.length - 4] : null;
      kwData.set(k, { keyword: k, volume: num(r.volume ?? r.search_volume), kd: num(r.difficulty ?? r.keyword_difficulty), latest, earlier });
    }
  } catch (e) { volumeOk = false; fail('keyword volume', e); }
}
// A keyword the provider did not answer for has no data (volume null): never read as zero.
const kw = (k: string): Kw => kwData.get(k) ?? { keyword: k, volume: null, kd: null, latest: null, earlier: null };

// ---------- 3. Pages the site already has ----------
let sitePages: string[] = [];
let pagesOk = true;
try {
  const out = await data('treg.web.map', { url: `https://${site}`, limit: 1000 });
  sitePages = (out?.results ?? []).map((u: any) => String(typeof u === 'string' ? u : u?.url ?? '')).filter(isOurs);
  if (!sitePages.length) throw new Error('no pages returned');
} catch (e) { pagesOk = false; fail('site map', e); }
const localeSet = new Set(LOCALE_PREFIXES.map((l) => l.toLowerCase().replace(/^\/+|\/+$/g, '')).filter(Boolean));
const pageMatches = (b: Brand, type: PageType) => sitePages.filter((u) => {
  const p = (() => { try { return new URL(u).pathname.toLowerCase(); } catch { return ''; } })();
  if (localeSet.has(p.match(/^\/([^/]+)\//)?.[1] ?? '')) return false; // a translated copy (/ja/...) is the same page in another market
  if (!new RegExp(`(^|[/-])${b.slug}($|[/-])`).test(p)) return false;
  if (type === 'alternatives') return /alternative/.test(p);
  if (type === 'comparison') return /-vs-|\/vs\/|compar/.test(p);
  return /how-to|tutorial|guide/.test(p);
});

// ---------- 4. Groups, SERP gap, tutorials, score ----------
const groups: Group[] = [];
if (volumeOk) for (const b of brands) {
  const t = terms(b);
  const defs: [PageType, string[], string[]][] = [
    ['alternatives', t.alternatives, [t.pricing, t.head]],
    ['comparison', t.comparison, [t.head]],
    ['howto', t.howto, [t.head]],
  ];
  for (const [type, ks, sup] of defs) {
    const keywords = ks.map(kw).sort((a, z) => (z.volume ?? 0) - (a.volume ?? 0));
    const volume = keywords.reduce((s, k) => s + (k.volume ?? 0), 0);
    const missing = keywords.filter((k) => k.volume === null).map((k) => k.keyword);
    groups.push({ key: `${b.slug}:${type}`, brand: b, type, keywords, support: sup.map(kw), volume, kd: keywords[0].kd, missing,
      pages: pageMatches(b, type), rank: null, rankUrl: null, serpChecked: false, score: 0, why: [] });
  }
}
const dropped = { low: 0, steady: 0, ranks: [] as string[], noTutorial: [] as string[], noData: [] as string[] };
// With some keyword data missing the total is a floor, so a drop is not trusted as a change in demand.
const demandMoved = (g: Group) => { const p = saved.proposed[g.key]; return !p || (!(g.missing.length && g.volume < p.volume) && Math.abs(g.volume - p.volume) / Math.max(p.volume, MIN_VOLUME) >= DEMAND_CHANGE); };
let open = groups.filter((g) => {
  // Under the floor only when every target keyword has data; with data missing it is unknown, not low.
  if (g.volume < MIN_VOLUME && g.missing.length) { dropped.noData.push(...g.missing); return false; }
  if (g.volume < MIN_VOLUME) { dropped.low++; return false; }
  if (!demandMoved(g)) { dropped.steady++; return false; }
  return true;
}).sort((a, z) => z.volume - a.volume);

// Where the site ranks today for each top group's biggest query (top 20).
for (const g of open.slice(0, MAX_SERP)) {
  try {
    const out = await data('treg.google.serp.organic', { q: g.keywords[0].keyword, country: COUNTRY, language: 'en', limit: 20 });
    const rows = out?.results ?? [];
    if (!rows.length) throw new Error('no results');
    const ours = rows.find((r: any) => isOurs(String(r.url ?? r.link ?? '')));
    g.serpChecked = true;
    g.rank = ours ? num(ours.position) ?? rows.indexOf(ours) + 1 : null;
    g.rankUrl = ours ? String(ours.url ?? ours.link) : null;
  } catch (e) { fail(`SERP "${g.keywords[0].keyword}"`, e); }
}
open = open.filter((g) => { if (g.rank !== null && g.rank <= 3) { dropped.ranks.push(`${g.keywords[0].keyword} (#${g.rank})`); return false; } return true; });

// A how-to page needs a popular tutorial to learn from (cite it, write your own text).
let tutorialChecks = 0;
for (const g of open.filter((x) => x.type === 'howto')) {
  if (tutorialChecks >= MAX_TUTORIAL_CHECKS) { g.tutorial = undefined; continue; }
  tutorialChecks++;
  try {
    const out = await data('treg.youtube.search.videos', { q: g.keywords[0].keyword });
    const vids = (out?.videos ?? out?.results ?? []).map((v: any) => ({ title: linkText(v.title, 70), url: String(v.url ?? ''), views: num(v.views) ?? 0 }));
    g.tutorial = vids.filter((v: any) => v.url.startsWith('https://www.youtube.com/')).sort((a: any, z: any) => z.views - a.views)[0] ?? null;
  } catch (e) { fail(`YouTube "${g.keywords[0].keyword}"`, e); g.tutorial = undefined; }
}
open = open.filter((g) => {
  if (g.type !== 'howto') return true;
  if (g.tutorial === undefined) return false; // not checked this run: wait for a run that can check it
  if (!g.tutorial || g.tutorial.views < MIN_TUTORIAL_VIEWS) { dropped.noTutorial.push(g.brand.name); return false; }
  return true;
});

// Score: volume, times how big the gap is, times how winnable the query is (Serpstat difficulty 0 to 100).
for (const g of open) {
  const gap = !g.serpChecked ? 0.6 : g.rank === null ? (g.pages.length ? 0.8 : 1) : g.rank <= 10 ? 0.4 : 0.7;
  const ease = 1 - Math.min(g.kd ?? 50, 100) / 150;
  const launchBoost = g.brand.launch || newsByBrand.has(g.brand.name) ? 1.3 : 1;
  g.score = g.volume * gap * ease * launchBoost;
  const p = saved.proposed[g.key];
  const last = saved.volumes[g.key];
  if (g.brand.launch) g.why.push(`launched or announced ${g.brand.launch.date}: ${mdLink(g.brand.launch.title, g.brand.launch.url)}`);
  const news = newsByBrand.get(g.brand.name);
  if (news) g.why.push(`in the news ${news.date}: ${mdLink(news.title, news.url)}`);
  if (p) g.why.push(`demand ${g.volume > p.volume ? 'up' : 'down'} ${Math.round((Math.abs(g.volume - p.volume) / Math.max(p.volume, 1)) * 100)}% since proposed on ${p.date}`);
  else if (last && g.volume >= last * 1.3) g.why.push(`demand up ${Math.round((g.volume / last - 1) * 100)}% since last check`);
  const withHistory = g.keywords.filter((k) => k.earlier !== null && k.latest !== null);
  const then = withHistory.reduce((s, k) => s + (k.earlier ?? 0), 0);
  const latest = withHistory.reduce((s, k) => s + (k.latest ?? 0), 0);
  if (then > 0 && latest >= then * 1.3) g.why.push(`searches up ${Math.round((latest / then - 1) * 100)}% over three months (latest month against the month three before)`);
  if (g.missing.length) g.why.push(`no keyword data for ${g.missing.join(', ')}, so the volume is a floor`);
  if (!g.pages.length) g.why.push(pagesOk ? 'no page for this intent on our site' : 'site pages could not be listed');
  else if (g.pages.length > 1) g.why.push(`${g.pages.length} of our pages compete for this query: ${g.pages.slice(0, 3).join(', ')}`);
  g.why.push(!g.serpChecked ? 'ranking not checked this run' : g.rank === null ? 'we are not in the top 20' : `we rank #${g.rank} with ${g.rankUrl}`);
}
const plan = open.sort((a, z) => z.score - a.score).slice(0, MAX_PROPOSALS);

// ---------- 5. The message ----------
const lines: string[] = [`**Competitor keyword plan, ${TODAY}**`];
const announced = newBrands.filter((b) => researched.has(b.slug)); // only brands whose demand was actually researched
if (announced.length) lines.push(`New in the category: ${announced.map((b) => `${mdLink(b.name, b.launch!.url)} (${b.launch!.title})`).join('; ')}. Now tracked for ${DISCOVERED_KEEP_DAYS} days.`);
if (triage.length) {
  const shown = rejectedLines.slice(0, 10);
  lines.push(`Launch scan: ${triage.length} candidates in the last ${LOOKBACK_HOURS}h, ${newBrands.length} in the category${later.size ? ` (${later.size} more left for the next run)` : ''}.${shown.length ? ' Not counted: ' + shown.join(', ') + (rejectedLines.length > shown.length ? `, and ${rejectedLines.length - shown.length} more` : '') + '.' : ''}`);
} else lines.push(`Launch scan: no new candidates in news, Product Hunt or Hacker News in the last ${LOOKBACK_HOURS}h.`);

if (plan.length) {
  lines.push('', `**For approval** (${plan.length} ${plan.length === 1 ? 'group' : 'groups'}, ranked by volume and gap):`);
  plan.forEach((g, i) => {
    const target = g.pages[0] ?? `https://${site}${URL_PATTERN[g.type].replace('{slug}', g.brand.slug)}`;
    const action = g.pages.length ? `Update the ${TYPE_LABEL[g.type]}` : `New ${TYPE_LABEL[g.type]}`;
    const kws = g.keywords.filter((k) => (k.volume ?? 0) > 0).map((k) => `${k.keyword} ${fmt(k.volume)}/mo${k.kd !== null ? ` (KD ${k.kd})` : ''}`).join(', ');
    const sup = g.support.filter((k) => (k.volume ?? 0) > 0).map((k) => `${k.keyword} ${fmt(k.volume)}/mo`).join(', ');
    lines.push(`${i + 1}. **${g.brand.name}, ${TYPE_LABEL[g.type]}.** ${action} at ${target}`);
    lines.push(`   Keywords: ${kws}.${sup ? ` Context: ${sup}${g.type === 'alternatives' && g.support[0].volume ? ' (pricing searches show buyers comparing; do not compare prices on the page)' : ''}.` : ''}`);
    lines.push(`   Why now: ${g.why.join('; ')}.`);
    if (g.tutorial) lines.push(`   Model it on: ${mdLink(g.tutorial.title, g.tutorial.url)} (${fmt(g.tutorial.views)} views). Cite it, write your own steps, check each fact on the vendor's own pages.`);
    if (g.type !== 'howto' && g.brand.domain) lines.push(`   Read their current site first: https://${g.brand.domain.replace(/^https?:\/\//, '')}`);
  });
} else if (volumeOk) lines.push('', `No keyword group is worth a page this round (${groups.length} groups across ${brands.length} brands checked).`);

const notes: string[] = [];
if (dropped.steady) notes.push(`${dropped.steady} already proposed with steady demand`);
if (dropped.ranks.length) notes.push(`already in the top 3: ${dropped.ranks.slice(0, 5).join(', ')}`);
if (dropped.noTutorial.length) notes.push(`how-to without a popular tutorial: ${dropped.noTutorial.slice(0, 5).join(', ')}`);
if (dropped.low) notes.push(`${dropped.low} under ${MIN_VOLUME} searches a month`);
if (skippedDiscovered.length) notes.push(`not researched this run (over ${MAX_BRANDS} brands): ${skippedDiscovered.slice(0, 5).join(', ')}`);
if (notes.length) lines.push('', `Not proposed: ${notes.join('; ')}.`);
if (dropped.noData.length) lines.push('', `Keyword data unavailable (not counted as low demand, checked again next run): ${dropped.noData.slice(0, 8).join(', ')}${dropped.noData.length > 8 ? `, and ${dropped.noData.length - 8} more` : ''}.`);
if (errors.length) lines.push('', `Not checked (source failed, retried next run): ${errors.slice(0, 8).join('; ')}.`);
if (plan.length) lines.push('', 'Reply with the numbers to approve. Nothing is created or published by this Automation, and no ads are changed. Comparison and alternatives pages: research the competitor\'s current site first, state only what our product does, no price comparisons and no claim without a source.');

await post(lines.join('\n'));

// ---------- 6. State, saved only after the post went out ----------
for (const g of groups) if (!(g.volume < MIN_VOLUME && g.missing.length)) saved.volumes[g.key] = g.volume; // an unknown volume is not saved as a low one
for (const g of plan) saved.proposed[g.key] = { date: TODAY, volume: g.volume };
for (const b of newBrands) saved.discovered.push({ name: b.name, slug: b.slug, date: TODAY, url: b.launch!.url, title: b.launch!.title });
// Keep proposals and volumes only for brands still tracked (configured, or discovered within DISCOVERED_KEEP_DAYS).
const trackedSlugs = new Set([...COMPETITORS.map((c) => c.slug || slugOf(c.name)), ...saved.discovered.map((d) => d.slug)]);
const stillTracked = <T>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([k]) => trackedSlugs.has(k.slice(0, k.lastIndexOf(':')))));
await saveState({
  proposed: stillTracked(saved.proposed),
  volumes: stillTracked(saved.volumes),
  seen: [...seen].slice(-SEEN_KEEP),
  discovered: saved.discovered,
});
