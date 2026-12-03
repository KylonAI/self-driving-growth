// ===== Shared helpers: identical in every template in this folder (see ../../SKILL.md). =====
// Fill every __PLACEHOLDER__ before saving. Never paste a credential value into the code: the Automation runtime
// injects its own credential, and X or analytics keys arrive as environment variables from a Connection.
import { ctx, state, sendMessage } from '@kylon/workflow-sdk';

const WS = '__WORKSPACE_ID__';
const CAL = '__LAUNCH_CALENDAR_APP_ID__'; // the Launch Calendar App (skills/launch-calendar-template-source)
const ROOM = '__LAUNCH_ROOM_ID__'; // the Room the Launch Calendar lives in; record threads and messages go here
const RUNTIME_CREDENTIAL_ENV = '__RUNTIME_CREDENTIAL_ENV__'; // variable name from `workflow help` (Data APIs)
// Rehearsal switch: true reads everything (the calendar, X, analytics, last run's state) and writes nothing: no
// calendar writes, no X posts, no messages or cards, no saved state. Each skipped write is logged instead.
const DRY_RUN = true; // ships on: switch to false after the first reviewed run

const P2 = (process.env.P2_API_BASE || '').replace(/\/$/, '');
const runtimeIdentity = (): string => process.env[RUNTIME_CREDENTIAL_ENV] || '';
const authHeaders = () => Object.fromEntries([['Authorization', 'Bearer ' + runtimeIdentity()]]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOW = new Date(ctx.now()).getTime();

/** Call the Launch Calendar App's API. A 404 returns null: "not found" is an answer, not a failure. */
async function cal(method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<any> {
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] calendar', method, path, JSON.stringify(body ?? null).slice(0, 1500));
    return { dry_run: true };
  }
  const r = await fetch(`${P2}/workspaces/${WS}/apps/${CAL}/api`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, path, query, ...(body !== undefined ? { body } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  const resp = j?.result?.response ?? j?.response;
  if (resp?.status === 404) return null;
  if (!r.ok || !resp?.ok) throw new Error(`calendar ${method} ${path}: ${r.status}/${resp?.status ?? ''} ${JSON.stringify(resp?.body ?? resp?.text ?? '').slice(0, 200)}`);
  return resp.body;
}

/** Read every record of a calendar entity, page by page. */
async function listAll(entity: 'launches' | 'launch_clicks' | 'launch_creators'): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const b = await cal('GET', `/api/kylon/entities/${entity}/records`, undefined, { limit: '200', ...(cursor ? { cursor } : {}) });
    out.push(...(b?.records ?? []));
    if (!b?.pagination?.has_more) return out;
    cursor = b.pagination.next_cursor;
  }
  throw new Error(`${entity}: pagination did not end`);
}

/** Workspace REST (messages, threads). POSTs are never retried, so nothing is posted twice. */
async function workspace(method: string, path: string, body?: unknown): Promise<any> {
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] workspace', method, path.split('?')[0], JSON.stringify(body ?? null).slice(0, 1500));
    return { dry_run: true };
  }
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${P2}/workspaces/${WS}${path}`, {
      method,
      headers: { ...authHeaders(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (r.ok) return r.status === 204 ? {} : r.json().catch(() => ({}));
    if (method === 'GET' && (r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
    throw new Error(`workspace ${method} ${path.split('?')[0]} -> ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
}

/** Root message id from a thread-create response (field names differ between versions; log one on the rehearsal). */
function rootIdOf(b: any): string | null {
  const c = [b?.rootMessageId, b?.root_message_id, b?.thread?.rootMessageId, b?.thread?.root_message_id, b?.thread?.id, b?.message?.parentId, b?.message?.parent_id];
  return (c.find((x) => typeof x === 'string' && x) as string) || null;
}

/** Post a card in a calendar record's own thread (the thread is created on first use). */
async function cardInRecordThread(entity: string, recordId: string, fallback: string, blocks: unknown[]) {
  const target = [CAL, entity, recordId].map(encodeURIComponent).join('/');
  const t = await workspace('POST', `/rooms/${ROOM}/agent/threads`, { target_type: 'app_record', target_id: target, text: fallback.split('\n')[0] });
  if (DRY_RUN) { console.log('[dry-run] card', JSON.stringify(blocks).slice(0, 1500)); return; }
  const root = rootIdOf(t);
  if (!root) throw new Error('record thread root missing');
  await workspace('POST', `/rooms/${ROOM}/messages/ui`, { fallback_text: fallback, blocks, parent_id: root });
}

