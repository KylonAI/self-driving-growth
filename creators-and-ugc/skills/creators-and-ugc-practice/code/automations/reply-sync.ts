// ===== Shared helpers: identical in every template in this folder (see ../../SKILL.md). =====
// Fill every __PLACEHOLDER__ before saving. Never paste a credential value into the code: the Automation runtime
// injects its own credential, and mailboxes are reached through a Connection.
import { ctx, proxy, state, sendMessage } from '@kylon/workflow-sdk';

const WS = '__WORKSPACE_ID__';
const DESK = '__DEAL_DESK_APP_ID__'; // the deal desk App (skills/deal-desk-template-source)
const ROOM = '__CREATOR_ROOM_ID__'; // the Room the deal desk lives in; each creator's thread is bound to their record here
const MODEL = '__MODEL__'; // a fast Claude model for short reading tasks
const RUNTIME_CREDENTIAL_ENV = '__RUNTIME_CREDENTIAL_ENV__'; // variable name from `workflow help` (Data APIs)
// Rehearsal switch: true reads everything (the desk, the mailbox, public data, the model) and writes nothing: no desk
// writes, no messages or cards, no Connection tool that changes anything, no saved state. Each skipped write is logged.
const DRY_RUN = true; // ships on: switch to false after the first reviewed run

const PX = (process.env.PROXY_API_BASE || '').replace(/\/$/, '');
const P2 = (process.env.P2_API_BASE || '').replace(/\/$/, '');
const runtimeIdentity = (): string => process.env[RUNTIME_CREDENTIAL_ENV] || '';
const proxyHeaders = () => Object.fromEntries([['x-api-key', runtimeIdentity()]]);
const authHeaders = () => Object.fromEntries([['Authorization', 'Bearer ' + runtimeIdentity()]]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOW = new Date(ctx.now()).getTime();
const TODAY = new Date(NOW).toISOString().slice(0, 10);

/** Run one tool of a Connection (read tools only in these templates). Rate limits and server errors are retried. */
async function tool(connection: string, name: string, args: Record<string, unknown>): Promise<any> {
  if (DRY_RUN && /SEND|CREATE|DELETE|REPLY|UPDATE|PATCH|MODIFY|MOVE|TRASH|ADD_|REMOVE_/i.test(name)) {
    console.log('[dry-run] skipped tool', name);
    return { successful: true, data: {}, dry_run: true };
  }
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${PX}/proxy/tools/execute`, {
      method: 'POST',
      headers: { ...proxyHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ connection_id: connection, tool: name, arguments: args }),
      signal: AbortSignal.timeout(90_000),
    });
    if ((r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(3000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error(`${name} ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const b: any = await r.json();
    if (b?.successful === false) throw new Error(`${name}: ${String(b?.error ?? '').slice(0, 200)}`);
    return b;
  }
}

/** Call the deal desk App's API. A 404 returns null: "not found" is an answer, not a failure. */
async function desk(method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<any> {
  if (DRY_RUN && method !== 'GET') {
    console.log('[dry-run] desk', method, path, JSON.stringify(body ?? null).slice(0, 1500));
    return { dry_run: true };
  }
  const r = await fetch(`${P2}/workspaces/${WS}/apps/${DESK}/api`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, path, query, ...(body !== undefined ? { body } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  const resp = j?.result?.response ?? j?.response;
  if (resp?.status === 404) return null;
  if (!r.ok || !resp?.ok) throw new Error(`desk ${method} ${path}: ${r.status}/${resp?.status ?? ''} ${JSON.stringify(resp?.body ?? resp?.text ?? '').slice(0, 200)}`);
  return resp.body;
}

/** Every creator on the desk, page by page, as flat objects with their record id in `id`. */
async function creators(): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const b = await desk('GET', '/api/creators', undefined, { limit: '500', ...(cursor ? { cursor } : {}) });
    out.push(...(b?.records ?? []).map((r: any) => ({ ...(r.data ?? {}), id: r.record_id ?? r.data?.id })));
    if (!b?.pagination?.has_more) return out;
    cursor = b.pagination.next_cursor;
  }
  throw new Error('creators: pagination did not end');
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

/** Post text in a creator's own thread (bound to their desk record; created on first use). Returns the root id. */
async function postInCreatorThread(recordId: string, text: string, mentions: string[] = []): Promise<string | null> {
  const target = [DESK, 'creators', recordId].map(encodeURIComponent).join('/');
  const b = await workspace('POST', `/rooms/${ROOM}/agent/threads`, { target_type: 'app_record', target_id: target, text, mentions });
  return rootIdOf(b);
}

/** One tool-free model call over supplied material. Returns the parsed JSON object, or null. */
async function modelJson(system: string, input: unknown, maxTokens = 800): Promise<any | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await proxy.fetch('/proxy/anthropic-vertex/v1/messages', {
        method: 'POST',
        headers: { 'anthropic-version': '2023-06-01' },
        body: { model: MODEL, max_tokens: maxTokens, system: system + '\nReturn exactly one JSON object and nothing else.', messages: [{ role: 'user', content: JSON.stringify(input) }] },
        timeoutMs: 60_000,
      });
      const out: any = await res.json();
      const text = (out?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
      const a = text.indexOf('{');
      const z = text.lastIndexOf('}');
      if (a >= 0 && z > a) return JSON.parse(text.slice(a, z + 1));
    } catch (e) { if (attempt === 1) console.error('model', String(e).slice(0, 200)); }
    await sleep(3000);
  }
  return null;
}

