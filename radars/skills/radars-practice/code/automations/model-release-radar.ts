// ===== Shared helpers: identical in every radar template in this folder, and based on the shared helper block of the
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

// ===== Model release radar =====
// Runs every 30 minutes. When a watched lab ships a new model version, a new model family or a new architecture, and
// there is first-party public evidence (the lab's own blog, changelog, docs, API model list, model card, official
// Hugging Face or GitHub org, or official X account), it posts one message with the original sources and live heat.
// Each release is one event with one entry in state and one opening message. Later confirmation (API, open weights,
// paper, inference framework support) and the first time heat turns High arrive as short follow-up lines naming the
// event, never as a second opening message. Rumours, leaks and third-party chatter never open or confirm an event.

// ----- Configuration -----
type Lab = {
  name: string; // display name; the judge must attribute each release to one of these names
  feeds?: string[]; // RSS or Atom feeds of the lab's own blog, news or changelog
  pages?: { url: string; linkPattern: string }[]; // news pages without a feed: article links matching linkPattern (a regex on the path)
  catalogs?: { url: string; idPattern: string }[]; // API model lists or docs pages: a model id seen for the first time is evidence
  hfOrgs?: string[]; // official Hugging Face organisations (new model repos, quantised and adapter repos skipped)
  githubOrgs?: string[]; // official GitHub organisations (new repos)
  xHandles?: string[]; // official X accounts, without @; their own posts count as announcements
};
// The labs to watch and their official sources. Only these labs can open an event. Example:
// [{ name: 'Northwind AI', feeds: ['https://northwind.example/blog/rss.xml'], pages: [{ url: 'https://northwind.example/news', linkPattern: '/news/[a-z0-9-]+' }],
//    catalogs: [{ url: 'https://docs.northwind.example/models', idPattern: '\\bnw-atlas-[0-9][0-9a-z.-]*[0-9a-z]\\b' }],
//    hfOrgs: ['northwind-ai'], githubOrgs: ['northwind-ai'], xHandles: ['northwind_ai'] }]
const LABS: Lab[] = __LABS__;
// Supporting sources: they add availability to an event a lab already confirmed, but never open one alone.
// GitHub repos of inference frameworks whose release notes say which new models they support. Example: ['acme/fast-infer', 'contoso/llm-serve']
const FRAMEWORK_REPOS: string[] = __FRAMEWORK_REPOS__;
// A third-party API catalog shaped as a JSON list ({ data: [{ id, name, created, description }] }), or '' to skip,
// plus the public page of one model there ({id} is replaced). Example: 'https://api.router.example/v1/models' and 'https://router.example/models/{id}'
const THIRD_PARTY_CATALOG = '__THIRD_PARTY_MODEL_CATALOG_URL__';
const THIRD_PARTY_MODEL_PAGE = '__THIRD_PARTY_MODEL_PAGE_URL__';
const WATCH_ARXIV = true; // recent arXiv technical reports, model cards and system cards (supporting only)
// First run: 0 only records a baseline and posts nothing. A rehearsal can set e.g. 72 to treat items dated in the last 72 hours as new.
const FIRST_RUN_LOOKBACK_HOURS = 0;

// ----- Limits -----
const MAX_NEW_POSTS = 8; // new event messages per run; the rest wait for the next run
const MAX_HEAT_REFRESH = 10; // heat refreshes per run (each is about one X search, one HN query, up to 3 HF reads)
const JUDGE_BATCH = 60; // items per model call
const MAX_JUDGE_BATCHES = 3; // model calls per run; items beyond this are judged next run
const ITEMS_PER_SOURCE = 40;
const NEW_WINDOW_MS = 7 * 864e5; // items dated older than this are recorded, never posted
const HOLD_MS = 72 * 3600e3; // supporting-only events wait this long for first-party evidence, then are dropped
const SEEN_TTL_MS = 45 * 864e5; // an item is forgotten this long after its source last listed it
const EVENT_TTL_MS = 30 * 864e5;
// Heat levels. X numbers are a sample of top recent posts, good for hot versus cold, not an absolute count.
const HIGH = { xTopLikes: 1000, hnPoints: 300, score: 800 };
const MEDIUM = { xLikes: 300, hnPoints: 50, score: 100 };

