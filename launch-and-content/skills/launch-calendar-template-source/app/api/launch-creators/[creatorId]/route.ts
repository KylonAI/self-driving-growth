import { NextResponse } from "next/server";
import {
  deleteLaunchCreator,
  getLaunchCreator,
  launchCreatorEntityId,
  LaunchCreatorValidationError,
  toLaunchCreatorResponse,
  updateLaunchCreator,
} from "@/lib/launch-creators/server";

type RouteContext = { params: Promise<{ creatorId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { creatorId } = await context.params;
  const creator = await getLaunchCreator(creatorId);
  if (!creator) return NextResponse.json({ error: "Creator not found" }, { status: 404 });
  return NextResponse.json(toLaunchCreatorResponse(creator));
}

export async function PATCH(request: Request, context: RouteContext) {
  const { creatorId } = await context.params;
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }
  try {
    const creator = await updateLaunchCreator(creatorId, body.data as Record<string, unknown>);
    if (!creator) return NextResponse.json({ error: "Creator not found" }, { status: 404 });
    return NextResponse.json(toLaunchCreatorResponse(creator));
  } catch (error) {
    if (error instanceof LaunchCreatorValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { creatorId } = await context.params;
  const deleted = await deleteLaunchCreator(creatorId);
  if (!deleted) return NextResponse.json({ error: "Creator not found" }, { status: 404 });
  return NextResponse.json({ entity_id: launchCreatorEntityId, record_id: creatorId, deleted: true });
}
