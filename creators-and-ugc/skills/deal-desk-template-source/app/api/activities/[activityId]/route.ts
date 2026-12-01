import { NextResponse } from "next/server";
import {
  ActivityInputError,
  activityEntityId,
  deleteActivity,
  getActivity,
  updateActivity,
} from "@/lib/activities/server";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ activityId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { activityId } = await context.params;
  const activity = await getActivity(activityId);
  if (!activity) return NextResponse.json({ error: "Activity not found" }, { status: 404 });
  return NextResponse.json(activity);
}

export async function PATCH(request: Request, context: RouteContext) {
  const { activityId } = await context.params;
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }
  try {
    const activity = await updateActivity(activityId, body.data as Record<string, unknown>);
    if (!activity) return NextResponse.json({ error: "Activity not found" }, { status: 404 });
    return NextResponse.json(activity);
  } catch (error) {
    if (error instanceof ActivityInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { activityId } = await context.params;
  const deleted = await deleteActivity(activityId);
  if (!deleted) return NextResponse.json({ error: "Activity not found" }, { status: 404 });
  return NextResponse.json({ entity_id: activityEntityId, record_id: activityId, deleted: true });
}
