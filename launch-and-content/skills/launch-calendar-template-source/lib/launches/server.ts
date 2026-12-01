import "server-only";

import { unstable_noStore as noStore } from "next/cache";
import { decodeCursor, encodeCursor } from "@/lib/api/pagination";
import { executeQuery, queryRows, type DbParam, type DbRow } from "@/lib/db";
import type {
  AppRecordListResponse,
  AppRecordResponse,
  PaginationParams,
} from "@/lib/app-definition/types";
import {
  accountIds,
  directionIds,
  launchEntityId,
  launchResultFields,
  platformIds,
  scaleIds,
  statusIds,
} from "@/lib/launches/metadata";
import type {
  Launch,
  LaunchData,
  LaunchListControls,
  LaunchListResult,
} from "@/lib/launches/types";
import { decodeDatabaseInstant } from "@/lib/time/adapters/database";

export { launchEntityId };

/** Result columns stored as timestamps; they are read back as UTC ISO instants. */
const resultInstantKeys = new Set(
  launchResultFields.filter((field) => field.type === "date").map((field) => field.key),
);

const resultSelect = launchResultFields
  .map((field) =>
    resultInstantKeys.has(field.key)
      ? `to_char(${field.key} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ${field.key}`
      : field.key,
  )
  .join(", ");

const selectColumns = `
  id, title, to_char(launch_date, 'YYYY-MM-DD') AS launch_date, platform, scale, launch_type, account,
  content, status, owner, hook, cta, assets, post_url, views, signups, notes,
  ${resultSelect},
  created_at, updated_at`;

type FieldKind = "text" | "date" | "number" | "url" | "users" | "select" | "amount" | "fraction" | "instant" | "boolean";

function resultKind(type: string): FieldKind {
  switch (type) {
    case "number":
      return "number";
    case "currency":
      return "amount";
    case "percent":
      return "fraction";
    case "date":
      return "instant";
    case "checkbox":
      return "boolean";
    case "url":
      return "url";
    case "select":
      return "select";
    default:
      return "text";
  }
}

/** Number fields that take decimals; every other number field is a whole count. */
const decimalNumberKeys = new Set<string>(["lp_baseline_daily", "video_duration_s", "video_avg_watch_s"]);

const coreWritableFields: Record<string, { kind: FieldKind; options?: string[] }> = {
  title: { kind: "text" },
  launch_date: { kind: "date" },
  platform: { kind: "select", options: platformIds },
  scale: { kind: "select", options: scaleIds },
  launch_type: { kind: "select", options: directionIds },
  account: { kind: "select", options: accountIds },
  content: { kind: "text" },
  status: { kind: "select", options: statusIds },
  owner: { kind: "users" },
  hook: { kind: "text" },
  cta: { kind: "text" },
  assets: { kind: "text" },
  post_url: { kind: "url" },
  views: { kind: "number" },
  signups: { kind: "number" },
  notes: { kind: "text" },
};

const writableFields: Record<string, { kind: FieldKind; options?: string[] }> = {
  ...coreWritableFields,
  ...Object.fromEntries(
    launchResultFields.map((field) => [
      field.key,
      {
        kind: resultKind(field.type),
        options: field.config?.options?.map((option) => option.id),
      },
    ]),
  ),
};

export class LaunchValidationError extends Error {}

function textOrNull(value: unknown) {
  return typeof value === "string" && value !== "" ? value : null;
}

function numberOrNull(value: unknown) {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function ownerIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return [];
}

function instantOrUndefined(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  const decoded = decodeDatabaseInstant(value);
  return decoded.ok ? decoded.value : undefined;
}

function resultValue(type: string, raw: unknown) {
  if (raw == null || raw === "") return null;
  if (type === "number" || type === "currency" || type === "percent") return numberOrNull(raw);
  if (type === "checkbox") return raw === true || raw === "true" || raw === "t";
  return String(raw);
}

