import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "./index";
import { facts, requirements, rfps } from "./schema";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function createTempDb(): DatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-manager-test-"));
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

describe("SQLite database setup", () => {
  it("enables WAL mode, foreign keys, and syncs facts into FTS5", () => {
    const { sqlite, db } = createTempDb();

    expect(sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);

    const now = Date.now();
    db.insert(facts)
      .values({
        id: "fact-1",
        code: "SEC-001",
        category: "security",
        title: "SOC 2 Type II Certification",
        content: "Annual independent audit completed by licensed CPA firm.",
        tagsJson: JSON.stringify(["soc2", "compliance"]),
        sourceNote: "2026 audit report",
        verified: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const searchInsert = sqlite
      .prepare(
        "SELECT f.code FROM facts_fts JOIN facts f ON f.rowid = facts_fts.rowid WHERE facts_fts MATCH ?",
      )
      .all("soc2") as Array<{ code: string }>;
    expect(searchInsert).toEqual([{ code: "SEC-001" }]);

    db.update(facts)
      .set({ title: "ISO 27001 Certification", tagsJson: JSON.stringify(["iso27001"]) })
      .where(eq(facts.id, "fact-1"))
      .run();

    const searchOld = sqlite
      .prepare("SELECT rowid FROM facts_fts WHERE facts_fts MATCH ?")
      .all("soc2");
    const searchNew = sqlite
      .prepare(
        "SELECT f.code FROM facts_fts JOIN facts f ON f.rowid = facts_fts.rowid WHERE facts_fts MATCH ?",
      )
      .all("iso27001") as Array<{ code: string }>;

    expect(searchOld).toHaveLength(0);
    expect(searchNew).toEqual([{ code: "SEC-001" }]);

    db.delete(facts).where(eq(facts.id, "fact-1")).run();
    expect(
      sqlite
        .prepare("SELECT rowid FROM facts_fts WHERE facts_fts MATCH ?")
        .all("iso27001"),
    ).toHaveLength(0);
  });

  it("cascades RFP deletes to requirements", () => {
    const { db } = createTempDb();
    const now = Date.now();

    db.insert(rfps)
      .values({
        id: "rfp-1",
        title: "Cloud Migration RFP",
        stage: "intake",
        decision: "pending",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(requirements)
      .values({
        id: "req-1",
        rfpId: "rfp-1",
        refCode: "REQ-1",
        kind: "requirement",
        text: "Must support SSO via SAML 2.0",
        mandatory: true,
        matchStatus: "unreviewed",
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.delete(rfps).where(eq(rfps.id, "rfp-1")).run();
    expect(db.select().from(requirements).all()).toHaveLength(0);
  });
});
