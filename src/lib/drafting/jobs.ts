import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { getDatabase, type DatabaseHandle } from "@/db";
import {
  draftJobs,
  type DraftJobStatus,
  type RfpSize,
} from "@/db/schema";

export interface DraftJobRecord {
  id: string;
  rfpId: string;
  status: DraftJobStatus;
  tier: RfpSize;
  totalSteps: number;
  completedSteps: number;
  currentLabel: string | null;
  usedLlm: boolean;
  warning: string | null;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
}

function toRecord(row: typeof draftJobs.$inferSelect): DraftJobRecord {
  return {
    id: row.id,
    rfpId: row.rfpId,
    status: row.status,
    tier: row.tier,
    totalSteps: row.totalSteps,
    completedSteps: row.completedSteps,
    currentLabel: row.currentLabel,
    usedLlm: Boolean(row.usedLlm),
    warning: row.warning,
    error: row.error,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export function createDraftJob(
  rfpId: string,
  tier: RfpSize,
  totalSteps: number,
  handle: DatabaseHandle = getDatabase(),
): DraftJobRecord {
  const id = `job_${crypto.randomUUID()}`;
  const startedAt = Date.now();
  handle.db
    .insert(draftJobs)
    .values({
      id,
      rfpId,
      status: "running",
      tier,
      totalSteps,
      completedSteps: 0,
      currentLabel: "Starting…",
      usedLlm: false,
      startedAt,
    })
    .run();

  return {
    id,
    rfpId,
    status: "running",
    tier,
    totalSteps,
    completedSteps: 0,
    currentLabel: "Starting…",
    usedLlm: false,
    warning: null,
    error: null,
    startedAt,
    finishedAt: null,
  };
}

export function updateDraftJob(
  jobId: string,
  patch: Partial<{
    status: DraftJobStatus;
    totalSteps: number;
    completedSteps: number;
    currentLabel: string | null;
    usedLlm: boolean;
    warning: string | null;
    error: string | null;
    finishedAt: number | null;
  }>,
  handle: DatabaseHandle = getDatabase(),
): void {
  handle.db.update(draftJobs).set(patch).where(eq(draftJobs.id, jobId)).run();
}

export function getLatestDraftJob(
  rfpId: string,
  handle: DatabaseHandle = getDatabase(),
): DraftJobRecord | null {
  const row = handle.db
    .select()
    .from(draftJobs)
    .where(eq(draftJobs.rfpId, rfpId))
    .orderBy(desc(draftJobs.startedAt))
    .get();
  return row ? toRecord(row) : null;
}