function rowToLaunch(row: DbRow): Launch {
  const results = Object.fromEntries(
    launchResultFields.map((field) => [field.key, resultValue(field.type, row[field.key])]),
  );
  return {
    id: String(row.id),
    data: {
      ...results,
      title: String(row.title ?? ""),
      launch_date: textOrNull(row.launch_date),
      platform: textOrNull(row.platform) ?? "x",
      scale: textOrNull(row.scale),
      launch_type: textOrNull(row.launch_type),
      account: textOrNull(row.account),
      content: textOrNull(row.content),
      status: textOrNull(row.status),
      owner: ownerIds(row.owner),
      hook: textOrNull(row.hook),
      cta: textOrNull(row.cta),
      assets: textOrNull(row.assets),
      post_url: textOrNull(row.post_url),
      views: numberOrNull(row.views),
      signups: numberOrNull(row.signups),
      notes: textOrNull(row.notes),
    },
    createdAt: instantOrUndefined(row.created_at),
    updatedAt: instantOrUndefined(row.updated_at),
  };
}

/** Validate a partial write payload and return column values ready for SQL. */
function columnValues(input: Record<string, unknown>): Map<keyof LaunchData, DbParam> {
  const values = new Map<keyof LaunchData, DbParam>();
  for (const [key, raw] of Object.entries(input)) {
    const spec = writableFields[key as keyof LaunchData];
    if (!spec) throw new LaunchValidationError(`Unknown or read-only field: ${key}`);
    const field = key as keyof LaunchData;

    if (raw == null || raw === "") {
      if (field === "title") throw new LaunchValidationError("title is required.");
      if (field === "platform") throw new LaunchValidationError("platform is required.");
      values.set(field, field === "owner" ? JSON.stringify([]) : null);
      continue;
    }

    switch (spec.kind) {
      case "text":
        if (typeof raw !== "string") throw new LaunchValidationError(`${key} must be a string.`);
        values.set(field, field === "title" ? raw.trim() : raw);
        break;
      case "url":
        if (typeof raw !== "string" || !/^https?:\/\//i.test(raw)) {
          throw new LaunchValidationError(`${key} must be an http(s) URL.`);
        }
        values.set(field, raw);
        break;
      case "date": {
        const date = typeof raw === "string" ? raw.slice(0, 10) : "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          throw new LaunchValidationError(`${key} must be a YYYY-MM-DD date.`);
        }
        values.set(field, date);
        break;
      }
      case "number": {
        const parsed = numberOrNull(raw);
        const decimal = decimalNumberKeys.has(String(field));
        if (parsed == null || parsed < 0 || (!decimal && !Number.isInteger(parsed))) {
          throw new LaunchValidationError(
            decimal ? `${key} must be a non-negative number.` : `${key} must be a whole number.`,
          );
        }
        values.set(field, decimal ? Math.round(parsed * 10) / 10 : parsed);
        break;
      }
      case "amount": {
        const parsed = numberOrNull(raw);
        if (parsed == null || parsed < 0) throw new LaunchValidationError(`${key} must be a non-negative amount.`);
        values.set(field, Math.round(parsed * 100) / 100);
        break;
      }
      case "fraction": {
        const parsed = numberOrNull(raw);
        if (parsed == null || parsed < 0 || parsed > 1) {
          throw new LaunchValidationError(`${key} must be a fraction between 0 and 1 (0.5 = 50%).`);
        }
        values.set(field, Math.round(parsed * 10000) / 10000);
        break;
      }
      case "instant": {
        const parsed = typeof raw === "string" ? Date.parse(raw) : Number.NaN;
        if (Number.isNaN(parsed)) {
          throw new LaunchValidationError(`${key} must be an ISO timestamp with an offset.`);
        }
        values.set(field, new Date(parsed).toISOString());
        break;
      }
      case "boolean":
        if (typeof raw !== "boolean") throw new LaunchValidationError(`${key} must be true or false.`);
        values.set(field, raw);
        break;
      case "select":
        if (typeof raw !== "string" || !spec.options?.includes(raw)) {
          throw new LaunchValidationError(
            `${key} must be one of: ${(spec.options ?? []).join(", ")}.`,
          );
        }
        values.set(field, raw);
        break;
      case "users":
        if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string")) {
          throw new LaunchValidationError(`${key} must be an array of workspace user ids.`);
        }
        values.set(field, JSON.stringify(raw));
        break;
    }
  }
  return values;
}

