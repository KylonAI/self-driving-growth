import "server-only";

import { executeQuery, queryRows, type DbParam, type DbRow } from "@/lib/db";
import type { CreatorRecordResponse, CreatorListResponse } from "@/lib/creators/types";

export const creatorEntityId = "creators";
const TABLE = "yt_creators";

type ColumnKind = "text" | "int" | "money" | "date" | "json" | "bool";

/** Every writable column and how its value is coerced. Order is the SELECT order. */
const COLUMNS: ReadonlyArray<readonly [string, ColumnKind]> = [
  ["name", "text"],
  ["channel_url", "text"],
  ["agency", "text"],
  ["category", "text"],
  ["source_type", "text"],
  ["source_detail", "text"],
  ["subscribers", "int"],
  ["median_views", "int"],
  ["views_measured_on", "date"],
  ["stage", "text"],
  ["gate", "text"],
  ["quote_usd", "money"],
  ["agreed_usd", "money"],
  ["rate_card", "text"],
  ["round_no", "int"],
  ["next_step", "text"],
  ["next_due", "date"],
  ["last_contacted", "date"],
  ["decision", "text"],
  ["slot_month", "text"],
  ["slot_step", "text"],
  ["reopen_on", "date"],
  ["video_url", "text"],
  ["published_on", "date"],
  ["real_views", "int"],
  ["signups", "int"],
  ["notes", "text"],
  ["check_status", "text"],
  ["check_note", "text"],
  ["thread_url", "text"],
  ["email", "text"],
  ["replied_on", "date"],
  ["channel_id", "text"],
  ["avatar_url", "text"],
  ["recent_videos", "json"],
  ["videos_checked_on", "date"],
  ["reply_pending", "bool"],
  ["reply_pending_on", "date"],
  ["outreach_call", "text"],
  ["outreach_called_on", "date"],
  ["content_note", "text"],
];

const ALLOWED: Record<string, readonly string[]> = {
  stage: ["listed", "sent", "replied", "quoted", "won", "slot", "live", "parked"],
  gate: ["pass", "maybe", "unscreened"],
  source_type: ["comp", "adj", "owner", "agency", "list", "cover", "none"],
  decision: ["must", "backup", "drop"],
  slot_step: ["contract", "payment", "brief", "script", "live", "recap"],
  check_status: ["full_pass", "basic_pass", "failed", "unchecked"],
  outreach_call: ["pending", "send", "skip"],
};

/** Today's date in the desk's time zone (DESK_TIMEZONE, an IANA name such as America/New_York; UTC if unset). */
export function deskToday(): string {
  const zone = process.env.DESK_TIMEZONE || "UTC";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function selectExpr(column: string, kind: ColumnKind) {
  if (kind === "date") return `to_char(${column}, 'YYYY-MM-DD') AS ${column}`;
  if (kind === "money") return `${column}::float8 AS ${column}`;
  return column;
}

const SELECT_LIST = [
  "id",
  ...COLUMNS.map(([column, kind]) => selectExpr(column, kind)),
  `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at`,
  `to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at`,
].join(", ");

export class CreatorInputError extends Error {}

function coerce(column: string, kind: ColumnKind, value: unknown): DbParam {
  if (kind === "bool") {
    return value === true || value === 1 || value === "true" || value === "1";
  }
  if (value === null || value === undefined || value === "") {
    if (column === "name") throw new CreatorInputError("name is required.");
    if (column === "stage") throw new CreatorInputError("stage is required.");
    if (column === "round_no") return 0;
    if (column === "check_status") return "unchecked";
    return null;
  }
  if (kind === "json") {
    if (typeof value === "string") {
      try {
        return JSON.stringify(JSON.parse(value));
      } catch {
        throw new CreatorInputError(`${column} must be JSON.`);
      }
    }
    return JSON.stringify(value);
  }
  if (kind === "int" || kind === "money") {
    const number = typeof value === "number" ? value : Number(String(value).replace(/[$,\s]/g, ""));
    if (!Number.isFinite(number) || number < 0) {
      throw new CreatorInputError(`${column} must be a non-negative number.`);
    }
    return kind === "int" ? Math.round(number) : Math.round(number * 100) / 100;
  }
  if (kind === "date") {
    const text = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      throw new CreatorInputError(`${column} must be a YYYY-MM-DD date.`);
    }
    return text;
  }
  const text = String(value).trim();
  const allowed = ALLOWED[column];
  if (allowed && !allowed.includes(text)) {
    throw new CreatorInputError(`${column} must be one of: ${allowed.join(", ")}.`);
  }
  if (column === "slot_month" && !/^\d{4}-\d{2}$/.test(text)) {
    throw new CreatorInputError("slot_month must be YYYY-MM.");
  }
  return text;
}

function toResponse(row: DbRow): CreatorRecordResponse {
  const { created_at: createdAt, updated_at: updatedAt, ...data } = row;
  if (typeof data.recent_videos === "string") {
    try {
      data.recent_videos = JSON.parse(data.recent_videos);
    } catch {
      data.recent_videos = [];
    }
  }
  return {
    entity_id: creatorEntityId,
    record_id: String(row.id),
    data,
    ...(typeof createdAt === "string" ? { created_at: createdAt } : {}),
    ...(typeof updatedAt === "string" ? { updated_at: updatedAt } : {}),
  };
}

