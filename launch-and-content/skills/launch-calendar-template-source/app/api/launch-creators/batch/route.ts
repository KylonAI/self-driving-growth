import { NextResponse } from "next/server";
import {
  createLaunchCreators,
  LaunchCreatorValidationError,
  toLaunchCreatorResponse,
} from "@/lib/launch-creators/server";

const maxBatch = 500;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { records?: unknown } | null;
  const records = body?.records;
  if (
    !Array.isArray(records) ||
    records.length === 0 ||
    records.length > maxBatch ||
    records.some((item) => typeof item !== "object" || item == null || Array.isArray(item))
  ) {
    return NextResponse.json(
      { error: `Expected records: an array of 1–${maxBatch} objects keyed by field id.` },
      { status: 400 },
    );
  }
  try {
    const created = await createLaunchCreators(records as Record<string, unknown>[]);
    return NextResponse.json(
      { created_count: created.length, records: created.map(toLaunchCreatorResponse) },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof LaunchCreatorValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
