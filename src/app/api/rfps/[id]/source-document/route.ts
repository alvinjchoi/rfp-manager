import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/db";
import { requirementFacts, requirements } from "@/db/schema";
import { requireApiAuth } from "@/lib/auth/server";
import { extractAllRequirementsFromDocumentText } from "@/lib/intake/chunked-extract";
import { parseSourceDocument } from "@/lib/intake/document-parser";
import { addRequirement, getRfpById, updateRfp } from "@/lib/rfps/repository";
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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file field" }, { status: 400 });
  }
  const replace = formData.get("replace") === "1" || request.nextUrl.searchParams.get("replace") === "1";

  let parsed;
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    parsed = await parseSourceDocument(file.name, bytes, file.type);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to parse document" },
      { status: 400 },
    );
  }

  // Save full text (up to 500k chars in DB raw_text without clamping to old 40k API limit)
  const storedRawText = parsed.text.slice(0, 500_000);
  const { db } = getDatabase();
  const { rfps } = await import("@/db/schema");
  db.update(rfps)
    .set({
      rawText: storedRawText,
      sourceFileName: parsed.filename,
      fetchStatus: "ok",
      fetchNote: `Uploaded ${parsed.kind.toUpperCase()} (${parsed.text.length.toLocaleString()} chars${parsed.pageCount ? `, ${parsed.pageCount} pages/sheets` : ""})`,
      updatedAt: Date.now(),
    })
    .where(eq(rfps.id, id))
    .run();

  const extracted = await extractAllRequirementsFromDocumentText(parsed.text, {
    title: existing.title,
  });

  updateRfp(id, {
    rfpSize: extracted.rfpSize,
    ...(extracted.maxPages !== null ? { maxPages: extracted.maxPages } : {}),
    ...(existing.dueDate ? {} : extracted.dueDate ? { dueDate: extracted.dueDate } : {}),
    ...(existing.qaDeadline ? {} : extracted.qaDeadline ? { qaDeadline: extracted.qaDeadline } : {}),
  });

  let addedCount = 0;
  if (extracted.requirements.length > 0) {
    if (replace) clearRequirementsForRfp(id);
    for (const req of extracted.requirements) {
      addRequirement(id, {
        refCode: req.refCode,
        kind: req.kind,
        category: req.category ?? null,
        text: req.text,
        mandatory: req.mandatory,
      });
      addedCount += 1;
    }
    await scoreRfpRequirements(id);
  }

  return NextResponse.json({
    rfp: getRfpById(id),
    parsed: {
      kind: parsed.kind,
      filename: parsed.filename,
      chars: parsed.text.length,
      pageCount: parsed.pageCount,
      chunksProcessed: extracted.chunksProcessed,
    },
    addedCount,
    usedLlm: extracted.usedLlm,
    warning: extracted.warning,
  });
}
