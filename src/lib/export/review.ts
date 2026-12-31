import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { RfpDetail } from "@/lib/rfps/types";

type ReviewIssue = {
  sectionId?: string;
  requirementId?: string;
  message: string;
  marker?: string;
  offset?: number;
};

export interface ExportReadiness {
  totalGaps: number;
  unknownCitations: string[];
  unverifiedCitations: string[];
  uncitedSentences: number;
  issues: ReviewIssue[];
  ready: boolean;
}

const placeholders = /\[\s*(?:gap|todo|tbd|insert)\b[^\]]*(?:\]|$)|\b(?:TBD|TODO|TBC|pending review|pending verification|gap \/ requires exception or partner)\b/gi;

export function previewText(text: string) {
  return text.replace(placeholders, "Pending review");
}

export function getExportReadiness(
  sections: ProposalSectionRecord[],
  rfp?: Pick<RfpDetail, "requirements">,
): ExportReadiness {
  const included = sections.filter((s) => !s.excluded);
  const requirements = rfp?.requirements ?? [];
  const refs = new Set(requirements.map((r) => r.refCode.trim().toUpperCase()));
  const unknown = new Set<string>();
  const unverified = new Set<string>();
  const issues: ReviewIssue[] = [];
  let totalGaps = 0;
  let uncitedSentences = 0;

  if (!included.length) issues.push({ message: "Include at least one proposal section." });
  for (const section of included) {
    const { id: sectionId, bodyMarkdown } = section;
    if (!section.title.trim() || previewText(section.title) !== section.title) {
      issues.push({ sectionId, message: "Complete the section title before export." });
    }
    if (!bodyMarkdown.trim()) issues.push({ sectionId, message: "Write the missing section." });
    const markers = [...bodyMarkdown.matchAll(placeholders)];
    for (const match of markers) {
      const marker = match[0];
      const label = marker.replace(/^\[\s*(?:gap|todo|tbd)\s*:?\s*|\]$/gi, "").trim();
      issues.push({ sectionId, marker, offset: match.index, message: label || "Complete the missing response." });
    }
    const gapCount = markers.filter((match) => /^\[\s*gap\b/i.test(match[0])).length;
    if (section.gapCount > gapCount) {
      issues.push({ sectionId, message: "Check the remaining incomplete response." });
    }
    totalGaps += Math.max(section.gapCount, gapCount);
    uncitedSentences += section.uncitedSentences;
    for (const code of section.unknownCodes) {
      if (refs.has(code.trim().toUpperCase())) continue;
      unknown.add(code);
      issues.push({ sectionId, marker: code, message: `Check unknown reference [${code}].` });
    }
    for (const code of section.unverifiedCodes) {
      unverified.add(code);
      issues.push({ sectionId, marker: code, message: `Verify [${code}] in Master Profile or revise the claim.` });
    }
  }
  for (const req of requirements) {
    if (["covered", "pass"].includes(req.matchStatus) ||
      (req.matchStatus === "partial" && !req.mandatory)) continue;
    issues.push({ requirementId: req.id, message: `${req.refCode} · ${req.text}` });
  }
  return {
    totalGaps,
    unknownCitations: Array.from(unknown).sort(),
    unverifiedCitations: Array.from(unverified).sort(),
    uncitedSentences,
    issues,
    ready: issues.length === 0,
  };
}
