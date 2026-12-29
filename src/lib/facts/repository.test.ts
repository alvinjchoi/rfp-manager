import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "@/db";
import {
  createFact,
  deleteFact,
  FactConflictError,
  FactNotFoundError,
  getFactById,
  getFactStats,
  listFacts,
  updateFact,
} from "./repository";
import { buildFtsQuery, getExpirationState } from "./types";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function createTestDb(): DatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-facts-test-"));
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

describe("facts repository", () => {
  it("auto-generates category codes and normalizes tags", () => {
    const db = createTestDb();
    const first = createFact(
      {
        category: "security",
        title: "Encryption at Rest",
        content: "All customer data uses AES-256 encryption.",
        tags: ["AES-256", "encryption", "  aes-256  "],
      },
      db,
    );
    const second = createFact(
      {
        category: "security",
        title: "TLS 1.3 In Transit",
        content: "All endpoints enforce TLS 1.3.",
      },
      db,
    );

    expect(first.code).toBe("SEC-001");
    expect(first.tags).toEqual(["aes-256", "encryption"]);
    expect(second.code).toBe("SEC-002");
  });

  it("rejects duplicate codes and missing records cleanly", () => {
    const db = createTestDb();
    createFact(
      {
        code: "cert-iso",
        category: "certification",
        title: "ISO 27001",
        content: "Certified.",
      },
      db,
    );

    expect(() =>
      createFact(
        {
          code: "CERT-ISO",
          category: "certification",
          title: "Duplicate ISO",
          content: "Duplicate.",
        },
        db,
      ),
    ).toThrow(FactConflictError);

    expect(() => deleteFact("missing-id", db)).toThrow(FactNotFoundError);
  });

  it("supports FTS5 search with punctuation, category filters, and updates", () => {
    const db = createTestDb();
    const soc = createFact(
      {
        code: "SEC-010",
        category: "security",
        title: "SOC 2 Type II Audit",
        content: "Completed annual audit with zero critical findings.",
        tags: ["soc2", "audit"],
        validUntil: "2026-12-20",
        verified: true,
      },
      db,
    );
    createFact(
      {
        code: "CS-001",
        category: "case_study",
        title: "GovCloud Migration",
        content: "Migrated 40 services to FedRAMP-ready architecture.",
        tags: ["govcloud", "migration"],
        validUntil: "2027-01-15",
        verified: false,
      },
      db,
    );

    expect(buildFtsQuery('SOC-2 (Type: "II")')).toBe(
      '"SOC"* AND "2"* AND "Type"* AND "II"*',
    );
    expect(listFacts({ q: "FedRAMP-ready" }, db).map((f) => f.code)).toEqual([
      "CS-001",
    ]);
    expect(listFacts({ verifiedOnly: true }, db).map((f) => f.code)).toEqual([
      "SEC-010",
    ]);
    expect(
      listFacts({ category: "security", q: "audit" }, db).map((f) => f.code),
    ).toEqual(["SEC-010"]);

    const updated = updateFact(
      soc.id,
      { title: "SOC 2 Renewed", validUntil: "2027-12-31" },
      db,
    );
    expect(updated.title).toBe("SOC 2 Renewed");
    expect(listFacts({ q: "renewed" }, db).map((f) => f.id)).toEqual([soc.id]);

    const partial = updateFact(soc.id, { verified: false }, db);
    expect(partial.validUntil).toBe("2027-12-31");
    expect(partial.title).toBe("SOC 2 Renewed");
    updateFact(soc.id, { verified: true }, db);

    const stats = getFactStats(db, "2026-12-29");
    expect(stats.total).toBe(2);
    expect(stats.verified).toBe(1);
    expect(stats.expiringSoon).toBe(1);
    expect(stats.expired).toBe(0);

    deleteFact(soc.id, db);
    expect(getFactById(soc.id, db)).toBeNull();
  });

  it("classifies expiration states accurately", () => {
    expect(getExpirationState(null, "2026-12-29")).toBe("none");
    expect(getExpirationState("2026-12-28", "2026-12-29")).toBe("expired");
    expect(getExpirationState("2027-01-10", "2026-12-29")).toBe("expiring_soon");
    expect(getExpirationState("2027-06-01", "2026-12-29")).toBe("ok");
  });
});