export async function listLaunches(
  pagination: PaginationParams,
  controls: LaunchListControls,
): Promise<LaunchListResult> {
  noStore();
  const offset = decodeCursor(pagination.cursor) ?? 0;
  const where: string[] = [];
  const params: DbParam[] = [];
  if (controls.unscheduled) where.push("launch_date IS NULL");
  if (controls.platform) {
    where.push("platform = ?");
    params.push(controls.platform);
  }
  if (controls.from) {
    where.push("launch_date >= ?::date");
    params.push(controls.from);
  }
  if (controls.to) {
    where.push("launch_date <= ?::date");
    params.push(controls.to);
  }

  const rows = await queryRows(
    `SELECT ${selectColumns} FROM launches
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY launch_date ASC NULLS LAST, created_at ASC, id ASC
     LIMIT ? OFFSET ?`,
    [...params, pagination.limit + 1, offset],
  );
  const hasMore = rows.length > pagination.limit;
  return {
    launches: rows.slice(0, pagination.limit).map(rowToLaunch),
    limit: pagination.limit,
    hasMore,
    nextCursor: hasMore ? encodeCursor(offset + pagination.limit) : undefined,
  };
}

export async function getLaunch(launchId: string): Promise<Launch | null> {
  noStore();
  const rows = await queryRows(`SELECT ${selectColumns} FROM launches WHERE id = ?`, [launchId]);
  return rows[0] ? rowToLaunch(rows[0]) : null;
}

export async function createLaunch(input: Record<string, unknown>): Promise<Launch> {
  if (typeof input.title !== "string" || input.title.trim() === "") {
    throw new LaunchValidationError("title is required.");
  }
  const values = columnValues(input);
  if (!values.has("status")) values.set("status", "idea");
  if (!values.has("platform")) values.set("platform", "x");
  if (!values.has("owner")) values.set("owner", JSON.stringify([]));

  const columns = [...values.keys()];
  const rows = await queryRows(
    `INSERT INTO launches (${columns.join(", ")})
     VALUES (${columns.map((column) => (column === "owner" ? "?::jsonb" : "?")).join(", ")})
     RETURNING id`,
    columns.map((column) => values.get(column) ?? null),
  );
  const created = await getLaunch(String(rows[0]?.id));
  if (!created) throw new Error("Created launch could not be read back.");
  return created;
}

export async function updateLaunch(
  launchId: string,
  input: Record<string, unknown>,
): Promise<Launch | null> {
  const values = columnValues(input);
  if (values.size === 0) return getLaunch(launchId);

  const assignments = [...values.keys()].map((column) =>
    column === "owner" ? `${column} = ?::jsonb` : `${column} = ?`,
  );
  await executeQuery(
    `UPDATE launches SET ${assignments.join(", ")}, updated_at = now() WHERE id = ?`,
    [...values.values(), launchId],
  );
  return getLaunch(launchId);
}

export async function deleteLaunch(launchId: string): Promise<boolean> {
  const rows = await queryRows(`DELETE FROM launches WHERE id = ? RETURNING id`, [launchId]);
  return rows.length > 0;
}

export function toLaunchResponse(launch: Launch): AppRecordResponse {
  return {
    entity_id: launchEntityId,
    record_id: launch.id,
    data: { ...launch.data },
    created_at: launch.createdAt,
    updated_at: launch.updatedAt,
  };
}

export function toLaunchListResponse(result: LaunchListResult): AppRecordListResponse {
  return {
    entity_id: launchEntityId,
    records: result.launches.map(toLaunchResponse),
    pagination: {
      limit: result.limit,
      has_more: result.hasMore,
      ...(result.nextCursor ? { next_cursor: result.nextCursor } : {}),
    },
  };
}

const dateParam = /^\d{4}-\d{2}-\d{2}$/;

export function parseLaunchListControls(searchParams: URLSearchParams): LaunchListControls | null {
  const from = searchParams.get("from") ?? undefined;
  const to = searchParams.get("to") ?? undefined;
  const unscheduled = searchParams.get("unscheduled");
  const platform = searchParams.get("platform") ?? undefined;
  if (platform && !platformIds.includes(platform)) return null;
  if (from && !dateParam.test(from)) return null;
  if (to && !dateParam.test(to)) return null;
  if (unscheduled && unscheduled !== "true" && unscheduled !== "false") return null;
  return { from, to, platform, unscheduled: unscheduled === "true" };
}
