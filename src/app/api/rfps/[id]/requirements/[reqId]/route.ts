import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { RfpNotFoundError, updateRequirement } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; reqId: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id, reqId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const requirement = updateRequirement(
      id,
      reqId,
      body as Parameters<typeof updateRequirement>[2],
    );
    return NextResponse.json({ requirement });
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
    console.error("Failed to update requirement:", error);
    return NextResponse.json(
      { error: "Failed to update requirement" },
      { status: 500 },
    );
  }
}
