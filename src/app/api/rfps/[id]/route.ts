import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import {
  deleteRfp,
  getRfpById,
  getRfpStageCounts,
  RfpNotFoundError,
  updateRfp,
} from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }
  return NextResponse.json({ rfp });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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
    const rfp = updateRfp(id, body as Parameters<typeof updateRfp>[1]);
    const counts = getRfpStageCounts();
    return NextResponse.json({ rfp, counts });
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
    console.error("Failed to update RFP:", error);
    return NextResponse.json(
      { error: "Failed to update RFP" },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  try {
    deleteRfp(id);
    const counts = getRfpStageCounts();
    return NextResponse.json({ ok: true, counts });
  } catch (error) {
    if (error instanceof RfpNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("Failed to delete RFP:", error);
    return NextResponse.json(
      { error: "Failed to delete RFP" },
      { status: 500 },
    );
  }
}
