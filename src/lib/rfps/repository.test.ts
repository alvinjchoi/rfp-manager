import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "@/db";
import {
  addRequirement,
  createRfpRecord,
  deleteRfp,
  getRfpById,
  getRfpStageCounts,
  listRfps,
  updateRequirement,
  updateRfp,
} from "./repository";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function createTestDb(): DatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-repo-test-"));
  tempDirs.push(dir);
  const handle = openDatabase(path.join(dir, "test.db"));
  handles.push(handle);
  applyMigrations(handle);
  return handle;
}

afterEach(() => {
  while (handles.length > 0) {
    handles.pop()?.sqlite.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("rfps repository", () => {
  it("creates drafts from URLs, tracks stage counts, and updates requirement coverage", () => {
    const db = createTestDb();
    const rfp = createRfpRecord(
      {
        title: "Unified Data Dashboard",
        issuer: "Friendship Public Charter School",
        region: "US · DC",
        stage: "drafting",
        sourceUrl: "https://www.friendshipschools.org/procurement/rfp",
        dueDate: "2027-01-13",
        fetchStatus: "ok",
        requirements: [
          { text: "15 campus rollout support", mandatory: true },
          { text: "FERPA compliance", mandatory: true },
        ],
      },
      db,
    );

    expect(rfp.requirementsTotal).toBe(2);
    expect(rfp.requirementsCovered).toBe(0);
    expect(getRfpStageCounts(db).byStage.drafting).toBe(1);

    const firstReq = rfp.requirements[0]!;
    updateRequirement(rfp.id, firstReq.id, { matchStatus: "covered" }, db);
    const added = addRequirement(
      rfp.id,
      { text: "Provide three client references" },
      db,
    );
    expect(added.refCode).toBe("REQ-3");

    const refreshed = listRfps({ stage: "drafting", q: "friendship" }, db);
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]?.requirementsTotal).toBe(3);
    expect(refreshed[0]?.requirementsCovered).toBe(1);

    const partial = updateRfp(rfp.id, { nextAction: "Verify citations" }, db);
    expect(partial.issuer).toBe("Friendship Public Charter School");
    expect(partial.region).toBe("US · DC");
    expect(partial.sourceUrl).toBe(
      "https://www.friendshipschools.org/procurement/rfp",
    );
    expect(partial.dueDate).toBe("2027-01-13");
    expect(partial.nextAction).toBe("Verify citations");

    updateRfp(rfp.id, { stage: "review", docsReady: true }, db);
    expect(getRfpStageCounts(db).byStage.drafting).toBe(0);
    expect(getRfpStageCounts(db).byStage.review).toBe(1);

    deleteRfp(rfp.id, db);
    expect(getRfpById(rfp.id, db)).toBeNull();
  });
});
