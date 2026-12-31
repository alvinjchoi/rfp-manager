import { NextRequest, NextResponse } from "next/server";
import { RFP_SIZES, type RfpSize } from "@/db/schema";
import { requireApiAuth } from "@/lib/auth/server";
import { generateProposalDraft } from "@/lib/drafting/generator";
import {
  createDraftJob,
  getLatestDraftJob,
  updateDraftJob,
} from "@/lib/drafting/jobs";
import { listProposalSections } from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";
import { getRfpById } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function parseTier(raw: string | null, fallback: RfpSize): RfpSize {
  if (raw && (RFP_SIZES as readonly string[]).includes(raw)) return raw as RfpSize;
  return fallback;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  const sections = listProposalSections(id);
  return NextResponse.json({
    sections,
    readiness: getExportReadiness(sections, rfp),
    job: getLatestDraftJob(id),
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  if (["submitted", "won", "lost"].includes(rfp.stage)) {
    return NextResponse.json(
      { error: "Create a working draft before regenerating a submitted or closed proposal." },
      { status: 409 },
    );
  }
  const isAsync = request.nextUrl.searchParams.get("async") === "1";
  const tier = parseTier(request.nextUrl.searchParams.get("tier"), rfp.rfpSize ?? "medium");

  if (isAsync) {
    const coreCount = tier === "small" ? 2 : 4;
    const estTotal =
      1 + coreCount + (tier === "small" ? 0 : rfp.requirements.length + 1);
    const job = createDraftJob(id, tier, estTotal);

    void generateProposalDraft(id, {
      tier,
      maxPages: rfp.maxPages,
      onProgress: (completed, total, label) => {
        updateDraftJob(job.id, {
          completedSteps: completed,
          totalSteps: total,
          currentLabel: label,
        });
      },
    })
      .then((result) => {
        updateDraftJob(job.id, {
          status: "completed",
          completedSteps: estTotal,
          totalSteps: estTotal,
          currentLabel: result.warning ? "Review required" : "Done",
          usedLlm: result.usedLlm,
          warning: result.warning,
          finishedAt: Date.now(),
        });
      })
      .catch((error) => {
        updateDraftJob(job.id, {
          status: "failed",
          error: error instanceof Error ? error.message : "Draft generation failed",
          finishedAt: Date.now(),
        });
      });

    return NextResponse.json({ job }, { status: 202 });
  }

  try {
    const result = await generateProposalDraft(id, {
      tier,
      maxPages: rfp.maxPages,
    });
    return NextResponse.json({
      sections: result.sections,
      readiness: getExportReadiness(result.sections, rfp),
      usedLlm: result.usedLlm,
      warning: result.warning,
    });
  } catch (error) {
    console.error("Failed to generate proposal draft:", error);
    return NextResponse.json(
      { error: "Failed to generate proposal draft" },
      { status: 500 },
    );
  }
}
