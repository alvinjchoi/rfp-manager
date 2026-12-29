import type { FactRecord } from "@/lib/facts/types";

export interface DraftValidationResult {
  citedFactCodes: string[];
  citedFactIds: string[];
  unknownCodes: string[];
  unverifiedCodes: string[];
  gaps: string[];
  gapCount: number;
  uncitedSentences: number;
}

const CITATION_PATTERN = /\[([A-Z][A-Z0-9_-]{1,31})\]/g;
const GAP_PATTERN = /\[GAP(?::\s*([^\]]*))?\]/gi;

/**
 * Deterministically validates a Markdown draft section against real Master
 * Profile facts: extracts [CODE] citations, flags invented/unverified codes,
 * and counts explicit [GAP: ...] placeholders.
 */
export function validateDraftMarkdown(
  markdown: string,
  allFacts: FactRecord[],
): DraftValidationResult {
  const factByCode = new Map(
    allFacts.map((fact) => [fact.code.toUpperCase(), fact]),
  );

  const validCodes = new Set<string>();
  const validIds = new Set<string>();
  const unknownCodes = new Set<string>();
  const unverifiedCodes = new Set<string>();

  for (const match of markdown.matchAll(CITATION_PATTERN)) {
    const code = match[1]?.toUpperCase();
    if (!code || code === "GAP" || code === "TODO" || code === "TBD") continue;

    const fact = factByCode.get(code);
    if (!fact) {
      unknownCodes.add(code);
      continue;
    }
    validCodes.add(fact.code);
    validIds.add(fact.id);
    if (!fact.verified) {
      unverifiedCodes.add(fact.code);
    }
  }

  const gaps: string[] = [];
  for (const match of markdown.matchAll(GAP_PATTERN)) {
    const label = match[1]?.trim() || "Human review required";
    gaps.push(label);
  }

  // Count non-heading, non-gap prose sentences lacking any [CODE] citation.
  let uncitedSentences = 0;
  const lines = markdown.split("\n");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("|") || line.startsWith("---")) {
      continue;
    }
    const stripped = line.replace(/^[-*>\d.]+\s*/, "").trim();
    if (stripped.length < 30) continue;
    if (/\[GAP(?::[^\]]*)?\]/i.test(stripped)) continue;
    const hasValidCitation = Array.from(stripped.matchAll(CITATION_PATTERN)).some(
      (match) => {
        const code = match[1]?.toUpperCase();
        return code !== undefined && validCodes.has(code);
      },
    );
    if (!hasValidCitation) {
      uncitedSentences += 1;
    }
  }

  return {
    citedFactCodes: Array.from(validCodes).sort(),
    citedFactIds: Array.from(validIds),
    unknownCodes: Array.from(unknownCodes).sort(),
    unverifiedCodes: Array.from(unverifiedCodes).sort(),
    gaps,
    gapCount: gaps.length,
    uncitedSentences,
  };
}
