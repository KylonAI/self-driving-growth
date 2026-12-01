import { NextResponse } from "next/server";
import { ActivityInputError, createActivity, listActivities } from "@/lib/activities/server";
import { requestActor } from "@/lib/kylon/request-actor";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const creatorId = new URL(request.url).searchParams.get("creator_id");
  return NextResponse.json(await listActivities(creatorId));
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }
  try {
    const created = await createActivity(body.data as Record<string, unknown>, requestActor(request).callerId, {
      detectReply: request.headers.get("x-desk-ui") !== "1",
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof ActivityInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
