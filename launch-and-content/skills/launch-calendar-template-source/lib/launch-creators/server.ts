import "server-only";

import { unstable_noStore as noStore } from "next/cache";
import { decodeCursor, encodeCursor } from "@/lib/api/pagination";
import { executeQuery, queryRows, type DbParam, type DbRow } from "@/lib/db";
import type {
  AppRecordListResponse,
  AppRecordResponse,
  PaginationParams,
} from "@/lib/app-definition/types";
import { launchCreatorEntityId, launchCreatorFields } from "@/lib/launch-creators/metadata";
import type {
  LaunchCreator,
  LaunchCreatorListResult,
  LaunchCreatorValues,
} from "@/lib/launch-creators/types";
import { decodeDatabaseInstant } from "@/lib/time/adapters/database";

export { launchCreatorEntityId };

export class LaunchCreatorValidationError extends Error {}

const instantColumns = new Set(["planned_at", "published_at"]);
const dateColumns = new Set(["metrics_at"]);
const fieldByKey = new Map(launchCreatorFields.map((field) => [field.key, field]));
const writableKeys = launchCreatorFields.map((field) => field.key);

const selectColumns = [
  "id",
  ...writableKeys.map((key) => {
    if (instantColumns.has(key)) {
      return `to_char(${key} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ${key}`;
    }
    if (dateColumns.has(key)) return `to_char(${key}, 'YYYY-MM-DD') AS ${key}`;
    return key;
  }),
  "created_at",
  "updated_at",
].join(", ");

function instantOrUndefined(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  const decoded = decodeDatabaseInstant(value);
  return decoded.ok ? decoded.value : undefined;
}

function rowToCreator(row: DbRow): LaunchCreator {
  const data: Record<string, string | number | boolean | null> = {};
  for (const field of launchCreatorFields) {
    const raw = row[field.key];
    if (raw == null || raw === "") {
      data[field.key] = null;
    } else if (field.type === "checkbox") {
      data[field.key] = raw === true || raw === "true" || raw === "t";
    } else if (field.type === "number" || field.type === "currency") {
      const parsed = Number(raw);
      data[field.key] = Number.isFinite(parsed) ? parsed : null;
    } else {
      data[field.key] = String(raw);
    }
  }
  return {
    id: String(row.id),
    data: { ...data, creator: String(row.creator ?? ""), launch_id: String(row.launch_id ?? "") },
    createdAt: instantOrUndefined(row.created_at),
    updatedAt: instantOrUndefined(row.updated_at),
  };
}

/** Validate one field value and return what goes into its column. */
function columnValue(key: string, raw: unknown): DbParam {
  const field = fieldByKey.get(key);
  if (!field) throw new LaunchCreatorValidationError(`Unknown or read-only field: ${key}`);
  if (raw == null || raw === "") {
    if (field.required) throw new LaunchCreatorValidationError(`${key} is required.`);
    return null;
  }

  switch (field.type) {
    case "text":
      if (typeof raw !== "string") throw new LaunchCreatorValidationError(`${key} must be a string.`);
      return key === "creator" ? raw.trim() : raw;
    case "url":
      if (typeof raw !== "string" || !/^https?:\/\//i.test(raw)) {
        throw new LaunchCreatorValidationError(`${key} must be an http(s) URL.`);
      }
      return raw;
    case "number": {
      const parsed = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new LaunchCreatorValidationError(`${key} must be a whole number.`);
      }
      return parsed;
    }
    case "currency": {
      const parsed = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new LaunchCreatorValidationError(`${key} must be a non-negative amount.`);
      }
      return Math.round(parsed * 100) / 100;
    }
    case "date": {
      if (typeof raw !== "string") throw new LaunchCreatorValidationError(`${key} must be a date string.`);
      if (dateColumns.has(key)) {
        const date = raw.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          throw new LaunchCreatorValidationError(`${key} must be a YYYY-MM-DD date.`);
        }
        return date;
      }
      const parsed = Date.parse(raw);
      if (Number.isNaN(parsed)) {
        throw new LaunchCreatorValidationError(`${key} must be an ISO timestamp with an offset.`);
      }
      return new Date(parsed).toISOString();
    }
    case "select": {
      const options = field.config?.options?.map((option) => option.id) ?? [];
      if (typeof raw !== "string" || !options.includes(raw)) {
        throw new LaunchCreatorValidationError(`${key} must be one of: ${options.join(", ")}.`);
      }
      return raw;
    }
    case "checkbox":
      if (typeof raw !== "boolean") throw new LaunchCreatorValidationError(`${key} must be true or false.`);
      return raw;
    case "user":
      if (typeof raw !== "string") {
        throw new LaunchCreatorValidationError(`${key} must be a workspace user id.`);
      }
      return raw;
    default:
      throw new LaunchCreatorValidationError(`${key} cannot be written.`);
  }
}

function columnValues(input: Record<string, unknown>) {
  const values = new Map<string, DbParam>();
  for (const [key, raw] of Object.entries(input)) values.set(key, columnValue(key, raw));
  return values;
}