/** Link to a calendar record's thread, for messages. */
const recordLink = (entity: string, recordId: string, label: string) =>
  `[${label.replace(/[[\]]/g, '')}](/workspaces/${WS}/rooms/${ROOM}/threads/pending/app_record/${encodeURIComponent(`${CAL}/${entity}/${recordId}`)})`;

/** Last run's saved state, or an empty object on the first run. */
async function lastState(): Promise<any> {
  const g: any = await state.get({ view: 'latest' });
  return g?.found && g.state ? g.state : {};
}
/** Save this run's state; a dry run never saves. A save that is not confirmed fails the run. */
async function saveState(value: Record<string, unknown>) {
  if (DRY_RUN) { console.log('[dry-run] state not saved', JSON.stringify(value).slice(0, 300)); return; }
  const s: any = await state.set(value);
  if (!s?.saved) throw new Error('state not saved');
}
/** Post one message in this Automation's Room; a dry run prints it instead. */
async function post(text: string) {
  if (DRY_RUN) { console.log('[dry-run] message not posted:\n' + text); return; }
  await sendMessage(text); // a failed post fails the run, so it shows in run history
}
// ===== End of shared helpers. =====

// ===== Quote graph: who quoted a launch post, how far each quote reached, and who quoted the quotes. =====
// For each X launch marked Posted with a post link, at 1, 6, 24, 72 and 168 hours after the post, reads every public
// quote of the post and the quotes of its most viewed quotes (second level). Builds two graphs: the cumulative views of
// quotes by minutes since the post, and who quoted whom. Writes the numbers back: each creator row of the launch whose
// account quoted it gets its quote link, views, likes, replies and time; the launch's `data_note` gets one Quote graph
// line (only when that field is empty or already holds a Quote graph line). One card in the launch's thread per
// checkpoint. Read only on X; nothing is posted, liked or reposted there.
// Note: views are the counts at read time, placed at each quote's post time, so the curve shows where the reach came
// from, not how it grew minute by minute.
// Schedule: cron "45 * * * *" (hourly). Guide: ../../references/quote-graph.md.
import { proxy } from '@kylon/workflow-sdk';

const CHECKPOINTS_H = [1, 6, 24, 72, 168];
const LATE_GRACE_MS = 3 * 3600_000;   // on first sight, a checkpoint more than 3 hours past is skipped, not back-filled
const MAX_PAGES = 10;                 // quote pages read for the launch post (about 20 quotes a page)
const SECOND_LEVEL = 8;               // most viewed quotes whose own quotes are read
const SECOND_PAGES = 2;
const CURVE_MIN = [15, 30, 60, 120, 240, 480, 1440, 2880, 4320, 10080];

/** One public-data read through the Kylon data catalog. Retried once. */
async function data(endpoint: string, params: Record<string, unknown>): Promise<any> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return (await proxy.treg(endpoint, { body: params, timeoutMs: 120_000 })).output; } catch (e) { last = e; await sleep(4000); }
  }
  throw new Error(`${endpoint}: ${String((last as any)?.message ?? last).slice(0, 200)}`);
}

