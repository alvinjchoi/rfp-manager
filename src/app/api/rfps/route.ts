import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { RFP_STAGES, type RfpStage } from "@/db/schema";
import { requireApiAuth } from "@/lib/auth/server";
import {
  createRfpRecord,
  getRfpStageCounts,
  listRfps,
} from "@/lib/rfps/repository";
import { createRfpSchema } from "@/lib/rfps/types";

export const dynamic = "force-dynamic";

function isStage(value: string | null): value is RfpStage {
  return value !== null && (RFP_STAGES as readonly string[]).includes(value);
}

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { searchParams } = request.nextUrl;
  const stageParam = searchParams.get("stage");
  const q = searchParams.get("q") ?? undefined;
  const stage = isStage(stageParam) ? stageParam : undefined;

  if (stageParam && stageParam !== "all" && !stage) {
    return NextResponse.json(
      { error: `Invalid stage: ${stageParam}` },
      { status: 400 },
    );
  }

  const rfps = listRfps({ stage, q });
  const counts = getRfpStageCounts();
  return NextResponse.json({ rfps, counts });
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
    const parsed = createRfpSchema.parse(body);
    const rfp = createRfpRecord({
      title: parsed.title,
      issuer: parsed.issuer ?? null,
      region: parsed.region ?? null,
      stage: parsed.stage,
      decision: parsed.decision,
      priority: parsed.priority ?? null,
      dueDate: parsed.dueDate ?? null,
      qaDeadline: parsed.qaDeadline ?? null,
      submissionFormat: parsed.submissionFormat ?? null,
      sourceUrl: parsed.sourceUrl ?? null,
      supportingUrl: parsed.supportingUrl ?? null,
      fetchStatus: parsed.fetchStatus,
      fetchNote: parsed.fetchNote ?? null,
      docsReady: parsed.docsReady,
      summary: parsed.summary ?? null,
      rawText: parsed.rawText ?? null,
      nextAction: parsed.nextAction ?? null,
    });
    const counts = getRfpStageCounts();
    return NextResponse.json({ rfp, counts }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    console.error("Failed to create RFP:", error);
    return NextResponse.json(
      { error: "Failed to create RFP" },
      { status: 500 },
    );
  }
}
