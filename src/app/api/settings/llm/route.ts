import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { getPublicLlmSettings, saveLlmSettings } from "@/lib/llm/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const settings = getPublicLlmSettings();
  return NextResponse.json({ settings });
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
    const settings = saveLlmSettings(body as Parameters<typeof saveLlmSettings>[0]);
    return NextResponse.json({ settings });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    console.error("Failed to save LLM settings:", error);
    return NextResponse.json(
      { error: "Failed to save LLM settings" },
      { status: 500 },
    );
  }
}
