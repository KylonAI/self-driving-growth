import "server-only";
import { deskToday } from "@/lib/creators/server";

import { executeQuery, queryRows, type DbParam, type DbRow } from "@/lib/db";
import {
  ACTIVITY_KINDS,
  type ActivityKind,
  type ActivityListResponse,
  type ActivityRecordResponse,
} from "@/lib/activities/types";

export const activityEntityId = "activities";
const TABLE = "yt_activities";
const CREATORS = "yt_creators";

const SELECT_LIST = [
  "id",
  "creator_id",
  "kind",
  "to_char(happened_on, 'YYYY-MM-DD') AS happened_on",
  "summary",
  "amount_usd::float8 AS amount_usd",
  "author",
  `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at`,
  `to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at`,
].join(", ");

export class ActivityInputError extends Error {}

function toResponse(row: DbRow): ActivityRecordResponse {
  const { created_at: createdAt, updated_at: updatedAt, ...data } = row;
  return {
    entity_id: activityEntityId,
    record_id: String(row.id),
    data,
    ...(typeof createdAt === "string" ? { created_at: createdAt } : {}),
    ...(typeof updatedAt === "string" ? { updated_at: updatedAt } : {}),
  };
}

function today(): string {
  return deskToday();
}

function readKind(value: unknown): ActivityKind {
  const text = String(value ?? "").trim();
  if (!(ACTIVITY_KINDS as readonly string[]).includes(text)) {
    throw new ActivityInputError(`kind must be one of: ${ACTIVITY_KINDS.join(", ")}.`);
  }
  return text as ActivityKind;
}

function readDate(value: unknown): string {
  if (value === null || value === undefined || value === "") return today();
  const text = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new ActivityInputError("happened_on must be a YYYY-MM-DD date.");
  }
  return text;
}

function readAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(String(value).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(number) || number < 0) {
    throw new ActivityInputError("amount_usd must be a non-negative number.");
  }
  return Math.round(number * 100) / 100;
}

function readText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text.slice(0, max) : null;
}

export async function listActivities(creatorId?: string | null): Promise<ActivityListResponse> {
  const rows = creatorId
    ? await queryRows<DbRow>(
        `SELECT ${SELECT_LIST} FROM ${TABLE} WHERE creator_id = ? ORDER BY happened_on DESC, created_at DESC LIMIT 2000`,
        [creatorId],
      )
    : await queryRows<DbRow>(
        `SELECT ${SELECT_LIST} FROM ${TABLE} ORDER BY happened_on DESC, created_at DESC LIMIT 5000`,
      );
  return {
    entity_id: activityEntityId,
    records: rows.map(toResponse),
    pagination: { limit: creatorId ? 2000 : 5000, has_more: false },
  };
}

export async function getActivity(id: string): Promise<ActivityRecordResponse | null> {
  const rows = await queryRows<DbRow>(`SELECT ${SELECT_LIST} FROM ${TABLE} WHERE id = ?`, [id]);
  return rows[0] ? toResponse(rows[0]) : null;
}

/**
 * Keep the YouTuber in step with what was just recorded, the way a sales CRM
 * moves a contact when an email is logged. Only moves a stage forward.
 */
