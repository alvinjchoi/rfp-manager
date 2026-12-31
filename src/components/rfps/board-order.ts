import type { RfpStage } from "@/db/schema";

type Card = { id: string; stage: RfpStage };
type BoardOrder = Partial<Record<RfpStage, string[]>>;

export const boardKey = "rfp-manager:board-order:v1";

export function readOrder(): string {
  try {
    return window.localStorage.getItem(boardKey) ?? "";
  } catch {
    return "";
  }
}

export function subscribeOrder(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(boardKey, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(boardKey, refresh);
  };
}

export function parseOrder(raw: string): BoardOrder {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value) &&
        Object.values(value).every(ids => Array.isArray(ids) && ids.every(id => typeof id === "string"))) {
      return value;
    }
  } catch {
    // A corrupt browser preference must not hide the board.
  }
  return {};
}

// Only move visible cards. Unfiltered rows and new arrivals keep their slots.
export function orderLane<T extends Card>(rows: T[], stage: RfpStage, ids: string[]): T[] {
  const byId = new Map(rows.filter(row => row.stage === stage).map(row => [row.id, row]));
  const valid = new Set(ids.filter(id => byId.has(id)));
  const sorted = Array.from(valid, id => byId.get(id)!);
  let i = 0;
  return rows.map(row => valid.has(row.id) ? sorted[i++]! : row);
}
