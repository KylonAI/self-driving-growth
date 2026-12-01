import { NextResponse } from "next/server";
import { parsePaginationParams } from "@/lib/api/pagination";
import {
  createLaunch,
  LaunchValidationError,
  listLaunches,
  parseLaunchListControls,
  toLaunchListResponse,
  toLaunchResponse,
} from "@/lib/launches/server";

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const pagination = parsePaginationParams(searchParams);
  if (!pagination) {
    return NextResponse.json({ error: "Invalid pagination parameters" }, { status: 400 });
  }
  const controls = parseLaunchListControls(searchParams);
  if (!controls) {
    return NextResponse.json(
      { error: "from and to must be YYYY-MM-DD; unscheduled must be true or false." },
      { status: 400 },
    );
  }

  const result = await listLaunches(pagination, controls);
  return NextResponse.json(toLaunchListResponse(result));
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }

  try {
    const launch = await createLaunch(body.data as Record<string, unknown>);
    return NextResponse.json(toLaunchResponse(launch), { status: 201 });
  } catch (error) {
    if (error instanceof LaunchValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
