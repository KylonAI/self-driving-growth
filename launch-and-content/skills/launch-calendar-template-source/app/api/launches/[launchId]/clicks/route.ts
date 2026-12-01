import { NextResponse } from "next/server";
import { launchClicksForLaunch } from "@/lib/launch-clicks/server";
import { getLaunch } from "@/lib/launches/server";

type RouteContext = { params: Promise<{ launchId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { launchId } = await context.params;
  const launch = await getLaunch(launchId);
  if (!launch) return NextResponse.json({ error: "Launch not found" }, { status: 404 });
  const postUrl = typeof launch.data.post_url === "string" ? launch.data.post_url : null;
  return NextResponse.json(await launchClicksForLaunch(launch.id, postUrl), { headers: { "Cache-Control": "private, no-store" } });
}
