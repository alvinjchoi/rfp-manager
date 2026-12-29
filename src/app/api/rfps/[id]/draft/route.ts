import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/server";
import { generateProposalDraft } from "@/lib/drafting/generator";
import { listProposalSections } from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";
import { getRfpById } from "@/lib/rfps/repository";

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

  const sections = listProposalSections(id);
  return NextResponse.json({
    sections,
    readiness: getExportReadiness(sections),
  });
}

export async function POST(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  try {
    const result = await generateProposalDraft(id);
    return NextResponse.json({
      sections: result.sections,
      readiness: getExportReadiness(result.sections),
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
