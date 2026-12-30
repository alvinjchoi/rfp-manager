import crypto from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { getDatabase, type DatabaseHandle } from "@/db";
import { proposalSections, type SectionKind } from "@/db/schema";
import { listFacts } from "@/lib/facts/repository";
import { validateDraftMarkdown } from "./validator";

export interface ProposalSectionRecord {
  id: string;
  rfpId: string;
  requirementId: string | null;
  kind: SectionKind;
  title: string;
  bodyMarkdown: string;
  citedFactIds: string[];
  citedFactCodes: string[];
  unknownCodes: string[];
  unverifiedCodes: string[];
  gapCount: number;
  uncitedSentences: number;
  excluded: boolean;
  updatedAt: number;
  sortOrder: number;
}

function hydrateSection(
  row: typeof proposalSections.$inferSelect,
  allFacts: ReturnType<typeof listFacts>,
): ProposalSectionRecord {
  const validation = validateDraftMarkdown(row.bodyMarkdown, allFacts);
  return {
    id: row.id,
    rfpId: row.rfpId,
    requirementId: row.requirementId,
    kind: row.kind,
    title: row.title,
    bodyMarkdown: row.bodyMarkdown,
    citedFactIds: validation.citedFactIds,
    citedFactCodes: validation.citedFactCodes,
    unknownCodes: validation.unknownCodes,
    unverifiedCodes: validation.unverifiedCodes,
    gapCount: validation.gapCount,
    uncitedSentences: validation.uncitedSentences,
    excluded: Boolean(row.excluded),
    updatedAt: row.updatedAt,
    sortOrder: row.sortOrder,
  };
}

export function listProposalSections(
  rfpId: string,
  handle: DatabaseHandle = getDatabase(),
): ProposalSectionRecord[] {
  const allFacts = listFacts({}, handle);
  const rows = handle.db
    .select()
    .from(proposalSections)
    .where(eq(proposalSections.rfpId, rfpId))
    .orderBy(asc(proposalSections.sortOrder))
    .all();
  return rows.map((row) => hydrateSection(row, allFacts));
}

export function createOrReplaceSection(
  input: {
    rfpId: string;
    requirementId?: string | null;
    kind: SectionKind;
    title: string;
    bodyMarkdown: string;
    sortOrder: number;
  },
  handle: DatabaseHandle = getDatabase(),
): ProposalSectionRecord {
  const allFacts = listFacts({}, handle);
  const validation = validateDraftMarkdown(input.bodyMarkdown, allFacts);
  const now = Date.now();

  const existing = input.requirementId
    ? handle.db
        .select()
        .from(proposalSections)
        .where(
          and(
            eq(proposalSections.rfpId, input.rfpId),
            eq(proposalSections.requirementId, input.requirementId),
          ),
        )
        .get()
    : input.kind === "executive_summary"
      ? handle.db
          .select()
          .from(proposalSections)
          .where(
            and(
              eq(proposalSections.rfpId, input.rfpId),
              eq(proposalSections.kind, "executive_summary"),
            ),
          )
          .get()
      : handle.db
          .select()
          .from(proposalSections)
          .where(
            and(
              eq(proposalSections.rfpId, input.rfpId),
              eq(proposalSections.kind, input.kind),
              eq(proposalSections.title, input.title),
            ),
          )
          .get();

  const id = existing?.id ?? `sec_${crypto.randomUUID()}`;
  if (existing) {
    handle.db
      .update(proposalSections)
      .set({
        title: input.title,
        bodyMarkdown: input.bodyMarkdown,
        citedFactIdsJson: JSON.stringify(validation.citedFactIds),
        gapCount: validation.gapCount,
        sortOrder: input.sortOrder,
        updatedAt: now,
      })
      .where(eq(proposalSections.id, id))
      .run();
  } else {
    handle.db
      .insert(proposalSections)
      .values({
        id,
        rfpId: input.rfpId,
        requirementId: input.requirementId ?? null,
        kind: input.kind,
        title: input.title,
        bodyMarkdown: input.bodyMarkdown,
        citedFactIdsJson: JSON.stringify(validation.citedFactIds),
        gapCount: validation.gapCount,
        sortOrder: input.sortOrder,
        updatedAt: now,
      })
      .run();
  }

  const saved = handle.db
    .select()
    .from(proposalSections)
    .where(eq(proposalSections.id, id))
    .get();
  if (!saved) throw new Error("Failed to read saved proposal section");
  return hydrateSection(saved, allFacts);
}

export function updateProposalSection(
  rfpId: string,
  sectionId: string,
  patch: { title?: string; bodyMarkdown?: string; excluded?: boolean },
  handle: DatabaseHandle = getDatabase(),
): ProposalSectionRecord | null {
  const existing = handle.db
    .select()
    .from(proposalSections)
    .where(
      and(
        eq(proposalSections.id, sectionId),
        eq(proposalSections.rfpId, rfpId),
      ),
    )
    .get();
  if (!existing) return null;

  const allFacts = listFacts({}, handle);
  const nextBody = patch.bodyMarkdown ?? existing.bodyMarkdown;
  const validation = validateDraftMarkdown(nextBody, allFacts);

  handle.db
    .update(proposalSections)
    .set({
      title: patch.title ?? existing.title,
      bodyMarkdown: nextBody,
      excluded: patch.excluded ?? existing.excluded,
      citedFactIdsJson: JSON.stringify(validation.citedFactIds),
      gapCount: validation.gapCount,
      updatedAt: Date.now(),
    })
    .where(eq(proposalSections.id, sectionId))
    .run();

  const updated = handle.db
    .select()
    .from(proposalSections)
    .where(eq(proposalSections.id, sectionId))
    .get();
  return updated ? hydrateSection(updated, allFacts) : null;
}

export function reorderProposalSections(
  rfpId: string,
  orderedSectionIds: string[],
  handle: DatabaseHandle = getDatabase(),
): ProposalSectionRecord[] {
  const existing = handle.db
    .select({ id: proposalSections.id })
    .from(proposalSections)
    .where(eq(proposalSections.rfpId, rfpId))
    .orderBy(asc(proposalSections.sortOrder))
    .all();

  const validIds = new Set(existing.map((row) => row.id));
  const seen = new Set<string>();
  const finalOrder: string[] = [];

  for (const id of orderedSectionIds) {
    if (validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      finalOrder.push(id);
    }
  }
  for (const row of existing) {
    if (!seen.has(row.id)) {
      finalOrder.push(row.id);
    }
  }

  const now = Date.now();
  const tx = handle.sqlite.transaction(() => {
    finalOrder.forEach((id, idx) => {
      handle.db
        .update(proposalSections)
        .set({ sortOrder: idx, updatedAt: now })
        .where(
          and(
            eq(proposalSections.id, id),
            eq(proposalSections.rfpId, rfpId),
          ),
        )
        .run();
    });
  });
  tx();

  return listProposalSections(rfpId, handle);
}

export function deleteProposalSection(
  rfpId: string,
  sectionId: string,
  handle: DatabaseHandle = getDatabase(),
): boolean {
  const result = handle.db
    .delete(proposalSections)
    .where(
      and(
        eq(proposalSections.id, sectionId),
        eq(proposalSections.rfpId, rfpId),
      ),
    )
    .run();
  return result.changes > 0;
}
