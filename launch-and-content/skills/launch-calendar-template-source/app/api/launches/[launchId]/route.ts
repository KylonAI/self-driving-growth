import { NextResponse } from "next/server";
import {
  deleteLaunch,
  getLaunch,
  launchEntityId,
  LaunchValidationError,
  toLaunchResponse,
  updateLaunch,
} from "@/lib/launches/server";

type RouteContext = { params: Promise<{ launchId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { launchId } = await context.params;
  const launch = await getLaunch(launchId);
  if (!launch) return NextResponse.json({ error: "Launch not found" }, { status: 404 });
  return NextResponse.json(toLaunchResponse(launch));
}

export async function PATCH(request: Request, context: RouteContext) {
  const { launchId } = await context.params;
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }

  try {
    const launch = await updateLaunch(launchId, body.data as Record<string, unknown>);
    if (!launch) return NextResponse.json({ error: "Launch not found" }, { status: 404 });
    return NextResponse.json(toLaunchResponse(launch));
  } catch (error) {
    if (error instanceof LaunchValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { launchId } = await context.params;
  const deleted = await deleteLaunch(launchId);
  if (!deleted) return NextResponse.json({ error: "Launch not found" }, { status: 404 });
  return NextResponse.json({ entity_id: launchEntityId, record_id: launchId, deleted: true });
}
