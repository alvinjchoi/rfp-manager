import { getDatabase, type DatabaseHandle } from "@/db";
import { listFacts } from "@/lib/facts/repository";
import type { FactRecord } from "@/lib/facts/types";
import { createLlmClient, type LlmClient, type LlmConfig } from "@/lib/llm";
import { loadLlmSettingsRecord } from "@/lib/llm/settings";
import { getRfpById } from "@/lib/rfps/repository";
import type { RequirementRecord, RfpDetail } from "@/lib/rfps/types";
import {
  createOrReplaceSection,
  type ProposalSectionRecord,
} from "./repository";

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

function formatFactBlock(facts: FactRecord[]): string {
  return facts
    .map(
      (fact) =>
        `[${fact.code}] (${fact.category}${fact.verified ? ", verified" : ", UNVERIFIED"}) ${fact.title}\n${fact.content}`,
    )
    .join("\n\n");
}

function buildFallbackExecSummary(
  rfp: RfpDetail,
  facts: FactRecord[],
): string {
  const overviewFacts = facts
    .filter(
      (f) =>
        f.verified &&
        (f.category === "company_overview" ||
          f.category === "capability" ||
          f.category === "certification" ||
          f.category === "security"),
    )
    .slice(0, 5);

  const lines: string[] = [
    `We are pleased to submit our response for **${rfp.title}**${rfp.issuer ? ` issued by ${rfp.issuer}` : ""}.`,
  ];

  if (overviewFacts.length === 0) {
    lines.push(
      "[GAP: Add verified company overview, capability, and certification facts in Master Profile before finalizing this executive summary.]",
    );
  } else {
    lines.push("");
    for (const fact of overviewFacts) {
      const snippet = fact.content.replace(/\s+/g, " ").trim().slice(0, 220);
      lines.push(`- **${fact.title}:** ${snippet} [${fact.code}]`);
    }
  }

  const gapCount = rfp.requirements.filter(
    (r) => r.matchStatus === "gap" || r.matchStatus === "fail",
  ).length;
  if (gapCount > 0) {
    lines.push("");
    lines.push(
      `[GAP: ${gapCount} requirement(s) currently lack verified coverage and require human review before submission.]`,
    );
  }

  return lines.join("\n");
}

function buildFallbackRequirementAnswer(
  req: RequirementRecord,
  allFacts: FactRecord[],
): string {
  const factByCode = new Map(
    allFacts.map((fact) => [fact.code.toUpperCase(), fact]),
  );
  const linked = req.matchedFactCodes
    .map((code) => factByCode.get(code.toUpperCase()))
    .filter((fact): fact is FactRecord => Boolean(fact));

  if (linked.length === 0) {
    return `[GAP: No verified Master Profile fact is currently linked for "${req.text}". Add supporting evidence or write a reviewed response.]`;
  }

  const parts = linked.map((fact) => {
    const tag = fact.verified ? `[${fact.code}]` : `[${fact.code}] [GAP: Verify unverified fact ${fact.code}]`;
    return `${fact.title}: ${fact.content.replace(/\s+/g, " ").trim()} ${tag}`;
  });
  return parts.join("\n\n");
}

async function generateWithLlm(
  client: LlmClient,
  instructions: string,
  userContent: string,
): Promise<string> {
  return client.generateText({
    temperature: 0.2,
    maxTokens: 1200,
    messages: [
      {
        role: "system",
        content: `You draft proposal sections strictly grounded in verified Master Profile facts.\nRules:\n- Cite the exact fact code in square brackets (e.g. [SEC-001]) on every factual claim.\n- NEVER invent certifications, metrics, clients, dates, or capabilities not present in the provided facts.\n- Whenever a requirement or detail lacks verified support, insert an explicit [GAP: concise description] marker.\n- Write crisp, direct prose in Markdown with no preamble.\n${instructions}`,
      },
      { role: "user", content: userContent },
    ],
  });
}

export async function generateProposalDraft(
  rfpId: string,
  options?: { handle?: DatabaseHandle; client?: LlmClient },
): Promise<{ sections: ProposalSectionRecord[]; usedLlm: boolean; warning: string | null }> {
  const handle = options?.handle ?? getDatabase();
  const rfp = getRfpById(rfpId, handle);
  if (!rfp) throw new Error("RFP not found");

  const allFacts = listFacts({}, handle);
  let client: LlmClient | null = options?.client ?? null;
  if (!client) {
    try {
      const config = loadLlmSettingsRecord(handle).config;
      if (isLlmUsable(config)) client = createLlmClient(config);
    } catch {
      client = null;
    }
  }

  let usedLlm = false;
  let warning: string | null = null;
  const saved: ProposalSectionRecord[] = [];

  // 1. Executive Summary
  let execBody = buildFallbackExecSummary(rfp, allFacts);
  if (client && allFacts.length > 0) {
    try {
      execBody = await generateWithLlm(
        client,
        "Write a concise Executive Summary (2-4 short paragraphs or bullets).",
        `RFP: ${rfp.title}\nIssuer: ${rfp.issuer ?? "Unknown"}\nDue date: ${rfp.dueDate ?? "Unknown"}\nSummary: ${rfp.summary ?? "None"}\nRequirements count: ${rfp.requirements.length}\n\nVerified & available facts:\n${formatFactBlock(allFacts.slice(0, 30))}`,
      );
      usedLlm = true;
    } catch (error) {
      warning =
        error instanceof Error
          ? `Fell back to grounded template (${error.message})`
          : "Fell back to grounded template.";
    }
  }

  saved.push(
    createOrReplaceSection(
      {
        rfpId,
        requirementId: null,
        kind: "executive_summary",
        title: "Executive Summary",
        bodyMarkdown: execBody.trim(),
        sortOrder: 0,
      },
      handle,
    ),
  );

  // 2. Per-requirement matrix responses
  const factByCode = new Map(
    allFacts.map((fact) => [fact.code.toUpperCase(), fact]),
  );

  for (let i = 0; i < rfp.requirements.length; i += 1) {
    const req = rfp.requirements[i]!;
    const relevantFacts = req.matchedFactCodes
      .map((code) => factByCode.get(code.toUpperCase()))
      .filter((fact): fact is FactRecord => Boolean(fact));

    let body = buildFallbackRequirementAnswer(req, allFacts);
    if (client && relevantFacts.length > 0) {
      try {
        body = await generateWithLlm(
          client,
          "Answer this single RFP requirement strictly using the provided facts. Mark anything missing with [GAP: ...].",
          `Requirement ${req.refCode} (mandatory=${req.mandatory}): ${req.text}\n\nMatched facts:\n${formatFactBlock(relevantFacts)}`,
        );
        usedLlm = true;
      } catch (error) {
        if (!warning && error instanceof Error) {
          warning = `Some sections used grounded templates (${error.message})`;
        }
      }
    }

    saved.push(
      createOrReplaceSection(
        {
          rfpId,
          requirementId: req.id,
          kind: "requirement_answer",
          title: `${req.refCode}: ${req.text.slice(0, 80)}`,
          bodyMarkdown: body.trim(),
          sortOrder: i + 1,
        },
        handle,
      ),
    );
  }

  return { sections: saved, usedLlm, warning };
}
