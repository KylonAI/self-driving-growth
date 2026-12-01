import { NextResponse } from "next/server";
import { parsePaginationParams } from "@/lib/api/pagination";
import {
  createLaunchCreators,
  LaunchCreatorValidationError,
  listLaunchCreators,
  toLaunchCreatorListResponse,
  toLaunchCreatorResponse,
} from "@/lib/launch-creators/server";

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const pagination = parsePaginationParams(searchParams);
  if (!pagination) {
    return NextResponse.json({ error: "Invalid pagination parameters" }, { status: 400 });
  }
  const launchId = searchParams.get("launch_id") ?? undefined;
  const result = await listLaunchCreators(pagination, launchId || undefined);
  return NextResponse.json(toLaunchCreatorListResponse(result));
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }
  try {
    const [creator] = await createLaunchCreators([body.data as Record<string, unknown>]);
    return NextResponse.json(toLaunchCreatorResponse(creator), { status: 201 });
  } catch (error) {
    if (error instanceof LaunchCreatorValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