// ----- Types -----
type Kind = 'announce' | 'catalog' | 'weights' | 'github_repo' | 'framework' | 'api_listing' | 'paper';
type Item = { id: string; source: string; kind: Kind; lab?: string; title: string; url: string; published?: string; text?: string };
type Evidence = { kind: Kind; source: string; title: string; url: string; at?: string; firstParty: boolean };
type Heat = {
  at: string; level: 'High' | 'Medium' | 'Low'; score: number; prevScore?: number;
  x?: { n: number; likes: number; views: number; top?: { handle: string; url: string; likes: number } };
  hn?: { n: number; top?: { title: string; url: string; points: number; comments: number } };
  hf?: { repo: string; likes: number; downloads: number }[];
};
type Ev = {
  key: string; lab: string; name: string; change: string; summary: string; status: string[]; evidence: Evidence[];
  firstSeen: string; updated: string; postedAt?: string; notes: string[]; heat?: Heat; heatNext?: number; hotNoted?: boolean;
};
type Verdict = { i: number; release: boolean; tier: string; event_key: string; event_name: string; lab: string; change: string; status: string; summary: string };

const STATUS_LABEL: Record<string, string> = { announced: 'announced', paper: 'paper out', weights: 'weights open', api: 'API available', framework: 'inference framework support' };
const STATUS_ORDER = ['announced', 'paper', 'weights', 'api', 'framework'];
const CHANGE_LABEL: Record<string, string> = { new_version: 'new version', new_family: 'new family', new_architecture: 'new architecture' };
const KIND_LABEL: Record<Kind, string> = { announce: 'Official announcement', catalog: 'Lab API model list', weights: 'Open weights', github_repo: 'Official code repo', framework: 'Inference framework', api_listing: 'Third-party API', paper: 'Paper' };
const FIRST_PARTY_KINDS: Kind[] = ['announce', 'catalog', 'weights', 'github_repo'];
const QUANT = /(gguf|awq|gptq|[-_]fp8|[-_]fp4|nvfp4|[-_]int[48]|[-_]w[48]a\d+|mlx|bnb|4bit|8bit|onnx|exl2|[-_]lora|[-_]eagle[0-9]*|[-_]mtp)/i;

// ----- Fetch helpers -----
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; ModelReleaseRadar/1.0)' };
const md = (s: string) => s.replace(/[[\]]/g, '');
const isoOr = (s?: string | number | null) => { if (s === null || s === undefined || s === '') return undefined; const t = typeof s === 'number' ? s * 1000 : Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };
const when = (iso?: string) => (iso ? `${iso.slice(5, 10)} ${iso.slice(11, 16)} UTC` : '');
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : n.toLocaleString('en-US'));

async function rawText(url: string, ms = 25_000): Promise<string> {
  const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.text();
}
/** A page's text: plain fetch first, then the data catalog's page extractor (for pages that block or need rendering). */
async function pageText(url: string): Promise<string> {
  try { return await rawText(url); } catch {
    const out = await data('treg.web.extract', { url });
    const t = out?.pages?.[0]?.markdown ?? out?.pages?.[0]?.text;
    if (!t) throw new Error('page empty');
    return String(t);
  }
}
const fetchJson = async (url: string, ms = 25_000): Promise<any> => JSON.parse(await rawText(url, ms));
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function parseFeed(xml: string): { title: string; link: string; date?: string; body: string }[] {
  const out: { title: string; link: string; date?: string; body: string }[] = [];
  for (const b of xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/g) ?? []) {
    const title = decode(b.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const link = decode(b.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? b.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '');
    const date = isoOr(decode(b.match(/<(pubDate|published|updated|dc:date)>([\s\S]*?)<\/\1>/)?.[2] ?? ''));
    const body = decode(b.match(/<(description|content|summary)[^>]*>([\s\S]*?)<\/\1>/)?.[2] ?? '');
    if (title && link) out.push({ title, link, date, body });
  }
  return out;
}

