import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { RFP_STAGES } from "@/db/schema";
import { requireApiAuth } from "@/lib/auth/server";
import { analyzeLinks } from "@/lib/intake/reextract";
import { fetchRfpUrl } from "@/lib/intake/url-fetcher";
import {
  createRfpRecord,
  getRfpById,
  getRfpStageCounts,
} from "@/lib/rfps/repository";
import { createRfpFromUrlSchema, type RfpDetail } from "@/lib/rfps/types";
import { scoreRfpRequirements } from "@/lib/scoring/match";

export const dynamic = "force-dynamic";

const bulkFromUrlSchema = z.object({
  urls: z.array(z.string().trim().min(1)).min(1).max(20),
  stage: z.enum(RFP_STAGES).default("drafting"),
});

async function ingestSingleUrl(
  input: z.output<typeof createRfpFromUrlSchema>,
): Promise<{ rfp: RfpDetail; usedLlm: boolean; warning: string | null }> {
  const primary = await fetchRfpUrl(input.url);
  const { fetched, draft, usedLlm, warning, label } =
    await analyzeLinks(primary, input.url, input.supportingUrl, input.title);

  const fetchStatus = warning && fetched.status === "ok" ? "partial" : fetched.status;
  const noteParts = [label === "supporting" ? "Used supporting link." : null, fetched.note, warning].filter(Boolean);

  let rfp = createRfpRecord({
    title: input.title ?? draft.title ?? fetched.title,
    issuer: input.issuer ?? draft.issuer ?? fetched.issuer,
    region: input.region ?? draft.region ?? null,
    stage: input.stage,
    priority: input.priority ?? null,
    rfpSize: draft.rfpSize ?? "medium",
    maxPages: draft.maxPages ?? null,
    dueDate: input.dueDate ?? draft.dueDate ?? null,
    qaDeadline: draft.qaDeadline ?? null,
    sourceUrl: primary.finalUrl,
    supportingUrl: input.supportingUrl ?? null,
    fetchStatus,
    fetchNote: noteParts.join(" ").slice(0, 500) || null,
    docsReady: false,
    summary: input.summary ?? draft.summary ?? null,
    rawText: fetched.text || null,
    nextAction: input.nextAction ?? draft.nextAction ?? "Finish draft",
    requirements: draft.requirements,
  });

  if (rfp.requirements.length > 0) {
    await scoreRfpRequirements(rfp.id);
    rfp = getRfpById(rfp.id) ?? rfp;
  }

  return { rfp, usedLlm, warning: warning ?? (fetchStatus !== "ok" ? fetched.note : null) };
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
    if (
      typeof body === "object" &&
      body !== null &&
      "urls" in body &&
      Array.isArray((body as { urls?: unknown }).urls)
    ) {
      const bulk = bulkFromUrlSchema.parse(body);
      const results = [];
      for (const rawUrl of bulk.urls) {
        const single = createRfpFromUrlSchema.safeParse({
          url: rawUrl,
          stage: bulk.stage,
        });
        if (!single.success) {
          results.push({
            url: rawUrl,
            ok: false,
            error: single.error.issues[0]?.message ?? "Invalid URL",
          });
          continue;
        }
        const ingested = await ingestSingleUrl(single.data);
        results.push({
          url: rawUrl,
          ok: true,
          rfp: ingested.rfp,
          usedLlm: ingested.usedLlm,
          warning: ingested.warning,
        });
      }
      const counts = getRfpStageCounts();
      return NextResponse.json({ results, counts }, { status: 201 });
    }

    const parsed = createRfpFromUrlSchema.parse(body);
    const ingested = await ingestSingleUrl(parsed);
    const counts = getRfpStageCounts();
    return NextResponse.json(
      {
        rfp: ingested.rfp,
        usedLlm: ingested.usedLlm,
        warning: ingested.warning,
        counts,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    console.error("Failed to create RFP from URL:", error);
    return NextResponse.json(
      { error: "Failed to create RFP draft from URL" },
      { status: 500 },
    );
  }
}
