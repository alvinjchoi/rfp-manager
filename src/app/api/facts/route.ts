import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { FACT_CATEGORIES, type FactCategory } from "@/db/schema";
import { requireApiAuth } from "@/lib/auth/server";
import {
  createFact,
  FactConflictError,
  getFactStats,
  listFacts,
} from "@/lib/facts/repository";

export const dynamic = "force-dynamic";

function isFactCategory(value: string | null): value is FactCategory {
  return value !== null && (FACT_CATEGORIES as readonly string[]).includes(value);
}

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { searchParams } = request.nextUrl;
  const q = searchParams.get("q") ?? undefined;
  const categoryParam = searchParams.get("category");
  const verifiedOnly = searchParams.get("verified") === "true";

  const category = isFactCategory(categoryParam) ? categoryParam : undefined;
  if (categoryParam && categoryParam !== "all" && !category) {
    return NextResponse.json(
      { error: `Invalid category: ${categoryParam}` },
      { status: 400 },
    );
  }

  const facts = listFacts({ q, category, verifiedOnly });
  const stats = getFactStats();
  return NextResponse.json({ facts, stats });
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const fact = createFact(body as Parameters<typeof createFact>[0]);
    const stats = getFactStats();
    return NextResponse.json({ fact, stats }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    if (error instanceof FactConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Failed to create fact:", error);
    return NextResponse.json(
      { error: "Failed to create fact" },
      { status: 500 },
    );
  }
}
