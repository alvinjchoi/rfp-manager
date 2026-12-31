import { getRfpById } from "@/lib/rfps/repository";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { reorderProposalSections } from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";

export const dynamic = "force-dynamic";

const reorderSchema = z.object({
  sectionIds: z.array(z.string().min(1)).min(1).max(2000),
});

type RouteContext = { params: Promise<{ id: string }> };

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

  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const sections = reorderProposalSections(id, parsed.data.sectionIds);
  return NextResponse.json({
    sections,
    readiness: getExportReadiness(sections, getRfpById(id) ?? undefined),
  });
}