type Quote = { id: string; handle: string; followers: number | null; views: number; likes: number; replies: number; quotes: number; at: number; of: string };
const n0 = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Every public quote of one post, newest first, up to `pages` pages. */
async function quotesOf(postId: string, pages: number): Promise<{ list: Quote[]; complete: boolean }> {
  const out: Quote[] = [];
  let cursor: string | undefined;
  for (let p = 0; p < pages; p++) {
    const res = await data('anyapi.x.search.posts', { query: `quoted_tweet_id:${postId}`, limit: 20, queryType: 'Latest', ...(cursor ? { cursor } : {}) });
    const d = res?.data ?? res;
    const items: any[] = d?.items ?? d?.tweets;
    if (!Array.isArray(items)) throw new Error('unexpected X search shape'); // a failed read never counts as "no quotes"
    for (const t of items) {
      const id = String(t?.id ?? '');
      const handle = String(t?.authorUsername ?? t?.author?.userName ?? '');
      if (!/^\d+$/.test(id) || !handle) continue;
      out.push({ id, handle, followers: numOrNull(t.authorFollowers ?? t.author?.followers), views: n0(t.viewCount), likes: n0(t.likeCount),
        replies: n0(t.replyCount), quotes: n0(t.quoteCount), at: postMs(id), of: postId });
    }
    const next = d?.nextCursor ?? d?.next_cursor;
    if (!items.length || !next || next === cursor) return { list: out, complete: true };
    cursor = String(next);
  }
  return { list: out, complete: false };
}
const postMs = (id: string) => Number((BigInt(id) >> 22n) + 1288834974657n); // X ids carry the post time
const tidOf = (u: unknown) => String(u ?? '').match(/status\/(\d+)/)?.[1] ?? null;
const handleIn = (u: unknown) => String(u ?? '').match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/)?.[1]?.toLowerCase() ?? null;
const fmt = (n: number | null | undefined) => (n == null ? 'n/a' : n >= 10_000 ? `${Math.round(n / 1000)}k` : Math.round(n).toLocaleString('en-US'));
const shortTitle = (t: string) => { const s = String(t ?? '').split(/[:(]/)[0].trim(); return s.length > 40 ? s.slice(0, 40) : s; };
const label = (m: number) => (m < 60 ? `${m}m` : m < 1440 ? `${m / 60}h` : `${m / 1440}d`);

// ---------- main ----------
const S = await lastState();
S.launches = S.launches ?? {};
// Launches past their last checkpoint are never read again; drop them from state after 9 days.
for (const tid of Object.keys(S.launches)) if (/^\d+$/.test(tid) && NOW - postMs(tid) > 9 * 86_400_000) delete S.launches[tid];
const launches = await listAll('launches');
const rows = await listAll('launch_creators');
let cards = 0, wrote = 0, failures = 0;
for (const rec of launches.filter((r) => r.data?.status === 'posted' && (r.data?.platform ?? 'x') === 'x' && tidOf(r.data?.post_url))) {
  const tid = tidOf(rec.data.post_url)!;
  const at = postMs(tid);
  try {
    if (at > NOW || (NOW - at > 8 * 86_400_000 && !S.launches[tid])) continue;
    let L = S.launches[tid];
    if (!L) { L = S.launches[tid] = { done: {} }; for (const h of CHECKPOINTS_H) if (at + h * 3600_000 < NOW - LATE_GRACE_MS) L.done[h] = 'skipped'; }
    // When several checkpoints passed since the last run (a pause, an outage), report the latest one only.
    const passed = CHECKPOINTS_H.filter((h) => !L.done[h] && NOW >= at + h * 3600_000);
    const due = passed[passed.length - 1];
    if (!due) continue;

    // First level, then the quotes of the most viewed quotes.
    const first = await quotesOf(tid, MAX_PAGES);
    const gaps: string[] = first.complete ? [] : [`only the newest ${first.list.length} quotes were read`];
    const second: Quote[] = [];
    for (const q of [...first.list].filter((q) => q.quotes > 0).sort((a, b) => b.views - a.views).slice(0, SECOND_LEVEL)) {
      try { second.push(...(await quotesOf(q.id, SECOND_PAGES)).list); } catch (e) { gaps.push(`second level for one quote failed (${String((e as Error).message).slice(0, 50)})`); }
    }
    const all = [...first.list, ...second];
    const totalViews = all.reduce((s, q) => s + q.views, 0);
    const firstViews = first.list.reduce((s, q) => s + q.views, 0);
    const curve = CURVE_MIN.filter((m) => at + m * 60_000 <= NOW + 60_000 || m === CURVE_MIN[0])
      .map((m) => ({ m, views: all.filter((q) => q.at <= at + m * 60_000).reduce((s, q) => s + q.views, 0) }));
    const firstHourShare = totalViews ? Math.round((all.filter((q) => q.at <= at + 3_600_000).reduce((s, q) => s + q.views, 0) / totalViews) * 1000) / 10 : null;
    // Who quoted whom: the launch author is the root; a second-level quote points at the first-level quote it quoted.
    const author = handleIn(rec.data.post_url) ?? 'launch';
    const handleById = new Map<string, string>([[tid, author]]);
    for (const q of first.list) handleById.set(q.id, q.handle);
    const edges = all.map((q) => ({ from: q.handle, to: handleById.get(q.of) ?? '?', views: q.views }));
    const hubs = first.list.map((q) => ({ q, kids: second.filter((s) => s.of === q.id) })).filter((h) => h.kids.length)
      .sort((a, b) => b.kids.reduce((s, k) => s + k.views, 0) - a.kids.reduce((s, k) => s + k.views, 0)).slice(0, 5);

    // Write back: creator rows of this launch whose account quoted it.
    const best = new Map<string, Quote>();
    for (const q of first.list) { const k = q.handle.toLowerCase(); if (!best.has(k) || best.get(k)!.views < q.views) best.set(k, q); }
    let partnerQuotes = 0;
    for (const r of rows.filter((r) => r.data?.launch_id === rec.record_id)) {
      const rowTid = tidOf(r.data?.post_url);
      const h = handleIn(r.data?.profile_url) ?? String(r.data?.creator ?? '').trim().replace(/^@/, '').toLowerCase();
      const q = (rowTid && first.list.find((x) => x.id === rowTid)) || (!rowTid ? best.get(h) : undefined);
      if (!q) continue;
      partnerQuotes++;
      const d: Record<string, unknown> = { views: q.views, likes: q.likes, comments: q.replies, metrics_at: new Date(NOW).toISOString() };
      if (!rowTid) d.post_url = `https://x.com/${q.handle}/status/${q.id}`;
      if (!r.data?.published_at) d.published_at = new Date(q.at).toISOString();
      await cal('PATCH', `/api/kylon/entities/launch_creators/records/${r.record_id}`, { data: d });
      wrote++;
    }
    const note = `Quote graph (${new Date(NOW).toISOString().slice(0, 16)}Z, ${due}h): ${first.list.length} quotes, ${second.length} quotes of quotes, ${fmt(totalViews)} quote views, ${firstHourShare ?? 'n/a'}% in the first hour.`;
    const current = String(rec.data?.data_note ?? '').trim();
    if (!current || current.startsWith('Quote graph')) { await cal('PATCH', `/api/launches/${rec.record_id}`, { data: { data_note: note } }); wrote++; }

    // Card.
    const url = `https://x.com/${author}/status/${tid}`;
    const top = [...first.list].sort((a, b) => b.views - a.views).slice(0, 5)
      .map((q) => `- [@${q.handle}](https://x.com/${q.handle}/status/${q.id}) · ${fmt(q.views)} views · ${fmt(q.likes)} likes`);
    const hubLines = hubs.map((h) => `- @${h.q.handle} was quoted by ${h.kids.length} (${fmt(h.kids.reduce((s, k) => s + k.views, 0))} views)`);
    const fallback = `${shortTitle(rec.data.title)}, ${due}h: ${first.list.length} quotes, ${fmt(totalViews)} quote views. ${url}`;
    const blocks = [
      { type: 'markdown', content: `**${shortTitle(rec.data.title)}** · quote graph ${due} hour${due === 1 ? '' : 's'} after posting · [open the post](${url})` },
      { type: 'stats', items: [
        { label: 'Quotes', value: fmt(first.list.length), hint: `${fmt(second.length)} quotes of quotes` },
        { label: 'Quote views', value: fmt(totalViews), hint: `${fmt(firstViews)} on direct quotes` },
        { label: 'First hour', value: firstHourShare == null ? 'n/a' : `${firstHourShare}%`, hint: 'share of quote views' },
        { label: 'Partner quotes', value: fmt(partnerQuotes), hint: 'rows updated' },
      ] },
      { type: 'markdown', content: [
        `Cumulative quote views: ${curve.map((c) => `${label(c.m)} ${fmt(c.views)}`).join(' · ')}`,
        top.length ? '**Most viewed quotes**\n' + top.join('\n') : 'No quotes yet.',
        hubLines.length ? '**Quotes that were quoted**\n' + hubLines.join('\n') : '',
        gaps.length ? `_Gaps: ${gaps.join('; ')}._` : '',
      ].filter(Boolean).join('\n') },
    ];
    await cardInRecordThread('launches', rec.record_id, fallback, blocks);
    cards++;
    for (const h of passed) L.done[h] = h === due ? NOW : 'skipped';
    L.last = { quotes: first.list.length, second: second.length, views: totalViews, curve, edges: edges.slice(0, 200) };
    await saveState(S); // right after the card, so a later launch failing never posts this card again
  } catch (e) {
    failures++;
    console.error(`launch ${tid}: ${String((e as Error).message).slice(0, 200)}`);
  }
}
await saveState(S);
console.log(JSON.stringify({ tracked: Object.keys(S.launches).length, cards, rows_written: wrote, failures }));
if (failures) { console.error(`RUN_FAILED ${failures} launch(es) failed; they are retried next hour`); process.exit(1); }
