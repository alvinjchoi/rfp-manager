import { getRfpById } from "@/lib/rfps/repository";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import {
  deleteProposalSection,
  listProposalSections,
  updateProposalSection,
} from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";

export const dynamic = "force-dynamic";

const patchSectionSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  bodyMarkdown: z.string().max(40_000).optional(),
  excluded: z.boolean().optional(),
});

type RouteContext = { params: Promise<{ id: string; sectionId: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id, sectionId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchSectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const section = updateProposalSection(id, sectionId, parsed.data);
  if (!section) {
    return NextResponse.json({ error: "Section not found" }, { status: 404 });
  }

  const sections = listProposalSections(id);
  return NextResponse.json({
    section,
    readiness: getExportReadiness(sections, getRfpById(id) ?? undefined),
  });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id, sectionId } = await context.params;
  const deleted = deleteProposalSection(id, sectionId);
  if (!deleted) {
    return NextResponse.json({ error: "Section not found" }, { status: 404 });
  }

  const sections = listProposalSections(id);
  return NextResponse.json({
    ok: true,
    readiness: getExportReadiness(sections, getRfpById(id) ?? undefined),
  });
}
