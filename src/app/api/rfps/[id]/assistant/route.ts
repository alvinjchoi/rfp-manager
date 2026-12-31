import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import {
  listProposalSections,
  updateProposalSection,
} from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";
import { listFacts } from "@/lib/facts/repository";
import { createLlmClient, type LlmConfig } from "@/lib/llm";
import { loadLlmSettingsRecord } from "@/lib/llm/settings";
import { getRfpById } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

const assistantSchema = z.object({
  mode: z.enum(["ask", "change"]).default("ask"),
  prompt: z.string().trim().min(1).max(1500),
  sectionId: z.string().trim().nullable().optional(),
});

function isLlmUsable(config: LlmConfig): boolean {
  if (!config.model.trim()) return false;
  if (
    (config.provider === "anthropic" || config.provider === "gemini") &&
    !config.apiKey?.trim()
  ) {
    return false;
  }
  return true;
}

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const input = assistantSchema.parse(body);
    const config = loadLlmSettingsRecord().config;
    if (!isLlmUsable(config)) {
      return NextResponse.json(
        { error: "Configure an LLM model in Settings to use the assistant." },
        { status: 400 },
      );
    }

    const client = createLlmClient(config);
    const allFacts = listFacts({});
    const factContext = allFacts
      .slice(0, 60)
      .map(
        (f) =>
          `[${f.code}] (${f.category}${f.verified ? ", verified" : ", unverified"}) ${f.title}: ${f.content.slice(0, 400)}`,
      )
      .join("\n");
    const reqContext = rfp.requirements
      .map(
        (r) =>
          `${r.refCode} [${r.kind}/${r.matchStatus}] facts=${r.matchedFactCodes.join(",") || "none"}: ${r.text}${r.matchNote ? ` (${r.matchNote})` : ""}`,
      )
      .join("\n");

    const sections = listProposalSections(id);
    const targetSection = input.sectionId
      ? sections.find((section) => section.id === input.sectionId)
      : sections.find((section) => !section.excluded);
    if (input.sectionId && !targetSection) {
      return NextResponse.json({ error: "Section no longer exists. Refresh the draft." }, { status: 404 });
    }
    const baseContext = [
      input.mode === "ask" && input.sectionId && targetSection
        ? `Selected section (draft, not verified evidence): ${targetSection.title}\n${targetSection.bodyMarkdown}`
        : "",
      `RFP: ${rfp.title}`,
      `Issuer: ${rfp.issuer ?? "Unknown"} | Region: ${rfp.region ?? "Unknown"} | Due: ${rfp.dueDate ?? "Unknown"} | Q&A: ${rfp.qaDeadline ?? "Unknown"}`,
      rfp.summary ? `Summary: ${rfp.summary.slice(0, 1200)}` : "",
      reqContext ? `Requirements:\n${reqContext}` : "Requirements: none extracted yet.",
      factContext ? `Master Profile Facts:\n${factContext}` : "Master Profile: empty.",
      rfp.rawText ? `Source text excerpt:\n${rfp.rawText.slice(0, 10_000)}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    if (input.mode === "ask") {
      const answer = await client.generateText({
        temperature: 0.2,
        maxTokens: 900,
        messages: [
          {
            role: "system",
            content:
              "You are a concise bid advisor. Answer strictly from the provided RFP context and Master Profile facts. Cite verified facts with [CODE] inline. Clearly call out missing evidence or unverified facts instead of guessing. Respond briefly using clean bullet points where helpful.",
          },
          {
            role: "user",
            content: `${baseContext}\n\nQuestion: ${input.prompt}`,
          },
        ],
      });

      return NextResponse.json({
        mode: "ask",
        answer: answer.trim(),
        usedLlm: true,
      });
    }

    if (!targetSection) {
      return NextResponse.json(
        { error: "Generate a draft first before using Change mode." },
        { status: 400 },
      );
    }

    const revised = await client.generateText({
      temperature: 0.2,
      maxTokens: 1200,
      messages: [
        {
          role: "system",
          content:
            "Revise the provided proposal Markdown section according to the user's instruction. Keep every claim strictly grounded in the Master Profile facts and cite codes like [CO-001]. Whenever evidence is missing or unverified, keep or insert [GAP: concise description] rather than inventing capabilities, metrics, or certifications. Return ONLY the revised Markdown body with no preamble.",
        },
        {
          role: "user",
          content: `${baseContext}\n\nCurrent section (${targetSection.title}):\n${targetSection.bodyMarkdown}\n\nInstruction: ${input.prompt}`,
        },
      ],
    });

    const current = listProposalSections(id).find((s) => s.id === targetSection.id);
    if (!current || current.bodyMarkdown !== targetSection.bodyMarkdown || !revised.trim()) {
      return NextResponse.json({ error: "Draft changed or response was empty. Review and retry." }, { status: 409 });
    }
    const updated = updateProposalSection(id, targetSection.id, {
      bodyMarkdown: revised.trim(),
    });
    if (!updated) {
      return NextResponse.json({ error: "Section not found" }, { status: 404 });
    }
    const readiness = getExportReadiness(listProposalSections(id), rfp);

    return NextResponse.json({
      mode: "change",
      answer: `Updated "${updated.title}".`,
      section: updated,
      readiness,
      usedLlm: true,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    console.error("Assistant request failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Assistant failed" },
      { status: 502 },
    );
  }
}
