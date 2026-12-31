import crypto from "node:crypto";
import { and, asc, desc, eq, type SQL } from "drizzle-orm";
import { getDatabase, type DatabaseHandle } from "@/db";
import {
  RFP_STAGES,
  facts,
  requirementFacts,
  requirements,
  rfps,
  type RfpFetchStatus,
  type RfpPriority,
  type RfpSize,
  type RfpStage,
} from "@/db/schema";
import {
  createRequirementSchema,
  updateRequirementSchema,
  updateRfpSchema,
  type CreateRequirementInput,
  type RequirementRecord,
  type RfpDetail,
  type RfpListItem,
  type RfpStageCounts,
  type UpdateRequirementInput,
  type UpdateRfpInput,
} from "./types";

export class RfpNotFoundError extends Error {
  constructor(message = "RFP not found") {
    super(message);
    this.name = "RfpNotFoundError";
  }
}

export interface CreateRfpRecordInput {
  title: string;
  issuer?: string | null;
  region?: string | null;
  stage?: RfpStage;
  decision?: "pending" | "go" | "no_go";
  priority?: RfpPriority | null;
  rfpSize?: RfpSize;
  maxPages?: number | null;
  dueDate?: string | null;
  qaDeadline?: string | null;
  submissionFormat?: string | null;
  sourceUrl?: string | null;
  supportingUrl?: string | null;
  fetchStatus?: RfpFetchStatus;
  fetchNote?: string | null;
  docsReady?: boolean;
  summary?: string | null;
  rawText?: string | null;
  nextAction?: string | null;
  requirements?: Array<{
    refCode?: string;
    kind?: "eligibility" | "requirement";
    category?: string | null;
    text: string;
    mandatory?: boolean;
  }>;
}

function buildRequirementStats(
  rows: Array<{ rfpId: string; matchStatus: string }>,
): Map<string, { total: number; covered: number }> {
  const map = new Map<string, { total: number; covered: number }>();
  for (const row of rows) {
    const entry = map.get(row.rfpId) ?? { total: 0, covered: 0 };
    entry.total += 1;
    if (row.matchStatus === "covered" || row.matchStatus === "pass") {
      entry.covered += 1;
    }
    map.set(row.rfpId, entry);
  }
  return map;
}

function toRfpListItem(
  row: typeof rfps.$inferSelect,
  stats?: { total: number; covered: number },
): RfpListItem {
  return {
    id: row.id,
    title: row.title,
    issuer: row.issuer,
    region: row.region,
    stage: row.stage,
    decision: row.decision,
    priority: row.priority,
    rfpSize: row.rfpSize ?? "medium",
    maxPages: row.maxPages ?? null,
    dueDate: row.dueDate,
    qaDeadline: row.qaDeadline,
    sourceUrl: row.sourceUrl,
    supportingUrl: row.supportingUrl,
    fetchStatus: !stats?.total && row.fetchStatus === "ok" && /did not look like an RFP|login wall/i.test(row.fetchNote ?? "")
      ? "partial" : row.fetchStatus ?? "manual",
    fetchNote: row.fetchNote,
    docsReady: row.docsReady,
    summary: row.summary,
    nextAction: row.nextAction,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    requirementsTotal: stats?.total ?? 0,
    requirementsCovered: stats?.covered ?? 0,
  };
}

function toRequirementRecord(
  row: typeof requirements.$inferSelect,
  matchedFactCodes: string[] = [],
): RequirementRecord {
  return {
    id: row.id,
    rfpId: row.rfpId,
    refCode: row.refCode,
    kind: row.kind,
    category: row.category,
    text: row.text,
    mandatory: row.mandatory,
    matchStatus: row.matchStatus,
    matchNote: row.matchNote,
    matchedFactCodes,
    sortOrder: row.sortOrder,
  };
}

export function getRfpStageCounts(
  handle: DatabaseHandle = getDatabase(),
): RfpStageCounts {
  const byStage = Object.fromEntries(
    RFP_STAGES.map((stage) => [stage, 0]),
  ) as Record<RfpStage, number>;

  const rows = handle.db.select({ stage: rfps.stage }).from(rfps).all();
  for (const row of rows) {
    byStage[row.stage] += 1;
  }

  return { total: rows.length, byStage };
}