async function applyToCreator(
  creatorId: string,
  kind: ActivityKind,
  date: string,
  amount: number | null,
  detectReply: boolean,
) {
  const laterContact = "last_contacted = CASE WHEN last_contacted IS NULL OR last_contacted < ?::date THEN ?::date ELSE last_contacted END";
  const firstReply = "replied_on = COALESCE(replied_on, ?::date)";
  let sql: string | null = null;
  let params: DbParam[] = [];
  switch (kind) {
    case "email_sent":
      sql = `${laterContact}, stage = CASE WHEN stage = 'listed' THEN 'sent' ELSE stage END`;
      params = [date, date];
      break;
    case "email_received":
      sql = `${firstReply}, stage = CASE WHEN stage IN ('listed', 'sent') THEN 'replied' ELSE stage END`;
      params = [date];
      break;
    case "quote":
      sql = `${firstReply}, quote_usd = COALESCE(?::numeric, quote_usd), stage = CASE WHEN stage IN ('listed', 'sent', 'replied') THEN 'quoted' ELSE stage END`;
      params = [date, amount];
      break;
    case "counter":
      sql = `${laterContact}, round_no = LEAST(4, COALESCE(round_no, 0) + 1)`;
      params = [date, date];
      break;
    case "agreed":
      sql = `${firstReply}, agreed_usd = COALESCE(?::numeric, agreed_usd), stage = CASE WHEN stage IN ('listed', 'sent', 'replied', 'quoted', 'parked') THEN 'won' ELSE stage END`;
      params = [date, amount];
      break;
    case "call":
      sql = laterContact;
      params = [date, date];
      break;
    default:
      break;
  }
  if (!sql) return;
  // Something from them in the last week waits under Today until a status is picked.
  if (detectReply && (kind === "email_received" || kind === "quote")) {
    sql += `, reply_pending = CASE WHEN ?::date >= CURRENT_DATE - 7 THEN TRUE ELSE reply_pending END`;
    sql += `, reply_pending_on = CASE WHEN ?::date >= CURRENT_DATE - 7 THEN ?::date ELSE reply_pending_on END`;
    params = [...params, date, date, date];
  }
  await executeQuery(`UPDATE ${CREATORS} SET ${sql}, updated_at = now() WHERE id = ?`, [...params, creatorId]);
}

export async function createActivity(
  data: Record<string, unknown>,
  fallbackAuthor: string | null,
  options: { detectReply?: boolean } = {},
): Promise<ActivityRecordResponse> {
  const creatorId = readText(data.creator_id, 64);
  if (!creatorId) throw new ActivityInputError("creator_id is required.");
  const exists = await queryRows<DbRow>(`SELECT id FROM ${CREATORS} WHERE id = ?`, [creatorId]);
  if (!exists[0]) throw new ActivityInputError("creator_id does not match a YouTuber.");

  const kind = readKind(data.kind);
  const date = readDate(data.happened_on);
  const amount = readAmount(data.amount_usd);
  const summary = readText(data.summary, 4000);
  const author = readText(data.author, 120) ?? fallbackAuthor;

  const id = `act_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await executeQuery(
    `INSERT INTO ${TABLE} (id, creator_id, kind, happened_on, summary, amount_usd, author) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, creatorId, kind, date, summary, amount, author],
  );
  await applyToCreator(creatorId, kind, date, amount, options.detectReply === true);
  const created = await getActivity(id);
  if (!created) throw new Error("Activity was not saved.");
  return created;
}

/** Edit the wording of an entry. It does not re-run the changes made when it was recorded. */
export async function updateActivity(
  id: string,
  data: Record<string, unknown>,
): Promise<ActivityRecordResponse | null> {
  const assignments: string[] = [];
  const params: DbParam[] = [];
  if ("kind" in data) {
    assignments.push("kind = ?");
    params.push(readKind(data.kind));
  }
  if ("happened_on" in data) {
    assignments.push("happened_on = ?");
    params.push(readDate(data.happened_on));
  }
  if ("summary" in data) {
    assignments.push("summary = ?");
    params.push(readText(data.summary, 4000));
  }
  if ("amount_usd" in data) {
    assignments.push("amount_usd = ?");
    params.push(readAmount(data.amount_usd));
  }
  if ("author" in data) {
    assignments.push("author = ?");
    params.push(readText(data.author, 120));
  }
  if (assignments.length > 0) {
    await executeQuery(`UPDATE ${TABLE} SET ${assignments.join(", ")}, updated_at = now() WHERE id = ?`, [
      ...params,
      id,
    ]);
  }
  return getActivity(id);
}

export async function deleteActivity(id: string): Promise<boolean> {
  const existing = await getActivity(id);
  if (!existing) return false;
  await executeQuery(`DELETE FROM ${TABLE} WHERE id = ?`, [id]);
  return true;
}