function assertInsertable(input: Record<string, unknown>) {
  if (typeof input.creator !== "string" || input.creator.trim() === "") {
    throw new LaunchCreatorValidationError("creator is required.");
  }
  if (typeof input.launch_id !== "string" || input.launch_id === "") {
    throw new LaunchCreatorValidationError("launch_id is required.");
  }
}

async function assertLaunchesExist(launchIds: string[]) {
  const unique = [...new Set(launchIds)];
  const rows = await queryRows(`SELECT id FROM launches WHERE id IN (SELECT jsonb_array_elements_text(?::jsonb))`, [JSON.stringify(unique)]);
  const found = new Set(rows.map((row) => String(row.id)));
  const missing = unique.filter((id) => !found.has(id));
  if (missing.length) {
    throw new LaunchCreatorValidationError(`Unknown launch_id: ${missing.join(", ")}`);
  }
}

export async function listLaunchCreators(
  pagination: PaginationParams,
  launchId: string | undefined,
): Promise<LaunchCreatorListResult> {
  noStore();
  const offset = decodeCursor(pagination.cursor) ?? 0;
  const params: DbParam[] = [];
  let where = "";
  if (launchId) {
    where = "WHERE launch_id = ?";
    params.push(launchId);
  }
  const rows = await queryRows(
    `SELECT ${selectColumns} FROM launch_creators ${where}
     ORDER BY expected_views DESC NULLS LAST, created_at ASC, id ASC
     LIMIT ? OFFSET ?`,
    [...params, pagination.limit + 1, offset],
  );
  const hasMore = rows.length > pagination.limit;
  return {
    creators: rows.slice(0, pagination.limit).map(rowToCreator),
    limit: pagination.limit,
    hasMore,
    nextCursor: hasMore ? encodeCursor(offset + pagination.limit) : undefined,
  };
}

export async function getLaunchCreator(creatorId: string): Promise<LaunchCreator | null> {
  noStore();
  const rows = await queryRows(`SELECT ${selectColumns} FROM launch_creators WHERE id = ?`, [creatorId]);
  return rows[0] ? rowToCreator(rows[0]) : null;
}

/**
 * Insert one or more creators in a single statement, so a batch either lands
 * whole or not at all.
 */
export async function createLaunchCreators(inputs: Record<string, unknown>[]): Promise<LaunchCreator[]> {
  if (inputs.length === 0) return [];
  const prepared = inputs.map((input) => {
    assertInsertable(input);
    const values = columnValues(input);
    if (!values.has("status") || values.get("status") == null) values.set("status", "candidate");
    return values;
  });
  await assertLaunchesExist(prepared.map((values) => String(values.get("launch_id"))));

  const columns = [...new Set(prepared.flatMap((values) => [...values.keys()]))];
  const params: DbParam[] = [];
  const tuples = prepared.map((values) => {
    for (const column of columns) params.push(values.has(column) ? (values.get(column) ?? null) : null);
    return `(${columns.map((column) => (column === "status" ? "COALESCE(?, 'candidate')" : "?")).join(", ")})`;
  });
  const rows = await queryRows(
    `INSERT INTO launch_creators (${columns.join(", ")}) VALUES ${tuples.join(", ")} RETURNING id`,
    params,
  );
  const ids = rows.map((row) => String(row.id));
  const created = await queryRows(
    `SELECT ${selectColumns} FROM launch_creators WHERE id IN (SELECT jsonb_array_elements_text(?::jsonb))`,
    [JSON.stringify(ids)],
  );
  const byId = new Map(created.map((row) => [String(row.id), rowToCreator(row)]));
  return ids.map((id) => byId.get(id)).filter((item): item is LaunchCreator => Boolean(item));
}

export async function updateLaunchCreator(
  creatorId: string,
  input: Record<string, unknown>,
): Promise<LaunchCreator | null> {
  const values = columnValues(input);
  if (values.size === 0) return getLaunchCreator(creatorId);
  if (values.has("launch_id")) await assertLaunchesExist([String(values.get("launch_id"))]);

  const assignments = [...values.keys()].map((column) => `${column} = ?`);
  await executeQuery(
    `UPDATE launch_creators SET ${assignments.join(", ")}, updated_at = now() WHERE id = ?`,
    [...values.values(), creatorId],
  );
  return getLaunchCreator(creatorId);
}

export async function deleteLaunchCreator(creatorId: string): Promise<boolean> {
  const rows = await queryRows(`DELETE FROM launch_creators WHERE id = ? RETURNING id`, [creatorId]);
  return rows.length > 0;
}

export function toLaunchCreatorResponse(creator: LaunchCreator): AppRecordResponse {
  return {
    entity_id: launchCreatorEntityId,
    record_id: creator.id,
    data: { ...(creator.data as LaunchCreatorValues) },
    created_at: creator.createdAt,
    updated_at: creator.updatedAt,
  };
}

export function toLaunchCreatorListResponse(result: LaunchCreatorListResult): AppRecordListResponse {
  return {
    entity_id: launchCreatorEntityId,
    records: result.creators.map(toLaunchCreatorResponse),
    pagination: {
      limit: result.limit,
      has_more: result.hasMore,
      ...(result.nextCursor ? { next_cursor: result.nextCursor } : {}),
    },
  };
}
