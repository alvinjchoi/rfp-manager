import { MAX_SOURCE_CHARS } from "./status";
import type { RfpDetail, UpdateRfpInput } from "@/lib/rfps/types";
import { extractRfpDraftFromFetchedPage, type ExtractedRfpDraft } from "./extract";
import { fetchRfpUrl, type FetchedPageResult } from "./url-fetcher";

function isPlaceholderTitle(title: string | null | undefined, sourceUrl: string | null): boolean {
  const trimmed = title?.trim() ?? "";
  if (!trimmed) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (sourceUrl) {
    try {
      const host = new URL(sourceUrl).hostname.replace(/^www\./, "").toLowerCase();
      if (trimmed.toLowerCase() === host) return true;
    } catch {
      // ignore invalid URL
    }
  }
  return false;
}

export function shouldTrySupportingUrl(
  existing: Pick<RfpDetail, "sourceUrl" | "supportingUrl">,
  primaryFetched: Pick<FetchedPageResult, "status" | "text">,
  primaryDraft: Pick<ExtractedRfpDraft, "isRfp" | "requirements">,
): boolean {
  const supporting = existing.supportingUrl?.trim();
  if (!supporting) return false;
  if (supporting === existing.sourceUrl?.trim()) return false;
  return (
    primaryFetched.status !== "ok" ||
    primaryDraft.isRfp === false ||
    primaryDraft.requirements.length === 0 ||
    primaryFetched.text.trim().length < 400
  );
}

interface Extraction {
  fetched: FetchedPageResult;
  draft: ExtractedRfpDraft;
  usedLlm: boolean;
  warning: string | null;
  label: "source" | "supporting";
}

export async function analyzeLinks(
  fetched: FetchedPageResult,
  sourceUrl: string | null,
  supportingUrl?: string | null,
  expectedTitle?: string | null,
): Promise<Extraction> {
  const primary: Extraction = {
    fetched,
    ...await extractRfpDraftFromFetchedPage(fetched, { expectedTitle: expectedTitle ?? undefined }),
    label: "source",
  };
  if (!supportingUrl || !shouldTrySupportingUrl({ sourceUrl, supportingUrl }, fetched, primary.draft)) {
    return primary;
  }
  const support = await fetchRfpUrl(supportingUrl);
  if (!support.text.trim()) return primary;
  return pickBetterExtraction(primary, {
    fetched: support,
    ...await extractRfpDraftFromFetchedPage(support, {
      expectedTitle: expectedTitle ?? (primary.usedLlm && primary.draft.isRfp ? primary.draft.title ?? undefined : undefined),
    }),
    label: "supporting",
  });
}

export function pickBetterExtraction(primary: Extraction, fallback: Extraction) {
  const primaryReqs = primary.draft.isRfp === false ? 0 : primary.draft.requirements.length;
  const fallbackReqs = fallback.draft.isRfp === false ? 0 : fallback.draft.requirements.length;

  if (primaryReqs && fallbackReqs) {
    const primaryComplete = !primary.warning && primary.fetched.status === "ok";
    const fallbackComplete = !fallback.warning && fallback.fetched.status === "ok";
    if (primaryComplete !== fallbackComplete) return primaryComplete ? primary : fallback;
  }
  if (fallbackReqs > primaryReqs) return fallback;
  if (fallbackReqs < primaryReqs) return primary;

  const primaryOk = primary.fetched.status === "ok" && primary.draft.isRfp !== false;
  const fallbackOk = fallback.fetched.status === "ok" && fallback.draft.isRfp !== false;
  if (!primaryOk && fallbackOk) return fallback;
  if (primaryOk && !fallbackOk) return primary;

  if (fallback.fetched.text.trim().length > primary.fetched.text.trim().length + 200) {
    return fallback;
  }
  return primary;
}

export function mergeReextractedRfpPatch(
  existing: Pick<
    RfpDetail,
    | "title"
    | "issuer"
    | "region"
    | "dueDate"
    | "qaDeadline"
    | "summary"
    | "sourceUrl"
    | "rawText"
  >,
  chosen: {
    fetched: FetchedPageResult;
    draft: ExtractedRfpDraft;
    warning: string | null;
    label: "source" | "supporting";
  },
): UpdateRfpInput {
  const hasUsefulContent =
    !(chosen.warning && existing.rawText) &&
    chosen.fetched.status === "ok" &&
    chosen.draft.isRfp !== false &&
    (chosen.draft.requirements.length > 0 || chosen.fetched.text.trim().length >= 400);

  const noteParts = [
    ...(["dueDate", "qaDeadline"] as const).map(field => {
      const saved = existing[field]?.trim();
      const found = chosen.draft[field]?.trim();
      if (!hasUsefulContent || !saved || !found || saved === found) return null;
      return `Check ${field === "dueDate" ? "bid" : "Q&A"} deadline. Saved ${saved}, source says ${found}. Kept saved date.`;
    }),
    chosen.label === "supporting" ? "Used supporting link." : null,
    chosen.fetched.note,
    chosen.warning,
  ].filter(Boolean);

  const fetchNote = noteParts.join(" ").slice(0, 500) || null;
  const fetchStatus = chosen.fetched.status === "ok" && (chosen.warning || !chosen.draft.isRfp)
    ? "partial" : chosen.fetched.status;

  if (!hasUsefulContent) {
    return {
      fetchStatus,
      fetchNote,
    };
  }

  const nextTitle = isPlaceholderTitle(existing.title, existing.sourceUrl)
    ? chosen.draft.title || existing.title
    : existing.title;

  let nextSummary = existing.summary;
  const incomingSummary = chosen.draft.summary?.trim();
  if (!existing.summary?.trim() && incomingSummary) {
    nextSummary = incomingSummary;
  } else if (existing.summary && incomingSummary && existing.summary.includes("Sheet stage:")) {
    // Keep existing Sheet metadata block intact while refreshing summary only if empty above it.
    nextSummary = existing.summary;
  }

  const rawText =
    chosen.fetched.text.trim().length > (existing.rawText?.trim().length ?? 0)
      ? chosen.fetched.text.slice(0, MAX_SOURCE_CHARS)
      : undefined;

  return {
    title: nextTitle,
    issuer: existing.issuer?.trim() ? existing.issuer : chosen.draft.issuer ?? null,
    region: existing.region?.trim() ? existing.region : chosen.draft.region ?? null,
    dueDate: existing.dueDate?.trim() ? existing.dueDate : chosen.draft.dueDate ?? null,
    qaDeadline: existing.qaDeadline?.trim()
      ? existing.qaDeadline
      : chosen.draft.qaDeadline ?? null,
    summary: nextSummary,
    ...(chosen.draft.rfpSize ? { rfpSize: chosen.draft.rfpSize } : {}),
    ...(chosen.draft.maxPages !== undefined && chosen.draft.maxPages !== null
      ? { maxPages: chosen.draft.maxPages }
      : {}),
    fetchStatus,
    fetchNote,
    ...(rawText !== undefined ? { rawText } : {}),
  };
}
