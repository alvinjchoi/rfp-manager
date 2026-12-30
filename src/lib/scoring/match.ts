import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDatabase, type DatabaseHandle } from "@/db";
import {
  requirementFacts,
  requirements,
  rfps,
  type MatchStatus,
} from "@/db/schema";
import { listFacts } from "@/lib/facts/repository";
import type { FactRecord } from "@/lib/facts/types";
import { createLlmClient, type LlmClient, type LlmConfig } from "@/lib/llm";
import { loadLlmSettingsRecord } from "@/lib/llm/settings";

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "must",
  "shall",
  "should",
  "will",
  "have",
  "has",
  "are",
  "was",
  "were",
  "into",
  "your",
  "our",
  "able",
  "provide",
  "support",
  "including",
  "required",
  "requirement",
  "vendor",
  "proposer",
]);

function significantTokens(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}_]+/u)
        .filter((token) => token.length >= 3 && !STOP_WORDS.has(token)),
    ),
  );
}

const llmMatchResultSchema = z.object({
  matches: z
    .array(
      z.object({
        requirementId: z.string(),
        status: z.enum(["covered", "partial", "gap", "unverified"]),
        factCodes: z.array(z.string()).default([]),
        note: z.string().max(400).nullable().optional(),
      }),
    )
    .default([]),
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

export interface ScoredSummary {
  total: number;
  covered: number;
  partial: number;
  gap: number;
  unverified: number;
  fitScore: number | null;
  usedLlm: boolean;
}

function deterministicMatch(
  reqText: string,
  allFacts: FactRecord[],
): { status: MatchStatus; facts: FactRecord[]; note: string } {
  const reqTokens = significantTokens(reqText);
  if (reqTokens.length === 0 || allFacts.length === 0) {
    return {
      status: "gap",
      facts: [],
      note: allFacts.length === 0 ? "Master Profile is empty." : "No matching facts found.",
    };
  }

  const scored = allFacts
    .map((fact) => {
      const haystack = `${fact.title} ${fact.content} ${fact.tags.join(" ")}`.toLowerCase();
      const hits = reqTokens.filter((token) => haystack.includes(token));
      return { fact, ratio: hits.length / reqTokens.length, hits };
    })
    .filter((entry) => entry.hits.length > 0)
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, 3);

  if (scored.length === 0) {
    return { status: "gap", facts: [], note: "No matching profile facts." };
  }

  const best = scored[0]!;
  const cited = scored.map((entry) => entry.fact);
  const codes = cited.map((f) => f.code).join(", ");

  if (best.ratio >= 0.5 && best.fact.verified) {
    return {
      status: "covered",
      facts: cited,
      note: `Auto-matched (${codes}). Verify wording before submission.`,
    };
  }
  if (best.ratio >= 0.5 && !best.fact.verified) {
    return {
      status: "unverified",
      facts: cited,
      note: `Matched unverified fact (${codes}).`,
    };
  }
  if (best.ratio >= 0.25) {
    return {
      status: "partial",
      facts: cited,
      note: `Partial overlap with ${codes}.`,
    };
  }
  return { status: "gap", facts: [], note: "Insufficient match in Master Profile." };
}

/**
 * Evaluates all requirements for an RFP against Master Profile facts.
 * Uses the configured LLM when available (strictly constraining citations to
 * real fact codes), and falls back to deterministic token matching otherwise.
 */
export async function scoreRfpRequirements(
  rfpId: string,
  options?: { handle?: DatabaseHandle; client?: LlmClient },
): Promise<ScoredSummary> {
  const handle = options?.handle ?? getDatabase();
  const reqRows = handle.db
    .select()
    .from(requirements)
    .where(eq(requirements.rfpId, rfpId))
    .all();

  if (reqRows.length === 0) {
    return {
      total: 0,
      covered: 0,
      partial: 0,
      gap: 0,
      unverified: 0,
      fitScore: null,
      usedLlm: false,
    };
  }

  const allFacts = listFacts({}, handle);
  const factByCode = new Map(allFacts.map((fact) => [fact.code.toUpperCase(), fact]));

  const decisions = new Map<
    string,
    { status: MatchStatus; facts: FactRecord[]; note: string | null }
  >();

  let usedLlm = false;
  if (allFacts.length > 0) {
    let client: LlmClient | null = options?.client ?? null;
    if (!client) {
      try {
        const config = loadLlmSettingsRecord(handle).config;
        if (isLlmUsable(config)) client = createLlmClient(config);
      } catch {
        client = null;
      }
    }

    if (client) {
      try {
        const factCatalog = allFacts
          .slice(0, 60)
          .map(
            (fact) =>
              `[${fact.code}] (${fact.category}${fact.verified ? ", verified" : ", unverified"}${fact.tags.length ? `; tags: ${fact.tags.join(", ")}` : ""}) ${fact.title}: ${fact.content.slice(0, 500)}`,
          )
          .join("\n");
        const reqList = reqRows
          .map(
            (req) =>
              `id=${req.id} ref=${req.refCode} kind=${req.kind} mandatory=${req.mandatory}: ${req.text}`,
          )
          .join("\n");

        const result = await client.generateJson(
          {
            temperature: 0,
            maxTokens: 2400,
            messages: [
              {
                role: "system",
                content:
                  'Evaluate EVERY RFP requirement strictly against the provided Master Profile facts. Never invent capabilities, certifications, domains, or fact codes. Return JSON {"matches":[{"requirementId","status":"covered|partial|gap|unverified","factCodes":["SEC-001"],"note":"short evidence anchor"}]}. Strict bar: (1) "covered" = verified fact(s) DIRECTLY and clearly satisfy the specific requirement — never a stretch (adjacent web/API work does NOT cover specialized domain platforms, named enterprise ERPs/POS systems, or regulated hardware); (2) "partial" = verified adjacent capability exists — state concretely what we already built AND the exact missing piece; (3) "unverified" = only unverified fact(s) apply (cite them); (4) "gap" = no direct or strong adjacent proof. NOTE STYLE (concise, <= 140 chars): name specific real products/integrations/clients directly (e.g., "Multi-site ordering APIs live in production; lacks named ERP connector." or "Postgres and REST APIs in production; no regulated domain proof."). NEVER say "in the facts", "No facts mention", "Master Profile", "provided catalog", or "No verified facts indicate". Do not omit any requirementId.',
              },
              {
                role: "user",
                content: `Facts:\n${factCatalog}\n\nRequirements:\n${reqList}`,
              },
            ],
          },
          llmMatchResultSchema,
        );

        usedLlm = true;
        for (const item of result.matches) {
          const matchedFacts = item.factCodes
            .map((code) => factByCode.get(code.trim().toUpperCase()))
            .filter((fact): fact is FactRecord => Boolean(fact));

          // Guard against hallucinated "covered" claims without any real fact citation.
          const status: MatchStatus =
            item.status === "covered" && matchedFacts.length === 0
              ? "gap"
              : item.status === "covered" && matchedFacts.every((f) => !f.verified)
                ? "unverified"
                : item.status;

          decisions.set(item.requirementId, {
            status,
            facts: matchedFacts,
            note: item.note ?? null,
          });
        }
      } catch {
        usedLlm = false;
      }
    }
  }

  let covered = 0;
  let partial = 0;
  let gap = 0;
  let unverified = 0;
  const now = Date.now();

  for (const req of reqRows) {
    const decided =
      decisions.get(req.id) ?? deterministicMatch(req.text, allFacts);

    if (decided.status === "covered" || decided.status === "pass") covered += 1;
    else if (decided.status === "partial") partial += 1;
    else if (decided.status === "unverified") unverified += 1;
    else gap += 1;

    handle.db
      .delete(requirementFacts)
      .where(eq(requirementFacts.requirementId, req.id))
      .run();

    for (const fact of decided.facts) {
      handle.db
        .insert(requirementFacts)
        .values({
          requirementId: req.id,
          factId: fact.id,
          relevanceNote: decided.note,
        })
        .onConflictDoNothing()
        .run();
    }

    handle.db
      .update(requirements)
      .set({
        matchStatus: decided.status,
        matchNote: decided.note,
        updatedAt: now,
      })
      .where(eq(requirements.id, req.id))
      .run();
  }

  const fitScore = Math.round(
    ((covered + partial * 0.5) / reqRows.length) * 100,
  );
  handle.db
    .update(rfps)
    .set({ fitScore, updatedAt: now })
    .where(eq(rfps.id, rfpId))
    .run();

  return {
    total: reqRows.length,
    covered,
    partial,
    gap,
    unverified,
    fitScore,
    usedLlm,
  };
}