/** Post one message in this Automation's Room; a dry run prints it instead. */
async function post(text: string) {
  if (DRY_RUN) { console.log('[dry-run] message not posted:\n' + text); return; }
  await sendMessage(text);
}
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
const money = (n: number | null | undefined) => (n == null ? 'n/a' : `$${Math.round(n).toLocaleString('en-US')}`);
const fmt = (n: number | null | undefined) => (n == null ? 'n/a' : Math.round(n).toLocaleString('en-US'));
// ===== End of shared helpers. =====

// Reply sync: every 30 minutes, creator replies in the outreach mailbox become desk activities and one line in the
// creator's own thread. A quote updates the creator's quote; the desk then shows the reply under Today for the owner
// to set the status. Read only on mail: nothing is sent, drafted, labelled or archived.
// Schedule: cron "*/30 * * * *". Guide: ../../references/replies-and-follow-ups.md.
const CONNECTION = '__MAILBOX_CONNECTION_ID__'; // the outreach mailbox's Gmail Connection
const MAILBOX = '__MAILBOX__'; // that mailbox's address, lowercase
const OUR_DOMAINS = __OUR_DOMAINS__; // e.g. ['northwind.example']: mail from these is never a creator reply
const LOOKBACK_DAYS = 3; // every run re-reads this window; message ids already handled are skipped
const USD_PER: Record<string, number> = {}; // optional fixed rates for other currencies, e.g. { JPY: 1 / 157 }

const READER = `You read one email a content creator (or their manager) sent in reply to a sponsorship inquiry.
Decide what it is and summarise it for the team.
- kind: "quote" when they state a price or rate for a sponsored video or post; "reply" when a person wrote back without a price
  (interest, questions, a decline, logistics); "auto" for out-of-office, ticket acknowledgements and other automatic replies.
- amount: for a quote, the price of a dedicated video if several formats are listed, else the main price, as a number; null otherwise.
- currency: ISO code of that price (USD when they write $ without another sign); null when there is no price.
- summary: one or two plain sentences on what they said: the price and format, conditions, questions. No guesses.
Return {"kind":"quote|reply|auto","amount":number|null,"currency":string|null,"summary":string}.`;

const BOUNCE = /(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i;
const BOUNCE_SUBJECT = /(undeliver|delivery status notification|delivery failure|returned mail|automatic reply|out of office|auto-?reply)/i;
const addrOf = (v: unknown) => (String(v ?? '').match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) ?? [''])[0].toLowerCase();
const ours = (email: string) => { const d = email.split('@')[1] ?? ''; return OUR_DOMAINS.some((x: string) => d === x || d.endsWith('.' + x)); };