export async function listCreators(): Promise<CreatorListResponse> {
  const rows = await queryRows<DbRow>(
    `SELECT ${SELECT_LIST} FROM ${TABLE} ORDER BY median_views DESC NULLS LAST, name ASC LIMIT 5000`,
  );
  return {
    entity_id: creatorEntityId,
    records: rows.map(toResponse),
    pagination: { limit: 5000, has_more: false },
  };
}

export async function getCreator(id: string): Promise<CreatorRecordResponse | null> {
  const rows = await queryRows<DbRow>(`SELECT ${SELECT_LIST} FROM ${TABLE} WHERE id = ?`, [id]);
  return rows[0] ? toResponse(rows[0]) : null;
}

function writableEntries(data: Record<string, unknown>) {
  const entries: Array<[string, DbParam]> = [];
  for (const [column, kind] of COLUMNS) {
    if (!(column in data)) continue;
    entries.push([column, coerce(column, kind, data[column])]);
  }
  return entries;
}

export interface UpdateOptions {
  /**
   * Work out on its own that a reply came in. On for agents and automations,
   * off for the App's own screens, where the person is already looking at it.
   */
  detectReply?: boolean;
}

const BEFORE_REPLY: readonly string[] = ["listed", "sent"];
const AFTER_REPLY: readonly string[] = ["replied", "quoted"];

export async function updateCreator(
  id: string,
  data: Record<string, unknown>,
  options: UpdateOptions = {},
): Promise<CreatorRecordResponse | null> {
  const entries = writableEntries(data);
  if (entries.length === 0) return getCreator(id);

  const has = (column: string) => entries.some(([name]) => name === column);
  const valueOf = (column: string) => entries.find(([name]) => name === column)?.[1];
  const today = deskToday();

  if (options.detectReply && !has("reply_pending")) {
    const before = (
      await queryRows<DbRow>(
        `SELECT stage, thread_url, to_char(replied_on, 'YYYY-MM-DD') AS replied_on FROM ${TABLE} WHERE id = ?`,
        [id],
      )
    )[0];
    if (before) {
      const wasStage = String(before.stage ?? "");
      const movedToReplied = BEFORE_REPLY.includes(wasStage) && AFTER_REPLY.includes(String(valueOf("stage") ?? ""));
      const firstReplyDate = !before.replied_on && Boolean(valueOf("replied_on"));
      // A thread is opened for a YouTuber when they write back, so a new thread on someone we emailed is a reply.
      const newThread = !before.thread_url && Boolean(valueOf("thread_url")) && wasStage !== "listed";
      if (movedToReplied || firstReplyDate || newThread) {
        entries.push(["reply_pending", true]);
        if (!has("reply_pending_on")) entries.push(["reply_pending_on", today]);
      }
    }
  }
  if (valueOf("reply_pending") === true && !has("reply_pending_on")) entries.push(["reply_pending_on", today]);
  const call = valueOf("outreach_call");
  const isCall = call === "send" || call === "skip";
  if (isCall && !has("outreach_called_on")) entries.push(["outreach_called_on", today]);
  const previousCall = isCall
    ? (await queryRows<DbRow>(`SELECT outreach_call FROM ${TABLE} WHERE id = ?`, [id]))[0]?.outreach_call
    : undefined;

  const assignments = entries.map(([column]) => `${column} = ?`).join(", ");
  await executeQuery(`UPDATE ${TABLE} SET ${assignments}, updated_at = now() WHERE id = ?`, [
    ...entries.map(([, value]) => value),
    id,
  ]);
  if (isCall && previousCall !== call) await notifyOutreachCall(id, call);
  return getCreator(id);
}

/**
 * Tell the room's Automation that the owner just picked send or skip, so it opens the
 * YouTuber's thread right away instead of on its 30-minute sweep. The sweep still
 * catches anything this misses, so a failed call never blocks the save.
 */
async function notifyOutreachCall(id: string, call: "send" | "skip") {
  const url = process.env.OUTREACH_CALL_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record_id: id, outreach_call: call, called_at: new Date().toISOString() }),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.error("outreach_call webhook failed", id, error instanceof Error ? error.message : error);
  }
}

export async function createCreator(data: Record<string, unknown>): Promise<CreatorRecordResponse> {
  const withDefaults: Record<string, unknown> = { stage: "listed", gate: "unscreened", round_no: 0, ...data };
  // A new candidate nobody has emailed waits under Today for a send or skip call.
  if (withDefaults.stage === "listed" && withDefaults.outreach_call == null) withDefaults.outreach_call = "pending";
  const entries = writableEntries(withDefaults);
  if (!entries.some(([column]) => column === "name")) {
    throw new CreatorInputError("name is required.");
  }
  const id = `yt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const columns = ["id", ...entries.map(([column]) => column)].join(", ");
  const placeholders = ["?", ...entries.map(() => "?")].join(", ");
  await executeQuery(`INSERT INTO ${TABLE} (${columns}) VALUES (${placeholders})`, [
    id,
    ...entries.map(([, value]) => value),
  ]);
  const created = await getCreator(id);
  if (!created) throw new Error("Creator was not saved.");
  return created;
}

export async function deleteCreator(id: string): Promise<boolean> {
  const existing = await getCreator(id);
  if (!existing) return false;
  // The creator's activity log goes with them, so no orphan rows are left behind.
  await executeQuery(`DELETE FROM yt_activities WHERE creator_id = ?`, [id]);
  await executeQuery(`DELETE FROM ${TABLE} WHERE id = ?`, [id]);
  return true;
}
