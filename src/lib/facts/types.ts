import { z } from "zod";
import { FACT_CATEGORIES, type FactCategory } from "@/db/schema";

export const FACT_CATEGORY_LABELS: Record<FactCategory, string> = {
  company_overview: "Company Overview",
  capability: "Capability",
  case_study: "Case Study",
  team_bio: "Team Bio",
  certification: "Certification",
  security: "Security Posture",
  pricing: "Pricing Reference",
  boilerplate: "Boilerplate Q&A",
};

export const FACT_CATEGORY_PREFIXES: Record<FactCategory, string> = {
  company_overview: "CO",
  capability: "CAP",
  case_study: "CS",
  team_bio: "BIO",
  certification: "CERT",
  security: "SEC",
  pricing: "PRC",
  boilerplate: "BP",
};

export const factCodeSchema = z
  .string()
  .trim()
  .min(2, "Code must be at least 2 characters")
  .max(32, "Code must be at most 32 characters")
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "Use letters, numbers, dashes, or underscores")
  .transform((val) => val.toUpperCase());

const optionalDateSchema = z
  .union([
    z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
    z.literal(""),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === undefined ? undefined : val ? val : null));

const optionalTextSchema = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((val) => (val === undefined ? undefined : val ? val : null));

export const createFactSchema = z.object({
  code: factCodeSchema.optional(),
  category: z.enum(FACT_CATEGORIES),
  title: z.string().trim().min(1, "Title is required").max(200),
  content: z.string().trim().min(1, "Content is required").max(20_000),
  tags: z.array(z.string().trim().min(1).max(40)).max(25).default([]),
  sourceNote: optionalTextSchema(500),
  validUntil: optionalDateSchema,
  verified: z.boolean().default(true),
});

export const updateFactSchema = z.object({
  code: factCodeSchema.optional(),
  category: z.enum(FACT_CATEGORIES).optional(),
  title: z.string().trim().min(1, "Title is required").max(200).optional(),
  content: z.string().trim().min(1, "Content is required").max(20_000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(25).optional(),
  sourceNote: optionalTextSchema(500),
  validUntil: optionalDateSchema,
  verified: z.boolean().optional(),
});

export type CreateFactInput = z.input<typeof createFactSchema>;
export type UpdateFactInput = z.input<typeof updateFactSchema>;

export interface FactRecord {
  id: string;
  code: string;
  category: FactCategory;
  title: string;
  content: string;
  tags: string[];
  sourceNote: string | null;
  validUntil: string | null;
  verified: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface FactListStats {
  total: number;
  verified: number;
  expiringSoon: number;
  expired: number;
  byCategory: Record<FactCategory, number>;
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
  }
  return result;
}

export function parseTagsJson(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

/**
 * Converts free-form search input into a safe FTS5 prefix query so punctuation
 * (hyphens, colons, quotes, parentheses) never triggers SQLite syntax errors.
 */
export function buildFtsQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .trim()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token}"*`).join(" AND ");
}

export function getExpirationState(
  validUntil: string | null,
  todayIso = new Date().toISOString().slice(0, 10),
): "none" | "ok" | "expiring_soon" | "expired" {
  if (!validUntil) return "none";
  if (validUntil < todayIso) return "expired";

  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const targetMs = Date.parse(`${validUntil}T00:00:00Z`);
  const diffDays = Math.floor((targetMs - todayMs) / 86_400_000);
  if (diffDays <= 30) return "expiring_soon";
  return "ok";
}
