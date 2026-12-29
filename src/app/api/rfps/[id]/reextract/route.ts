import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/server";
import { extractRfpDraftFromFetchedPage } from "@/lib/intake/extract";
import { fetchRfpUrl, type FetchedPageResult } from "@/lib/intake/url-fetcher";
import {
  addRequirement,
  getRfpById,
  updateRfp,
} from "@/lib/rfps/repository";
import { scoreRfpRequirements } from "@/lib/scoring/match";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const existing = getRfpById(id);
  if (!existing) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  const refetch = request.nextUrl.searchParams.get("refetch") === "1";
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

  const { draft, usedLlm, warning } =
    await extractRfpDraftFromFetchedPage(fetched);

  const updated = updateRfp(id, {
    title: draft.title ?? existing.title,
    issuer: draft.issuer ?? existing.issuer,
    region: draft.region ?? existing.region,
    dueDate: draft.dueDate ?? existing.dueDate,
    qaDeadline: draft.qaDeadline ?? existing.qaDeadline,
    summary: draft.summary ?? existing.summary,
    fetchStatus: fetched.status,
    fetchNote: [fetched.note, warning].filter(Boolean).join(" ") || null,
  });

  if (existing.requirements.length === 0 && draft.requirements.length > 0) {
    for (const req of draft.requirements) {
      addRequirement(id, {
        refCode: req.refCode,
        kind: req.kind,
        category: req.category ?? null,
        text: req.text,
        mandatory: req.mandatory,
      });
    }
    await scoreRfpRequirements(id);
  }

  return NextResponse.json({
    rfp: getRfpById(id) ?? updated,
    usedLlm,
    warning,
  });
}
