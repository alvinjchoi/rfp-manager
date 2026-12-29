import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import {
  deleteFact,
  FactConflictError,
  FactNotFoundError,
  getFactById,
  getFactStats,
  updateFact,
} from "@/lib/facts/repository";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const fact = getFactById(id);
  if (!fact) {
    return NextResponse.json({ error: "Fact not found" }, { status: 404 });
  }
  return NextResponse.json({ fact });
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
    const fact = updateFact(id, body as Parameters<typeof updateFact>[1]);
    const stats = getFactStats();
    return NextResponse.json({ fact, stats });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    if (error instanceof FactNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof FactConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Failed to update fact:", error);
    return NextResponse.json(
      { error: "Failed to update fact" },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  try {
    deleteFact(id);
    const stats = getFactStats();
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    if (error instanceof FactNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("Failed to delete fact:", error);
    return NextResponse.json(
      { error: "Failed to delete fact" },
      { status: 500 },
    );
  }
}