export function listRfps(
  params: { stage?: RfpStage; q?: string } = {},
  handle: DatabaseHandle = getDatabase(),
): RfpListItem[] {
  const conditions: SQL[] = [];
  if (params.stage) {
    conditions.push(eq(rfps.stage, params.stage));
  }

  const query = handle.db.select().from(rfps);
  const rows = (conditions.length > 0 ? query.where(and(...conditions)) : query)
    .orderBy(desc(rfps.updatedAt))
    .all();

  const reqRows = handle.db
    .select({ rfpId: requirements.rfpId, matchStatus: requirements.matchStatus })
    .from(requirements)
    .all();
  const statsMap = buildRequirementStats(reqRows);

  const q = params.q?.trim().toLowerCase();
  const items = rows.map((row) => toRfpListItem(row, statsMap.get(row.id)));
  if (!q) return items;

  return items.filter((item) =>
    [item.title, item.issuer, item.region, item.sourceUrl, item.summary]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(q)),
  );
}

export function getRfpById(
  id: string,
  handle: DatabaseHandle = getDatabase(),
): RfpDetail | null {
  const row = handle.db.select().from(rfps).where(eq(rfps.id, id)).get();
  if (!row) return null;

  const reqRows = handle.db
    .select()
    .from(requirements)
    .where(eq(requirements.rfpId, id))
    .orderBy(asc(requirements.sortOrder))
    .all();

  const factCodeMap = new Map<string, string[]>();
  if (reqRows.length > 0) {
    const linkRows = handle.db
      .select({
        requirementId: requirementFacts.requirementId,
        code: facts.code,
      })
      .from(requirementFacts)
      .innerJoin(facts, eq(facts.id, requirementFacts.factId))
      .all();

    for (const link of linkRows) {
      const list = factCodeMap.get(link.requirementId) ?? [];
      list.push(link.code);
      factCodeMap.set(link.requirementId, list);
    }
  }

  const stats = buildRequirementStats(reqRows).get(id);
  return {
    ...toRfpListItem(row, stats),
    rawText: row.rawText,
    requirements: reqRows.map((req) =>
      toRequirementRecord(req, factCodeMap.get(req.id) ?? []),
    ),
  };
}

