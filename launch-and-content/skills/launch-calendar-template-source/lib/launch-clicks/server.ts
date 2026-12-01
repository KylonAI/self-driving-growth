import "server-only";
import { unstable_noStore as noStore } from "next/cache";
import { hasDatabaseConnection, queryRows } from "@/lib/db";
import { decodeDatabaseInstant } from "@/lib/time/adapters/database";
import type { LaunchClicks, LaunchClicksResponse } from "./types";

/** X post id from a status URL, so x.com / twitter.com and query strings still match. */
export function xStatusId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /\/status(?:es)?\/(\d+)/.exec(url);
  return match ? match[1] : null;
}

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function instant(value: unknown): string | null {
  const decoded = decodeDatabaseInstant(value);
  return decoded.ok ? String(decoded.value) : null;
}

function toClicks(row: Record<string, unknown>): LaunchClicks {
  return {
    name: text(row.name),
    postUrl: text(row.post_url),
    account: text(row.account),
    impressions: num(row.impressions),
    promotedImpressions: num(row.promoted_impressions),
    profileClicks: num(row.profile_clicks),
    linkClicks: num(row.link_clicks),
    replyLinkClicks: num(row.reply_link_clicks),
    xSignups: num(row.x_signups),
    replyLinkSignups: num(row.reply_link_signups),
    activatedSignups: num(row.activated_signups),
    boosted: typeof row.boosted === "boolean" ? row.boosted : null,
    signupsUntil: instant(row.signups_until),
    readAt: instant(row.read_at),
    note: text(row.note),
  };
}

/** This launch's Launch Clicks row: linked by launch record first, otherwise by its X post link. */
export async function launchClicksForLaunch(launchId: string, postUrl: string | null): Promise<LaunchClicksResponse> {
  noStore();
  if (!hasDatabaseConnection()) return { status: "unavailable" };
  const statusId = xStatusId(postUrl);
  try {
    const linked = await queryRows(
      `SELECT * FROM launch_clicks WHERE launch_id = ? ORDER BY read_at DESC NULLS LAST, updated_at DESC LIMIT 1`,
      [launchId],
    );
    if (linked[0]) return { status: "matched", clicks: toClicks(linked[0]) };
    if (!statusId) return { status: "no_post_url" };
    const byPost = await queryRows(
      `SELECT * FROM launch_clicks WHERE post_url LIKE ? ORDER BY read_at DESC NULLS LAST, updated_at DESC LIMIT 1`,
      [`%/status/${statusId}%`],
    );
    return byPost[0] ? { status: "matched", clicks: toClicks(byPost[0]) } : { status: "not_found" };
  } catch (error) {
    console.warn("[launch-clicks] query failed", { error: String(error) });
    return { status: "unavailable" };
  }
}
