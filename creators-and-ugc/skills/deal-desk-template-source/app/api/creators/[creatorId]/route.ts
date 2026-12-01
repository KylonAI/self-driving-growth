import { NextResponse } from "next/server";
import {
  CreatorInputError,
  creatorEntityId,
  deleteCreator,
  getCreator,
  updateCreator,
} from "@/lib/creators/server";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ creatorId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { creatorId } = await context.params;
  const creator = await getCreator(creatorId);
  if (!creator) return NextResponse.json({ error: "Creator not found" }, { status: 404 });
  return NextResponse.json(creator);
}

export async function PATCH(request: Request, context: RouteContext) {
  const { creatorId } = await context.params;
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }
  try {
    const creator = await updateCreator(creatorId, body.data as Record<string, unknown>, {
      detectReply: request.headers.get("x-desk-ui") !== "1",
    });
    if (!creator) return NextResponse.json({ error: "Creator not found" }, { status: 404 });
    return NextResponse.json(creator);
  } catch (error) {
    if (error instanceof CreatorInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { creatorId } = await context.params;
  const deleted = await deleteCreator(creatorId);
  if (!deleted) return NextResponse.json({ error: "Creator not found" }, { status: 404 });
  return NextResponse.json({ entity_id: creatorEntityId, record_id: creatorId, deleted: true });
}