/** Only what the sender wrote: earlier messages quoted below the reply are cut off. */
function ownWords(body: string): string {
  const cut = body.split(/\n\s*(?:On [^\n]{0,200}wrote:|-{2,}\s*Original Message|_{5,}|From: [^\n]+\n)/i)[0] ?? body;
  return cut.split('\n').filter((line) => !line.trim().startsWith('>')).join('\n').slice(0, 6000);
}
async function bodyOf(id: string): Promise<string> {
  const b: any = await tool(CONNECTION, 'GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID', { message_id: id, format: 'full' });
  return String(b?.data?.messageText ?? b?.data?.preview?.body ?? '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

const S = await lastState();
if (!DRY_RUN && S.lease_until && S.lease_until > Date.now()) { console.log('another run is still working; exit'); process.exit(0); }
const done: string[] = S.done ?? [];
const seen = new Set(done);
const tries: Record<string, number> = S.tries ?? {};
const threaded: string[] = S.threaded ?? []; // messages whose thread line is already posted
const save = (extra: Record<string, unknown> = {}) => saveState({ done: done.slice(-1000), tries, threaded: threaded.slice(-1000), ...extra });
await save({ lease_until: Date.now() + 25 * 60_000 }); // runs every 30 minutes; a second run waits for this one
const marker = (id: string) => `[mail ${id}]`;
/** Was this message already logged on the desk (a crash between the write and the state save)? */
async function alreadyLogged(creatorId: string, id: string): Promise<boolean> {
  const b = await desk('GET', '/api/activities', undefined, { creator_id: creatorId });
  return (b?.records ?? []).some((r: any) => String((r.data ?? r).summary ?? '').includes(marker(id)));
}
const byEmail = new Map<string, any>();
for (const c of await creators()) if (c.email) byEmail.set(String(c.email).toLowerCase(), c);

const since = Math.floor(NOW / 1000) - LOOKBACK_DAYS * 86400;
const inbox: any[] = [];
let pageToken: string | undefined;
for (let page = 0; page < 20; page++) {
  const b: any = await tool(CONNECTION, 'GMAIL_FETCH_EMAILS', { query: `after:${since} -in:chats -from:${MAILBOX}`, max_results: 100, include_payload: false, verbose: false, ...(pageToken ? { page_token: pageToken } : {}) });
  inbox.push(...(b?.data?.messages ?? []));
  pageToken = b?.data?.nextPageToken;
  if (!pageToken) break;
}

const counts: Record<string, number> = { matched: 0, logged: 0, quotes: 0, skipped_auto: 0, unmatched: 0, failed: 0 };
for (const m of inbox.sort((a, b) => Number(a.internalDate ?? 0) - Number(b.internalDate ?? 0))) {
  const id = String(m.messageId ?? m.id);
  if (seen.has(id)) continue;
  const from = addrOf(m.sender);
  const creator = byEmail.get(from);
  if (!from || from === MAILBOX || ours(from) || !creator) { if (from && !ours(from) && from !== MAILBOX) counts.unmatched++; continue; }
  counts.matched++;
  const day = new Date(Number(m.internalDate ?? NOW)).toISOString().slice(0, 10);
  const subject = String(m.subject ?? '');
  try {
    if (BOUNCE.test(from) || BOUNCE_SUBJECT.test(subject)) { counts.skipped_auto++; done.push(id); seen.add(id); continue; }
    const read = await modelJson(READER, { subject, body: ownWords(await bodyOf(id)) });
    if (!read || !['quote', 'reply', 'auto'].includes(read.kind)) throw new Error('could not read the reply');
    if (read.kind === 'auto') { counts.skipped_auto++; done.push(id); seen.add(id); continue; }
    const cur = String(read.currency ?? 'USD').toUpperCase();
    const usd = read.kind === 'quote' && typeof read.amount === 'number'
      ? (cur === 'USD' ? read.amount : USD_PER[cur] ? Math.round(read.amount * USD_PER[cur]) : null)
      : null;
    const summary = String(read.summary ?? '').slice(0, 500) + (read.kind === 'quote' && usd == null && read.amount ? ` (quoted ${read.amount} ${cur}; no USD rate set)` : '');
    // Step 1: the desk activity, once. The message id rides in the summary, so a rerun after a crash finds it.
    if (!(await alreadyLogged(creator.id, id))) {
      await desk('POST', '/api/activities', { data: { creator_id: creator.id, kind: usd != null ? 'quote' : 'email_received', happened_on: day, summary: `${summary} ${marker(id)}`, amount_usd: usd } });
      counts.logged++; if (usd != null) counts.quotes++;
    }
    // Step 2: one line in the creator's thread, once.
    let root: string | null = null;
    if (!threaded.includes(id)) {
      root = await postInCreatorThread(creator.id, `${day}: ${creator.name} replied to ${MAILBOX}. ${summary}${usd != null ? ` Quote ${money(usd)}.` : ''} Waiting for the owner to set the status under Today.`);
      threaded.push(id);
      await save({ lease_until: Date.now() + 25 * 60_000 });
    }
    // Step 3: last contact, quote and thread link on the creator (repeating it is harmless).
    const patch: Record<string, unknown> = {};
    if (!creator.last_contacted || String(creator.last_contacted).slice(0, 10) < day) patch.last_contacted = day; // only ever forward
    if (usd != null) patch.quote_usd = usd;
    if (!creator.thread_url && root) patch.thread_url = `/workspaces/${WS}/rooms/${ROOM}/threads/${root}`;
    await desk('PATCH', `/api/creators/${creator.id}`, { data: patch });
    done.push(id); seen.add(id); // only after every step for this message succeeded
    await save({ lease_until: Date.now() + 25 * 60_000 });
  } catch (e) {
    counts.failed++;
    tries[id] = (tries[id] ?? 0) + 1;
    console.error(`message from ${from}: ${String((e as Error).message).slice(0, 200)}`);
    if (tries[id] >= 3) {
      done.push(id); seen.add(id);
      await save({ lease_until: Date.now() + 25 * 60_000 });
      await post(`A reply from ${creator.name} (${from}, ${day}) could not be fully logged after 3 tries. Please check the desk and the creator's thread.`).catch((err) => console.error(String(err)));
    } else await save({ lease_until: Date.now() + 25 * 60_000 });
  }
}
await save({ lease_until: 0 });
console.log(JSON.stringify(counts));