// ----- Collect -----
type Task = { name: string; key: string; run: () => Promise<Item[]> }; // key: stable id of the source across runs
function tasks(): Task[] {
  const t: Task[] = [];
  for (const lab of LABS) {
    for (const url of lab.feeds ?? []) t.push({ name: `${lab.name} feed`, key: `feed:${url}`, run: async () =>
      parseFeed(await pageText(url)).slice(0, ITEMS_PER_SOURCE).map((e) => ({ id: `feed:${e.link}`, source: `${lab.name} blog`, kind: 'announce' as Kind, lab: lab.name, title: e.title, url: e.link, published: e.date, text: short(e.body, 400) })) });
    for (const p of lab.pages ?? []) t.push({ name: `${lab.name} news page`, key: `page:${p.url}`, run: async () => {
      const text = await pageText(p.url);
      const origin = new URL(p.url).origin;
      const re = new RegExp(`(?:href="|\\]\\()((?:https?://[^/"\\s)]+)?${p.linkPattern})`, 'g');
      const links = new Set<string>();
      for (const m of text.matchAll(re)) links.add(m[1].startsWith('http') ? m[1] : origin + m[1]);
      if (!links.size) throw new Error('no article links');
      return [...links].slice(0, ITEMS_PER_SOURCE).map((l) => ({ id: `page:${l}`, source: `${lab.name} news`, kind: 'announce' as Kind, lab: lab.name, title: (l.split('/').filter(Boolean).pop() ?? l).replace(/-/g, ' '), url: l }));
    } });
    for (const c of lab.catalogs ?? []) t.push({ name: `${lab.name} model list`, key: `catalog:${c.url}`, run: async () => {
      const ids = new Set<string>();
      for (const m of (await pageText(c.url)).toLowerCase().matchAll(new RegExp(c.idPattern, 'g'))) { const id = m[0].replace(/[.-]+$/, ''); if (id.length <= 48) ids.add(id); }
      if (!ids.size) throw new Error('no model ids found');
      return [...ids].map((id) => ({ id: `catalog:${lab.name}:${id}`, source: `${lab.name} model list`, kind: 'catalog' as Kind, lab: lab.name, title: id, url: c.url }));
    } });
    for (const org of lab.hfOrgs ?? []) t.push({ name: `Hugging Face ${org}`, key: `hf:${org}`, run: async () => {
      const list: any[] = await fetchJson(`https://huggingface.co/api/models?author=${encodeURIComponent(org)}&sort=createdAt&direction=-1&limit=30`);
      return (list ?? []).map((m) => String(m.id ?? m.modelId ?? '')).filter((id) => id && !QUANT.test(id)).map((id) => {
        const m = list.find((x) => (x.id ?? x.modelId) === id);
        return { id: `hf:${id}`, source: 'Hugging Face', kind: 'weights' as Kind, lab: lab.name, title: id, url: `https://huggingface.co/${id}`, published: isoOr(m?.createdAt), text: [m?.pipeline_tag, (m?.tags ?? []).filter((x: string) => /^(base_model|arxiv|license):/.test(x)).slice(0, 4).join(' ')].filter(Boolean).join(' | ') };
      });
    } });
    for (const org of lab.githubOrgs ?? []) t.push({ name: `GitHub ${org}`, key: `gh:${org}`, run: async () => {
      const r = await fetch(`https://api.github.com/orgs/${encodeURIComponent(org)}/repos?sort=created&direction=desc&per_page=8`, { headers: { ...UA, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return ((await r.json()) as any[]).map((g) => ({ id: `gh:${g.full_name}`, source: 'GitHub', kind: 'github_repo' as Kind, lab: lab.name, title: g.full_name, url: g.html_url, published: isoOr(g.created_at), text: short(g.description, 200) }));
    } });
  }
  // Official X accounts: one search per 8 handles, own posts only (no replies, no reposts).
  const handles = LABS.flatMap((l) => (l.xHandles ?? []).map((h) => ({ h: h.replace(/^@/, ''), lab: l.name })));
  for (let i = 0; i < handles.length; i += 8) {
    const group = handles.slice(i, i + 8);
    t.push({ name: `X official ${group.map((g) => '@' + g.h).join(' ')}`, key: `x:${group.map((g) => g.h.toLowerCase()).join(',')}`, run: async () => {
      const out = await data('treg.x.search.posts', { q: `(${group.map((g) => `from:${g.h}`).join(' OR ')}) -filter:replies -filter:retweets` });
      return ((out?.posts ?? []) as any[]).map((p) => {
        const handle = String(p.authorUsername ?? p.author?.userName ?? p.user?.screen_name ?? '');
        const lab = group.find((g) => g.h.toLowerCase() === handle.toLowerCase())?.lab;
        return lab && p.id && !p.isReply ? { id: `x:${p.id}`, source: `X @${handle}`, kind: 'announce' as Kind, lab, title: short(p.text, 200), url: p.url || `https://x.com/${handle}/status/${p.id}`, published: isoOr(p.createdUtc ?? p.createdAt) } : null;
      }).filter((x): x is NonNullable<typeof x> => x !== null);
    } });
  }
  for (const repo of FRAMEWORK_REPOS) t.push({ name: `Framework ${repo}`, key: `fw:${repo}`, run: async () =>
    parseFeed(await rawText(`https://github.com/${repo}/releases.atom`)).slice(0, 15).map((e) => {
      // keep the lines that talk about models, so the judge sees which support was added
      const lines = e.body.split(/(?<=[.;])\s+|\s(?=[-*]\s)/).filter((s) => /model|support|arch|new |add/i.test(s)).join(' ');
      return { id: `fw:${repo}:${e.link}`, source: repo, kind: 'framework' as Kind, title: `${repo} ${e.title}`, url: e.link, published: e.date, text: short(lines || e.body, 1400) };
    }) });
  if (THIRD_PARTY_CATALOG && !THIRD_PARTY_CATALOG.startsWith('__')) t.push({ name: 'Third-party API catalog', key: `api:${THIRD_PARTY_CATALOG}`, run: async () => {
    const j = await fetchJson(THIRD_PARTY_CATALOG, 40_000);
    return ((j?.data ?? []) as any[]).filter((m) => m?.id).map((m) => {
      const id = String(m.id).split(':')[0];
      return { id: `api:${id}`, source: `Third-party API (${new URL(THIRD_PARTY_CATALOG).hostname})`, kind: 'api_listing' as Kind, title: `${m.name ?? id} (${id})`, url: THIRD_PARTY_MODEL_PAGE.includes('{id}') ? THIRD_PARTY_MODEL_PAGE.replace('{id}', id) : THIRD_PARTY_CATALOG, published: isoOr(m.created), text: short(m.description, 300) };
    });
  } });
  if (WATCH_ARXIV) t.push({ name: 'arXiv', key: 'arxiv', run: async () => {
    const q = encodeURIComponent('(cat:cs.CL OR cat:cs.LG OR cat:cs.AI OR cat:cs.CV) AND (ti:"technical report" OR ti:"model card" OR ti:"system card")');
    const xml = await rawText(`https://export.arxiv.org/api/query?search_query=${q}&sortBy=submittedDate&sortOrder=descending&max_results=${ITEMS_PER_SOURCE}`, 60_000);
    return parseFeed(xml).map((e) => ({ id: `arxiv:${e.link.replace(/v\d+$/, '')}`, source: 'arXiv', kind: 'paper' as Kind, title: e.title, url: e.link, published: e.date, text: short(e.body, 300) }));
  } });
  return t;
}

// ----- Judge -----
const JUDGE_SYSTEM = `You are the judge for a model release radar. You get items that appeared for the first time on public sources: lab blogs and news pages, posts from official lab X accounts, new model ids in lab API model lists, new repos in official Hugging Face and GitHub organisations, inference framework release notes, a third-party API catalog, and papers. For each item decide whether it is evidence that a model was released.
Rules:
- release=true only for a new version of a model, a new model family, a new modality model, or a new architecture (new structure such as attention, MoE or state space designs). The item must say the model is released or available now (a preview counts). Teasers without a named model, "coming soon", rumours, leaks, "reportedly", speculation, and benchmarks of unreleased models are release=false.
- An item that only shows, uses, demos, benchmarks or discusses a model without announcing its launch is release=false (showcase posts, case studies, customer stories, tutorials). A model id in a lab API model list or a new official repo is judged by the model it names.
- tier="major" when the release comes from one of the watched labs listed below and is a new version, family or architecture. tier="minor" for small research models, data-only checkpoint refreshes, quantised or converted copies, third-party fine-tunes, adapters, datasets, evals, demos, SDKs or tools, product features without a new model, price changes, and re-listings of old models. If unsure, use "minor".
- lab: the exact watched lab name that made the model, or "" if none.
- event_key: one key per release, lowercase "lab/series-version", e.g. "northwind/atlas-3.5". All sizes, base/instruct/thinking variants, quantised copies and all sources of the same release share one key. If a known event matches, reuse its key exactly.
- event_name: series plus version for display (e.g. "Atlas 3.5"), not a single size or variant.
- change: new_version | new_family | new_architecture.
- status: what this item shows. announced = official announcement; api = callable through an API; weights = official open weights; framework = inference framework support; paper = paper or technical report.
- summary: one plain English sentence (max 25 words) about the model itself: version, modality, architecture, sizes, context as stated in the source. No speculation, no dashes.
- One item may name several models (a framework release adding several); output one object per model with the same i.
Output {"verdicts":[...]} with objects only for release=true items (major and minor). Fields: i, release, tier, event_key, event_name, lab, change, status, summary. No releases: {"verdicts":[]}.`;

async function judge(batch: Item[], known: { key: string; name: string }[]): Promise<Verdict[]> {
  const out = await modelJson(JUDGE_SYSTEM, {
    watched_labs: LABS.map((l) => l.name),
    known_events: known,
    items: batch.map((b, i) => ({ i, source: b.source, kind: b.kind, lab: b.lab, title: b.title, url: b.url, published: b.published, text: b.text })),
  }, 8000);
  if (!out || !Array.isArray(out.verdicts)) throw new Error('judge returned no verdicts');
  return (out.verdicts as Verdict[]).filter((v) => Number.isInteger(v.i) && v.i >= 0 && v.i < batch.length);
}

// ----- Heat -----
async function xHeat(name: string): Promise<Heat['x']> {
  const since = new Date(NOW.getTime() - 864e5).toISOString().slice(0, 10);
  const out = await data('treg.x.search.posts', { q: `"${name}" since:${since}` });
  const posts = ((out?.posts ?? []) as any[]).map((p) => ({
    t: Date.parse(isoOr(p.createdUtc ?? p.createdAt) ?? ''), likes: num(p.likeCount ?? p.favorite_count) ?? 0, views: num(p.viewCount ?? p.views) ?? 0,
    handle: String(p.authorUsername ?? p.author?.userName ?? ''), url: String(p.url || `https://x.com/i/status/${p.id}`),
  })).filter((p) => Number.isFinite(p.t) && NOW.getTime() - p.t <= 864e5);
  const top = [...posts].sort((a, b) => b.likes - a.likes)[0];
  return { n: posts.length, likes: posts.reduce((a, p) => a + p.likes, 0), views: posts.reduce((a, p) => a + p.views, 0), top: top ? { handle: top.handle, url: top.url, likes: top.likes } : undefined };
}
async function hnHeat(name: string, sinceMs: number): Promise<Heat['hn']> {
  const j = await fetchJson(`https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(name)}&numericFilters=${encodeURIComponent(`created_at_i>${Math.floor(sinceMs / 1000)}`)}`, 20_000);
  const hits = ((j?.hits ?? []) as any[]).filter((h) => String(h.title ?? '').toLowerCase().includes(name.toLowerCase()));
  const top = [...hits].sort((a, b) => (b.points || 0) - (a.points || 0))[0];
  return { n: hits.length, top: top ? { title: String(top.title), url: `https://news.ycombinator.com/item?id=${top.objectID}`, points: top.points || 0, comments: top.num_comments || 0 } : undefined };
}
async function hfHeat(e: Ev): Promise<NonNullable<Heat['hf']>> {
  const repos = [...new Set(e.evidence.filter((x) => x.kind === 'weights').map((x) => x.url.match(/huggingface\.co\/([^/?#]+\/[^/?#]+)/)?.[1]).filter((x): x is string => !!x))].slice(0, 3);
  const out: NonNullable<Heat['hf']> = [];
  for (const repo of repos) { try { const j = await fetchJson(`https://huggingface.co/api/models/${repo}`, 15_000); out.push({ repo, likes: j.likes || 0, downloads: j.downloads || 0 }); } catch { /* one repo missing is fine */ } }
  return out;
}
/** Measure heat for one event and schedule the next refresh: hourly for 24 hours, every 6 hours until day 7, then stop. */
async function refreshHeat(e: Ev, gaps: string[]): Promise<boolean> {
  const name = e.name.replace(/\s+/g, ' ').trim();
  const [x, hn, hf] = await Promise.all([
    xHeat(name).catch((err) => { gaps.push(`heat X for ${name}: ${short(err?.message, 60)}`); return undefined; }),
    hnHeat(name, Date.parse(e.firstSeen) - 2 * 864e5).catch(() => undefined),
    hfHeat(e).catch(() => []),
  ]);
  if (!x && !hn && !hf.length) return false;
  const hfLikes = hf.reduce((a, r) => a + r.likes, 0);
  const score = Math.round((x?.likes ?? 0) / 10 + (hn?.top?.points ?? 0) + (hn?.top?.comments ?? 0) / 2 + hfLikes);
  const level = (x?.top?.likes ?? 0) >= HIGH.xTopLikes || (hn?.top?.points ?? 0) >= HIGH.hnPoints || score >= HIGH.score ? 'High'
    : (x?.likes ?? 0) >= MEDIUM.xLikes || (hn?.top?.points ?? 0) >= MEDIUM.hnPoints || score >= MEDIUM.score ? 'Medium' : 'Low';
  e.heat = { at: NOW.toISOString(), level, score, prevScore: e.heat?.score, x, hn, hf };
  const age = NOW.getTime() - Date.parse(e.postedAt ?? e.firstSeen);
  e.heatNext = age < 864e5 ? NOW.getTime() + 3600e3 - 60e3 : age < 7 * 864e5 ? NOW.getTime() + 6 * 3600e3 - 60e3 : Number.MAX_SAFE_INTEGER;
  return true;
}
function heatLines(h?: Heat): string[] {
  if (!h) return [];
  const trend = h.prevScore === undefined ? '' : h.score > h.prevScore * 1.2 ? ', rising' : h.score < h.prevScore * 0.8 ? ', cooling' : ', steady';
  const out = [`**Live heat: ${h.level}** (as of ${when(h.at)}${trend})`];
  if (h.x) out.push(`- X, top posts of the last 24 hours (${h.x.n} sampled): ${fmt(h.x.views)} views, ${fmt(h.x.likes)} likes${h.x.top ? `; top [@${md(h.x.top.handle)}](${h.x.top.url}) ${fmt(h.x.top.likes)} likes` : ''}`);
  if (h.hn?.top) out.push(`- Hacker News: ${h.hn.n} stories, top [${md(short(cleanModelText(h.hn.top.title), 60))}](${h.hn.top.url}) ${h.hn.top.points} points, ${h.hn.top.comments} comments`);
  for (const r of h.hf ?? []) out.push(`- Hugging Face [${r.repo}](https://huggingface.co/${r.repo}): ${fmt(r.likes)} likes, ${fmt(r.downloads)} downloads`);
  return out;
}

// ----- Messages -----
// The judge's name, key and summary are model text and post and page titles are untrusted text: all go through
// cleanModelText, so every link in a message is a source URL from the code. Repo and model ids are shown as listed.
const evName = (e: Ev) => cleanModelText(e.name) || e.key;
const title = (e: Ev) => md(evName(e).toLowerCase().startsWith(e.lab.toLowerCase()) ? evName(e) : `${e.lab} ${evName(e)}`);
const srcTitle = (kind: Kind, t: string) => md(short(kind === 'weights' || kind === 'github_repo' || kind === 'catalog' ? t : cleanModelText(t), 70));
function eventMessage(e: Ev): string {
  const status = STATUS_ORDER.filter((s) => e.status.includes(s)).map((s) => STATUS_LABEL[s]);
  const sources: string[] = [];
  for (const k of Object.keys(KIND_LABEL) as Kind[]) {
    const xs = e.evidence.filter((x) => x.kind === k).sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')));
    if (!xs.length) continue;
    const shown = xs.slice(0, 2).map((x) => `[${srcTitle(x.kind, x.title) || 'source'}](${x.url})${x.at ? ` (${when(x.at)})` : ''}`).join(', ');
    sources.push(`- ${KIND_LABEL[k]}: ${shown}${xs.length > 2 ? ` and ${xs.length - 2} more` : ''}`);
  }
  return [
    `**New model: ${title(e)}** (${CHANGE_LABEL[e.change] ?? 'new model'})`,
    `Status: ${status.join(', ') || 'seen'}`,
    cleanModelText(e.summary),
    '',
    ...heatLines(e.heat),
    '',
    '**Original sources**',
    ...sources,
    '',
    `Event \`${cleanModelText(e.key)}\` | first seen ${when(e.firstSeen)}`,
  ].join('\n').replace(/\n{3,}/g, '\n\n');
}
const statusOf = (it: Item, v: Verdict): string =>
  it.kind === 'catalog' || it.kind === 'api_listing' ? 'api' : it.kind === 'weights' ? 'weights' : it.kind === 'framework' ? 'framework' : it.kind === 'paper' ? 'paper'
    : it.kind === 'github_repo' ? (['weights', 'paper'].includes(v.status) ? v.status : 'announced') : 'announced'; // a code-only repo is not open weights
const canon = (k: string) => k.toLowerCase().replace(/[^a-z0-9./]/g, '');

// ----- Main -----
const gaps: string[] = [];
const prev = await lastState();
const firstRun = !prev?.seen;
const seen: Record<string, number> = prev?.seen ?? {};
const events: Record<string, Ev> = prev?.events ?? {};
const nowMs = NOW.getTime();
const taskList = tasks();
const results = await pool(taskList, 6, async (t) => { try { return await t.run(); } catch (e) { gaps.push(`${t.name}: ${short((e as Error)?.message ?? e, 80)}`); return null; } });
// An undated item (a news page link, a model id in a list) is new only if its source was also read in the last 45 days,
// so it really appeared since. A source added later, or unreadable for longer, records its undated items as a baseline.
// State saved before this was tracked has no sourceOk: every source then counts as read.
const sourceOk: Record<string, number> = {};
const baseline = new Set<string>();
const dated = (it: Item) => Number.isFinite(Date.parse(it.published ?? ''));
taskList.forEach((t, i) => {
  const last: number | undefined = prev?.sourceOk ? prev.sourceOk[t.key] : nowMs;
  const items = results[i];
  if (!items) { if (prev?.sourceOk?.[t.key]) sourceOk[t.key] = prev.sourceOk[t.key]; return; }
  if (!firstRun && (last === undefined || nowMs - last > SEEN_TTL_MS)) for (const it of items) if (!dated(it)) baseline.add(it.id);
  sourceOk[t.key] = nowMs;
});
const byId = new Map<string, Item>();
for (const it of results.flat()) if (it && !byId.has(it.id)) byId.set(it.id, it);
const all = [...byId.values()];
if (!all.length) throw new Error(`every source failed: ${gaps.join('; ')}`);

const fresh = all.filter((it) => {
  if (seen[it.id] || baseline.has(it.id)) return false;
  const t = it.published ? Date.parse(it.published) : NaN;
  if (firstRun) return FIRST_RUN_LOOKBACK_HOURS > 0 && Number.isFinite(t) && nowMs - t <= FIRST_RUN_LOOKBACK_HOURS * 3600e3;
  return !(Number.isFinite(t) && nowMs - t > NEW_WINDOW_MS);
});
const toJudge = fresh.slice(0, JUDGE_BATCH * MAX_JUDGE_BATCHES);
const retryLater = new Set(fresh.slice(toJudge.length).map((x) => x.id)); // over the cap: judged next run

const known = Object.values(events).map((e) => ({ key: e.key, name: e.name }));
const verdicts: { it: Item; v: Verdict }[] = [];
for (let i = 0; i < toJudge.length; i += JUDGE_BATCH) {
  const batch = toJudge.slice(i, i + JUDGE_BATCH);
  try { for (const v of await judge(batch, known)) verdicts.push({ it: batch[v.i], v }); }
  catch (e) { for (const it of batch) retryLater.add(it.id); gaps.push(`judge (${batch.length} items, retried next run): ${short((e as Error)?.message, 80)}`); }
}
// Every item still listed this run is refreshed, so an item is forgotten only 45 days after its source stopped listing it.
for (const it of all) if (!retryLater.has(it.id)) seen[it.id] = nowMs;
for (const [k, t] of Object.entries(seen)) if (nowMs - t > SEEN_TTL_MS) delete seen[k];

// Merge verdicts into events: one event per release, evidence accumulates on it.
const labByLower = new Map(LABS.map((l) => [l.name.toLowerCase(), l.name]));
const keyByCanon = new Map(Object.keys(events).map((k) => [canon(k), k]));
let minor = 0;
for (const { it, v } of verdicts) {
  if (!v.release) continue;
  const lab = labByLower.get(String(v.lab ?? '').toLowerCase()) ?? (FIRST_PARTY_KINDS.includes(it.kind) ? it.lab : undefined);
  if (v.tier !== 'major' || !v.event_key || !lab) { minor++; continue; }
  const raw = v.event_key.toLowerCase().trim();
  const key = keyByCanon.get(canon(raw)) ?? raw;
  keyByCanon.set(canon(raw), key);
  // First-party means the lab's own source about the lab's own model; a lab blog about another lab's model only supports.
  const firstParty = FIRST_PARTY_KINDS.includes(it.kind) && it.lab === lab;
  const st = statusOf(it, v);
  let e = events[key];
  if (!e) e = events[key] = { key, lab, name: v.event_name || key, change: v.change, summary: v.summary, status: [], evidence: [], firstSeen: NOW.toISOString(), updated: NOW.toISOString(), notes: [] };
  if (e.evidence.some((x) => x.url === it.url && x.title === it.title)) continue;
  e.evidence.push({ kind: it.kind, source: it.source, title: it.title, url: it.url, at: it.published, firstParty });
  e.updated = NOW.toISOString();
  if (v.change === 'new_architecture') e.change = 'new_architecture';
  if (!e.summary && v.summary) e.summary = v.summary;
  if (!e.status.includes(st)) {
    e.status.push(st);
    if (e.postedAt) e.notes.push(`now ${STATUS_LABEL[st]} (source: [${srcTitle(it.kind, it.title) || 'source'}](${it.url})).`);
  }
}

// Events with only supporting evidence wait for first-party evidence, then are dropped.
const hasFirstParty = (e: Ev) => e.evidence.some((x) => x.firstParty);
let held = 0;
for (const [k, e] of Object.entries(events)) {
  if (e.postedAt || hasFirstParty(e)) continue;
  if (nowMs - Date.parse(e.firstSeen) > HOLD_MS) delete events[k]; else held++;
}
for (const [k, e] of Object.entries(events)) if (nowMs - Date.parse(e.updated) > EVENT_TTL_MS) delete events[k]; // a quiet event is forgotten after 30 days

const snapshot = () => ({ seen, events, sourceOk, lastRun: NOW.toISOString() });
const footer = gaps.length ? `\n\n_Sources unavailable this run: ${gaps.map((g) => md(short(g, 90))).join('; ')}_` : '';
let heatBudget = MAX_HEAT_REFRESH;
let postError: unknown = null;
const opened: string[] = []; // keys
const deferred: string[] = [];

// 1) Open one message per new event (oldest first), heat measured just before posting.
const pending = Object.values(events).filter((e) => !e.postedAt && hasFirstParty(e)).sort((a, b) => a.firstSeen.localeCompare(b.firstSeen));
for (const e of pending) {
  if (opened.length >= MAX_NEW_POSTS || postError) { deferred.push(e.name); continue; }
  if (heatBudget > 0) { heatBudget--; if (await refreshHeat(e, gaps).catch(() => false)) e.hotNoted = e.heat?.level === 'High'; }
  try {
    await post(eventMessage(e) + (opened.length === 0 ? footer : ''));
    e.postedAt = NOW.toISOString();
    e.notes = [];
    opened.push(e.key);
    await saveState(snapshot()); // saved after each post, so a later failure never reposts this event
  } catch (err) { postError = err; deferred.push(e.name); }
}

// 2) Heat refresh for events already posted and due. Heat changes stay in state; only the first time an event
//    reaches High becomes a follow-up line.
const due = Object.values(events).filter((e) => e.postedAt && !opened.includes(e.key) && (e.heatNext ?? 0) <= nowMs).sort((a, b) => (a.heatNext ?? 0) - (b.heatNext ?? 0));
for (const e of due) {
  if (heatBudget <= 0) break;
  heatBudget--;
  if (!(await refreshHeat(e, gaps).catch(() => false))) continue;
  if (e.heat?.level === 'High' && !e.hotNoted) {
    e.hotNoted = true;
    const h = e.heat;
    const top = h.x?.top ? ` (top post [@${md(h.x.top.handle)}](${h.x.top.url}), ${fmt(h.x.top.likes)} likes)` : h.hn?.top ? ` (top HN story [${md(short(cleanModelText(h.hn.top.title), 60))}](${h.hn.top.url}), ${h.hn.top.points} points)` : '';
    e.notes.push(`heat reached High${top}.`);
  }
}

// 3) One follow-up message carrying every update line of this run, each naming its event.
const withNotes = Object.values(events).filter((e) => e.postedAt && e.notes.length);
if (withNotes.length && !postError) {
  const lines = withNotes.map((e) => `- **${title(e)}** (\`${cleanModelText(e.key)}\`): ${e.notes.join(' ')}${e.heat && !e.notes.some((n) => n.startsWith('heat')) ? ` Heat: ${e.heat.level}.` : ''}`);
  try {
    await post(['**Model release updates**', ...lines].join('\n') + (opened.length ? '' : footer));
    for (const e of withNotes) e.notes = [];
  } catch (err) { postError = err; }
}

await saveState(snapshot()); // notes that failed to post stay in state and go out next run
console.log(JSON.stringify({
  firstRun, sources: taskList.length, sourceErrors: gaps.length, items: all.length, baselineUndated: baseline.size, fresh: fresh.length, judged: toJudge.length,
  majorVerdicts: verdicts.filter(({ v }) => v.release && v.tier === 'major').length, minorOrUnwatched: minor,
  opened, deferred, updates: withNotes.map((e) => e.name), heldForFirstParty: held, gaps,
}, null, 1));
if (postError) throw postError; // the run shows as failed; unposted events and notes are retried next run
