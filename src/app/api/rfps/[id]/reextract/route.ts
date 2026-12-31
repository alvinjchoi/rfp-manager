import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/db";
import { requirementFacts, requirements } from "@/db/schema";
import { requireApiAuth } from "@/lib/auth/server";
import {
  mergeReextractedRfpPatch,
  analyzeLinks,
} from "@/lib/intake/reextract";
import { fetchRfpUrl, type FetchedPageResult } from "@/lib/intake/url-fetcher";
import {
  addRequirement,
  getRfpById,
  updateRfp,
} from "@/lib/rfps/repository";
import { scoreRfpRequirements } from "@/lib/scoring/match";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function clearRequirementsForRfp(rfpId: string) {
  const { db } = getDatabase();
  const existingReqs = db
    .select({ id: requirements.id })
    .from(requirements)
    .where(eq(requirements.rfpId, rfpId))
    .all();
  for (const row of existingReqs) {
    db.delete(requirementFacts)
      .where(eq(requirementFacts.requirementId, row.id))
      .run();
  }
  db.delete(requirements).where(eq(requirements.rfpId, rfpId)).run();
}

export async function POST(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const existing = getRfpById(id);
  if (!existing) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  const refetch = request.nextUrl.searchParams.get("refetch") === "1";
  const replace = request.nextUrl.searchParams.get("replace") === "1";
  const clearIfNotRfp = request.nextUrl.searchParams.get("clear") === "1";
  let fetched: FetchedPageResult;

  if ((refetch || !existing.rawText) && existing.sourceUrl) {
    fetched = await fetchRfpUrl(existing.sourceUrl);
  } else {
    fetched = {
      finalUrl: existing.sourceUrl ?? "",
      status: existing.fetchStatus,
      httpStatus: null,
      contentType: null,
      title: existing.title,
      issuer: existing.issuer ?? "",
      description: existing.summary,
      text: existing.rawText ?? "",
      source: existing.rawText ? "page" : "none",
      doubtful: false,
      note: existing.fetchNote,
    };
  }

  const chosen = await analyzeLinks(fetched, existing.sourceUrl, existing.supportingUrl, existing.title);

  const patch = mergeReextractedRfpPatch(existing, chosen);
  const updated = updateRfp(id, patch);

  const hasValidReqs =
    chosen.draft.isRfp !== false && chosen.draft.requirements.length > 0;

  const incomplete = Boolean(chosen.warning) || chosen.fetched.status === "partial" || chosen.fetched.status === "failed";
  const preserve = incomplete && existing.requirements.length > 0;
  if (hasValidReqs && !preserve && (replace || existing.requirements.length === 0)) {
    if (replace) clearRequirementsForRfp(id);
    for (const req of chosen.draft.requirements) {
      addRequirement(id, {
        refCode: req.refCode,
        kind: req.kind,
        category: req.category ?? null,
        text: req.text,
        mandatory: req.mandatory,
      });
    }
    await scoreRfpRequirements(id);
  } else if (clearIfNotRfp && chosen.fetched.status === "ok" && chosen.draft.isRfp === false) {
    clearRequirementsForRfp(id);
  }

  return NextResponse.json({
    rfp: getRfpById(id) ?? updated,
    usedLlm: chosen.usedLlm,
    warning: preserve && !clearIfNotRfp
      ? `${chosen.warning || chosen.fetched.note || "Source incomplete."} Previous requirements were kept.`
      : patch.fetchNote?.startsWith("Check ") ? patch.fetchNote : chosen.warning,
    sourceUsed: chosen.label,
    isRfp: chosen.draft.isRfp !== false,
  });
}
