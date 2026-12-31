import type { RfpFetchStatus } from "@/db/schema";

export const MAX_SOURCE_CHARS = 500_000;

const EMPTY_MATCH_LABELS: Record<RfpFetchStatus, string> = {
  failed: "Fetch failed",
  partial: "Check source",
  manual: "Not analyzed",
  ok: "No criteria",
};

export function emptyMatchLabel(status: RfpFetchStatus): string {
  return EMPTY_MATCH_LABELS[status];
}
