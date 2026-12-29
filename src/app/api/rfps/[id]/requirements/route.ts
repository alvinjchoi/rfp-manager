import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { addRequirement, RfpNotFoundError } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const requirement = addRequirement(
      id,
      body as Parameters<typeof addRequirement>[1],
    );
    return NextResponse.json({ requirement }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    if (error instanceof RfpNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("Failed to add requirement:", error);
    return NextResponse.json(
      { error: "Failed to add requirement" },
      { status: 500 },
    );
  }
}
