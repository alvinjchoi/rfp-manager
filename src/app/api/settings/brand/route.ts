import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { loadBrandConfig, saveBrandConfig } from "@/lib/export/brand";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  return NextResponse.json({ brand: loadBrandConfig() });
}

export async function PUT(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const brand = saveBrandConfig(body as Parameters<typeof saveBrandConfig>[0]);
    return NextResponse.json({ brand });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    throw error;
  }
}
