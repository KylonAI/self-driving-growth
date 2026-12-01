import { NextResponse } from "next/server";
import { refreshManyCreatorMedia } from "@/lib/creators/youtube";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Look channels up on YouTube and store avatar plus the latest three long videos.
 * Body: { ids?: string[], only_missing?: boolean, limit?: number }.
 * Call again while `remaining` is above zero.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    ids?: unknown;
    only_missing?: unknown;
    limit?: unknown;
  } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is string => typeof id === "string") : undefined;
  const limit = typeof body?.limit === "number" && body.limit > 0 ? Math.min(Math.round(body.limit), 60) : 24;
  const outcome = await refreshManyCreatorMedia({
    ids,
    onlyMissing: ids && ids.length > 0 ? body?.only_missing === true : body?.only_missing !== false,
    limit,
    budgetMs: 45_000,
  });
  return NextResponse.json(outcome);
}