export function createRfpRecord(
  input: CreateRfpRecordInput,
  handle: DatabaseHandle = getDatabase(),
): RfpDetail {
  const now = Date.now();
  const id = `rfp_${crypto.randomUUID()}`;

  handle.db
    .insert(rfps)
    .values({
      id,
      title: input.title,
      issuer: input.issuer ?? null,
      region: input.region ?? null,
      stage: input.stage ?? "drafting",
      decision: input.decision ?? "pending",
      priority: input.priority ?? null,
      rfpSize: input.rfpSize ?? "medium",
      maxPages: input.maxPages ?? null,
      dueDate: input.dueDate ?? null,
      qaDeadline: input.qaDeadline ?? null,
      submissionFormat: input.submissionFormat ?? null,
      sourceUrl: input.sourceUrl ?? null,
      supportingUrl: input.supportingUrl ?? null,
      fetchStatus: input.fetchStatus ?? "manual",
      fetchNote: input.fetchNote ?? null,
      docsReady: input.docsReady ?? false,
      summary: input.summary ?? null,
      rawText: input.rawText ?? null,
      nextAction: input.nextAction ?? "Finish draft",
      createdAt: now,
      updatedAt: now,
    })
    .run();

  if (input.requirements && input.requirements.length > 0) {
    input.requirements.forEach((req, idx) => {
      handle.db
        .insert(requirements)
        .values({
          id: `req_${crypto.randomUUID()}`,
          rfpId: id,
          refCode:
            req.refCode?.trim() ||
            `${req.kind === "eligibility" ? "ELIG" : "REQ"}-${idx + 1}`,
          kind: req.kind ?? "requirement",
          category: req.category ?? null,
          text: req.text,
          mandatory: req.mandatory ?? false,
          matchStatus: "unreviewed",
          sortOrder: idx,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });
  }

  const created = getRfpById(id, handle);
  if (!created) throw new Error("Failed to read created RFP");
  return created;
}

export function updateRfp(
  id: string,
  rawInput: UpdateRfpInput,
  handle: DatabaseHandle = getDatabase(),
): RfpDetail {
  const existing = getRfpById(id, handle);
  if (!existing) throw new RfpNotFoundError();

  const parsed = updateRfpSchema.parse(rawInput);

  handle.db
    .update(rfps)
    .set({
      title: parsed.title ?? existing.title,
      issuer: parsed.issuer !== undefined ? parsed.issuer : existing.issuer,
      region: parsed.region !== undefined ? parsed.region : existing.region,
      stage: parsed.stage ?? existing.stage,
      decision: parsed.decision ?? existing.decision,
      priority:
        parsed.priority !== undefined ? parsed.priority : existing.priority,
      rfpSize: parsed.rfpSize ?? existing.rfpSize,
      maxPages:
        parsed.maxPages !== undefined ? parsed.maxPages : existing.maxPages,
      dueDate: parsed.dueDate !== undefined ? parsed.dueDate : existing.dueDate,
      qaDeadline:
        parsed.qaDeadline !== undefined
          ? parsed.qaDeadline
          : existing.qaDeadline,
      sourceUrl:
        parsed.sourceUrl !== undefined ? parsed.sourceUrl : existing.sourceUrl,
      supportingUrl:
        parsed.supportingUrl !== undefined
          ? parsed.supportingUrl
          : existing.supportingUrl,
      fetchStatus: parsed.fetchStatus ?? existing.fetchStatus,
      fetchNote:
        parsed.fetchNote !== undefined ? parsed.fetchNote : existing.fetchNote,
      docsReady:
        parsed.docsReady !== undefined ? parsed.docsReady : existing.docsReady,
      summary: parsed.summary !== undefined ? parsed.summary : existing.summary,
      rawText:
        parsed.rawText !== undefined ? parsed.rawText : existing.rawText,
      nextAction:
        parsed.nextAction !== undefined
          ? parsed.nextAction
          : existing.nextAction,
      updatedAt: Date.now(),
    })
    .where(eq(rfps.id, id))
    .run();

  const updated = getRfpById(id, handle);
  if (!updated) throw new RfpNotFoundError();
  return updated;
}

export function deleteRfp(
  id: string,
  handle: DatabaseHandle = getDatabase(),
): void {
  const result = handle.db.delete(rfps).where(eq(rfps.id, id)).run();
  if (result.changes === 0) throw new RfpNotFoundError();
}

export function addRequirement(
  rfpId: string,
  rawInput: CreateRequirementInput,
  handle: DatabaseHandle = getDatabase(),
): RequirementRecord {
  const existing = getRfpById(rfpId, handle);
  if (!existing) throw new RfpNotFoundError();

  const parsed = createRequirementSchema.parse(rawInput);
  const now = Date.now();
  const id = `req_${crypto.randomUUID()}`;
  const sortOrder = existing.requirements.length;
  const refCode =
    parsed.refCode ??
    `${parsed.kind === "eligibility" ? "ELIG" : "REQ"}-${sortOrder + 1}`;

  handle.db
    .insert(requirements)
    .values({
      id,
      rfpId,
      refCode,
      kind: parsed.kind,
      category: parsed.category ?? null,
      text: parsed.text,
      mandatory: parsed.mandatory,
      matchStatus: parsed.matchStatus,
      matchNote: parsed.matchNote ?? null,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  handle.db
    .update(rfps)
    .set({ updatedAt: now })
    .where(eq(rfps.id, rfpId))
    .run();

  const created = handle.db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id))
    .get();
  if (!created) throw new Error("Failed to read created requirement");
  return toRequirementRecord(created);
}

export function updateRequirement(
  rfpId: string,
  reqId: string,
  rawInput: UpdateRequirementInput,
  handle: DatabaseHandle = getDatabase(),
): RequirementRecord {
  const existing = handle.db
    .select()
    .from(requirements)
    .where(and(eq(requirements.id, reqId), eq(requirements.rfpId, rfpId)))
    .get();
  if (!existing) throw new RfpNotFoundError("Requirement not found");

  const parsed = updateRequirementSchema.parse(rawInput);
  const now = Date.now();

  handle.db
    .update(requirements)
    .set({
      text: parsed.text ?? existing.text,
      kind: parsed.kind ?? existing.kind,
      category:
        parsed.category !== undefined ? parsed.category : existing.category,
      mandatory:
        parsed.mandatory !== undefined ? parsed.mandatory : existing.mandatory,
      matchStatus: parsed.matchStatus ?? existing.matchStatus,
      matchNote:
        parsed.matchNote !== undefined ? parsed.matchNote : existing.matchNote,
      updatedAt: now,
    })
    .where(eq(requirements.id, reqId))
    .run();

  handle.db
    .update(rfps)
    .set({ updatedAt: now })
    .where(eq(rfps.id, rfpId))
    .run();

  const updated = handle.db
    .select()
    .from(requirements)
    .where(eq(requirements.id, reqId))
    .get();
  if (!updated) throw new RfpNotFoundError("Requirement not found");
  return toRequirementRecord(updated);
}
