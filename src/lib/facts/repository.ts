import crypto from "node:crypto";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { getDatabase, type DatabaseHandle } from "@/db";
import { FACT_CATEGORIES, facts, type FactCategory } from "@/db/schema";
import {
  buildFtsQuery,
  createFactSchema,
  FACT_CATEGORY_PREFIXES,
  getExpirationState,
  normalizeTags,
  parseTagsJson,
  updateFactSchema,
  type CreateFactInput,
  type FactListStats,
  type FactRecord,
  type UpdateFactInput,
} from "./types";

type FactRow = typeof facts.$inferSelect;

export class FactConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FactConflictError";
  }
}

export class FactNotFoundError extends Error {
  constructor(message = "Fact not found") {
    super(message);
    this.name = "FactNotFoundError";
  }
}

function toFactRecord(row: FactRow): FactRecord {
  return {
    id: row.id,
    code: row.code,
    category: row.category,
    title: row.title,
    content: row.content,
    tags: parseTagsJson(row.tagsJson),
    sourceNote: row.sourceNote,
    validUntil: row.validUntil,
    verified: row.verified,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as Error & { code?: string }).code;
  const causeCode = (error.cause as { code?: string } | undefined)?.code;
  return (
    code === "SQLITE_CONSTRAINT_UNIQUE" ||
    causeCode === "SQLITE_CONSTRAINT_UNIQUE" ||
    error.message.includes("UNIQUE constraint failed")
  );
}

export interface ListFactsParams {
  q?: string;
  category?: FactCategory;
  verifiedOnly?: boolean;
}

export function getNextFactCode(
  category: FactCategory,
  handle: DatabaseHandle = getDatabase(),
): string {
  const prefix = FACT_CATEGORY_PREFIXES[category];
  const rows = handle.db
    .select({ code: facts.code })
    .from(facts)
    .where(sql`${facts.code} LIKE ${`${prefix}-%`}`)
    .all();

  let maxNum = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  for (const row of rows) {
    const match = pattern.exec(row.code);
    if (!match) continue;
    const num = Number(match[1]);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  }

  return `${prefix}-${String(maxNum + 1).padStart(3, "0")}`;
}

export function listFacts(
  params: ListFactsParams = {},
  handle: DatabaseHandle = getDatabase(),
): FactRecord[] {
  const conditions: SQL[] = [];

  if (params.category) {
    conditions.push(eq(facts.category, params.category));
  }
  if (params.verifiedOnly) {
    conditions.push(eq(facts.verified, true));
  }

  const ftsQuery = params.q ? buildFtsQuery(params.q) : null;
  if (ftsQuery) {
    const matchedIds = handle.sqlite
      .prepare(
        `SELECT f.id
         FROM facts_fts
         JOIN facts f ON f.rowid = facts_fts.rowid
         WHERE facts_fts MATCH ?
         ORDER BY bm25(facts_fts)`,
      )
      .all(ftsQuery) as Array<{ id: string }>;

    if (matchedIds.length === 0) {
      return [];
    }

    const orderedIds = matchedIds.map((row) => row.id);
    conditions.push(inArray(facts.id, orderedIds));

    const rows = handle.db
      .select()
      .from(facts)
      .where(and(...conditions))
      .all();

    const rank = new Map(orderedIds.map((id, idx) => [id, idx]));
    rows.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    return rows.map(toFactRecord);
  }

  const query = handle.db.select().from(facts);
  const rows = (
    conditions.length > 0 ? query.where(and(...conditions)) : query
  )
    .orderBy(desc(facts.updatedAt))
    .all();

  return rows.map(toFactRecord);
}

export function getFactById(
  id: string,
  handle: DatabaseHandle = getDatabase(),
): FactRecord | null {
  const row = handle.db.select().from(facts).where(eq(facts.id, id)).get();
  return row ? toFactRecord(row) : null;
}

export function createFact(
  rawInput: CreateFactInput,
  handle: DatabaseHandle = getDatabase(),
): FactRecord {
  const parsed = createFactSchema.parse(rawInput);
  const now = Date.now();
  const id = `fact_${crypto.randomUUID()}`;
  const code = parsed.code ?? getNextFactCode(parsed.category, handle);

  try {
    handle.db
      .insert(facts)
      .values({
        id,
        code,
        category: parsed.category,
        title: parsed.title,
        content: parsed.content,
        tagsJson: JSON.stringify(normalizeTags(parsed.tags)),
        sourceNote: parsed.sourceNote ?? null,
        validUntil: parsed.validUntil ?? null,
        verified: parsed.verified,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new FactConflictError(`Fact code "${code}" is already in use.`);
    }
    throw error;
  }

  const created = getFactById(id, handle);
  if (!created) throw new Error("Failed to read created fact");
  return created;
}

export function updateFact(
  id: string,
  rawInput: UpdateFactInput,
  handle: DatabaseHandle = getDatabase(),
): FactRecord {
  const existing = getFactById(id, handle);
  if (!existing) {
    throw new FactNotFoundError();
  }

  const parsed = updateFactSchema.parse(rawInput);
  const nextCode = parsed.code ?? existing.code;

  try {
    handle.db
      .update(facts)
      .set({
        code: nextCode,
        category: parsed.category ?? existing.category,
        title: parsed.title ?? existing.title,
        content: parsed.content ?? existing.content,
        tagsJson: JSON.stringify(
          parsed.tags !== undefined ? normalizeTags(parsed.tags) : existing.tags,
        ),
        sourceNote:
          parsed.sourceNote !== undefined
            ? parsed.sourceNote
            : existing.sourceNote,
        validUntil:
          parsed.validUntil !== undefined
            ? parsed.validUntil
            : existing.validUntil,
        verified:
          parsed.verified !== undefined ? parsed.verified : existing.verified,
        updatedAt: Date.now(),
      })
      .where(eq(facts.id, id))
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new FactConflictError(`Fact code "${nextCode}" is already in use.`);
    }
    throw error;
  }

  const updated = getFactById(id, handle);
  if (!updated) throw new FactNotFoundError();
  return updated;
}

export function deleteFact(
  id: string,
  handle: DatabaseHandle = getDatabase(),
): void {
  const result = handle.db.delete(facts).where(eq(facts.id, id)).run();
  if (result.changes === 0) {
    throw new FactNotFoundError();
  }
}

export function getFactStats(
  handle: DatabaseHandle = getDatabase(),
  todayIso = new Date().toISOString().slice(0, 10),
): FactListStats {
  const rows = handle.db
    .select({
      category: facts.category,
      verified: facts.verified,
      validUntil: facts.validUntil,
    })
    .from(facts)
    .all();

  const byCategory = Object.fromEntries(
    FACT_CATEGORIES.map((category) => [category, 0]),
  ) as Record<FactCategory, number>;

  let verified = 0;
  let expiringSoon = 0;
  let expired = 0;

  for (const row of rows) {
    byCategory[row.category] += 1;
    if (row.verified) verified += 1;
    const state = getExpirationState(row.validUntil, todayIso);
    if (state === "expiring_soon") expiringSoon += 1;
    if (state === "expired") expired += 1;
  }

  return {
    total: rows.length,
    verified,
    expiringSoon,
    expired,
    byCategory,
  };
}
