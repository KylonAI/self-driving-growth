import { NextResponse } from "next/server";
import { CreatorInputError, createCreator, listCreators } from "@/lib/creators/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await listCreators());
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || typeof body.data !== "object" || body.data == null || Array.isArray(body.data)) {
    return NextResponse.json({ error: "Expected request body with object data." }, { status: 400 });
  }
  try {
    const created = await createCreator(body.data as Record<string, unknown>);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof CreatorInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
