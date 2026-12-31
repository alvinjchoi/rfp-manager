import crypto from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { getDatabase, type DatabaseHandle } from "@/db";
import { proposalSections, type SectionKind } from "@/db/schema";
import { listFacts } from "@/lib/facts/repository";
import { getRfpById } from "@/lib/rfps/repository";
import type { RfpDetail } from "@/lib/rfps/types";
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

type SectionSlot = Pick<ProposalSectionRecord, "kind" | "title" | "requirementId">;

export type DraftSection = SectionSlot & { bodyMarkdown: string };

function slotKey(section: SectionSlot) {
  if (section.kind === "section") return `section:${section.title}`;
  if (section.kind === "requirement_answer") return `answer:${section.requirementId}`;
  return section.kind;
}

// Read first, wait for provider calls outside SQLite, then commit the whole plan
// only if the source and the user's edits still match this snapshot.
export function startDraftRevision(rfp: RfpDetail, handle: DatabaseHandle) {
  const read = () => handle.db.select().from(proposalSections)
    .where(eq(proposalSections.rfpId, rfp.id)).orderBy(asc(proposalSections.id)).all();
  const before = read();
  const bySlot = new Map(before.map((row) => [slotKey(row), row]));
  const commit = handle.sqlite.transaction((draft: DraftSection[]) => {
    if (JSON.stringify(before) !== JSON.stringify(read()) ||
        JSON.stringify(getRfpById(rfp.id, handle)) !== JSON.stringify(rfp)) {
      throw new Error("The proposal or its source changed during generation. Reload and retry.");
    }
    const facts = listFacts({}, handle);
    const used = new Set<string>();
    const updatedAt = Date.now();
    let preserved = 0;
    let archived = 0;
    for (const [sortOrder, section] of draft.entries()) {
      const prior = bySlot.get(slotKey(section));
      if (prior) used.add(prior.id);
      if (prior?.manualEdit) {
        handle.db.update(proposalSections).set({ sortOrder }).where(eq(proposalSections.id, prior.id)).run();
        preserved++;
        continue;
      }
      const validation = validateDraftMarkdown(section.bodyMarkdown, facts);
      const values = {
        ...section,
        updatedAt,
        sortOrder,
        manualEdit: false,
        citedFactIdsJson: JSON.stringify(validation.citedFactIds),
        gapCount: validation.gapCount,
      };
      if (prior) {
        handle.db.update(proposalSections).set(values).where(eq(proposalSections.id, prior.id)).run();
      } else {
        handle.db.insert(proposalSections)
          .values({ ...values, id: `sec_${crypto.randomUUID()}`, rfpId: rfp.id }).run();
      }
    }
    for (const row of before) {
      if (used.has(row.id)) continue;
      if (row.manualEdit) {
        // Pre-migration and imported text has no reliable authorship metadata.
        handle.db.update(proposalSections)
          .set({ excluded: true, sortOrder: draft.length + archived++, updatedAt })
          .where(eq(proposalSections.id, row.id)).run();
      } else {
        deleteProposalSection(rfp.id, row.id, handle);
      }
    }
    return { sections: listProposalSections(rfp.id, handle), preserved, archived };
  });
  return {
    isProtected: (slot: SectionSlot) => bySlot.get(slotKey(slot))?.manualEdit ?? false,
    commit: commit.immediate,
  };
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
      manualEdit: existing.manualEdit || nextBody !== existing.bodyMarkdown ||
        (patch.title !== undefined && patch.title !== existing.title),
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
