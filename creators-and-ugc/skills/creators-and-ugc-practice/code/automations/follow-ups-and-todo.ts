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

// Follow-up cadence and the daily to-do: every morning, one card in the Room with who is waiting on the team, which
// follow-ups are due and which price calls need the approver; and one line in each creator's thread when a follow-up
// falls due, so the agent (or a person) drafts it there. Nothing is sent or drafted by this Automation.
// Schedule: cron "0 9 * * 1-5" in the team's time zone. Guide: ../../references/replies-and-follow-ups.md.
const SECOND_EMAIL_DAYS = 3; // no reply this many days after the first email: the second email is due
const THIRD_EMAIL_DAYS = 7; // no reply this many days after the first email: the last nudge, from someone senior
const STALE_DAYS = 21; // older outreach without a reply is left to the owner, not nudged
const APPROVER = '__APPROVER_USER_ID__'; // who decides the price after three counter rounds, and sends the last nudge
const TARGET_CPM = 200; // dollars per 1,000 median views; the same target the desk uses
const desk_link = (c: any) => `[${String(c.name).replace(/[[\]]/g, '')}](/workspaces/${WS}/rooms/${ROOM}/threads/pending/app_record/${encodeURIComponent(`${DESK}/creators/${c.id}`)})`;
const daysSince = (iso: string | null | undefined) => (iso ? Math.floor((NOW - Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z')) / 86_400_000) : null);

/** The creator's outreach emails, oldest first, from the desk's activity log (`email_sent` entries). round_no counts
 *  counter-offers, not emails, so it is never used for the follow-up cadence. */
async function emailsSent(id: string): Promise<string[]> {
  const b = await desk('GET', '/api/activities', undefined, { creator_id: id });
  return (b?.records ?? []).map((r: any) => r.data ?? r).filter((a: any) => a.kind === 'email_sent').map((a: any) => String(a.happened_on).slice(0, 10)).sort();
}

/** What is due for one creator today (pure, so it can be tested). `sent` is the dates of our outreach emails. */
function dueFor(c: any, sent: string[]): { kind: 'second_email' | 'last_nudge' | 'price_call' | 'reply_waiting' | null; why: string } {
  if (c.decision === 'drop' || ['parked', 'won', 'slot', 'live'].includes(c.stage)) return { kind: null, why: '' };
  if (c.reply_pending) return { kind: 'reply_waiting', why: `replied ${c.reply_pending_on ?? ''}`.trim() };
  if (c.stage === 'sent' && !c.replied_on && sent.length) {
    const sinceFirst = daysSince(sent[0])!;
    if (sinceFirst <= STALE_DAYS) {
      if (sent.length === 1 && sinceFirst >= SECOND_EMAIL_DAYS) return { kind: 'second_email', why: `${sinceFirst} days since the first email, no reply` };
      if (sent.length === 2 && sinceFirst >= THIRD_EMAIL_DAYS && daysSince(sent[1])! >= THIRD_EMAIL_DAYS - SECOND_EMAIL_DAYS) return { kind: 'last_nudge', why: `two emails over ${sinceFirst} days, no reply` };
    }
  }
  if (c.stage === 'quoted' && Number(c.round_no ?? 0) >= 3) return { kind: 'price_call', why: `three counter rounds without a deal` };
  return { kind: null, why: '' };
}

const all = await creators();
const S = await lastState();
const nudged: Record<string, string> = S.nudged ?? {}; // record id + kind -> date the line was posted
const buckets: Record<string, string[]> = { reply_waiting: [], second_email: [], last_nudge: [], price_call: [] };
for (const c of all) {
  const sent = c.stage === 'sent' && !c.replied_on && !c.reply_pending && c.decision !== 'drop' ? await emailsSent(c.id) : [];
  const d = dueFor(c, sent);
  if (!d.kind) continue;
  const target = c.median_views ? (c.median_views * TARGET_CPM) / 1000 : null;
  const extra = d.kind === 'price_call' ? `, quote ${money(c.quote_usd)}, target ${money(target)}` : '';
  buckets[d.kind].push(`- ${desk_link(c)}: ${d.why}${extra}`);
  const key = `${c.id}:${d.kind}:${d.kind === 'price_call' ? c.round_no ?? 0 : sent.length}`;
  if (d.kind === 'reply_waiting' || nudged[key]) continue;
  const line = d.kind === 'second_email'
    ? `${TODAY}: ${d.why}. The second email is due: draft it here for review (prompts/follow-up-email.md), a different recent video, no price.`
    : d.kind === 'last_nudge'
      ? `${TODAY}: ${d.why}. Last nudge is due, from the approver's own mailbox: short, as the founder, no price.`
      : `${TODAY}: ${d.why}. Their latest quote is ${money(c.quote_usd)} against a target of ${money(target)}. The approver decides: accept, one more counter, or pause.`;
  await postInCreatorThread(c.id, line, d.kind === 'second_email' ? [] : [APPROVER]);
  nudged[key] = TODAY;
}
const sections: Array<[string, string]> = [['reply_waiting', 'Replied, waiting for a status'], ['second_email', 'Second email due'], ['last_nudge', 'Last nudge due (approver)'], ['price_call', 'Price call (approver)']];
const lines = sections.filter(([k]) => buckets[k].length).flatMap(([k, title]) => [`**${title}**`, ...buckets[k].slice(0, 15), ...(buckets[k].length > 15 ? [`- and ${buckets[k].length - 15} more on the desk`] : []), '']);
if (lines.length) await post([`Creator desk, ${TODAY}`, '', ...lines].join('\n').trim());
else console.log('nothing due today');
await saveState({ nudged });
console.log(JSON.stringify(Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length]))));
