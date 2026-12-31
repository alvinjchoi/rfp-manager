import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "@/db";
import { createFact } from "@/lib/facts/repository";
import type { LlmClient } from "@/lib/llm";
import { createRfpRecord, getRfpById } from "@/lib/rfps/repository";
import { scoreRfpRequirements } from "./match";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function createTestDb(): DatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-score-test-"));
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

describe("scoreRfpRequirements", () => {
  it("matches requirements deterministically against Master Profile facts when no LLM is set", async () => {
    const handle = createTestDb();
    createFact(
      {
        code: "SEC-001",
        category: "security",
        title: "SOC 2 Type II Compliance",
        content: "Annual SOC 2 Type II audit with encryption at rest and SAML SSO support.",
        tags: ["soc2", "saml", "sso"],
        verified: true,
      },
      handle,
    );

    const rfp = createRfpRecord(
      {
        title: "School Portal RFP",
        stage: "drafting",
        requirements: [
          { text: "SOC 2 Type II and SAML SSO", mandatory: true },
          { text: "In-person hardware depot maintenance in Tokyo", mandatory: false },
        ],
      },
      handle,
    );

    const summary = await scoreRfpRequirements(rfp.id, { handle });
    expect(summary.usedLlm).toBe(false);
    expect(summary.covered).toBe(1);
    expect(summary.gap).toBe(1);
    expect(summary.fitScore).toBe(50);

    const refreshed = getRfpById(rfp.id, handle);
    expect(refreshed?.requirementsCovered).toBe(1);
    expect(refreshed?.requirements[0]?.matchedFactCodes).toEqual(["SEC-001"]);
    expect(refreshed?.requirements[1]?.matchStatus).toBe("gap");
  });

  it("downgrades hallucinated LLM covered claims that cite no real fact code", async () => {
    const handle = createTestDb();
    createFact(
      {
        code: "CERT-001",
        category: "certification",
        title: "ISO 9001",
        content: "Quality management certification.",
        verified: true,
      },
      handle,
    );

    const rfp = createRfpRecord(
      {
        title: "Defense Cloud RFP",
        stage: "drafting",
        requirements: [
          { text: "Must hold FedRAMP High authorization", mandatory: true },
        ],
      },
      handle,
    );

    const reqId = rfp.requirements[0]!.id;
    const fakeClient: LlmClient = {
      provider: "openai_compatible",
      model: "mock",
      generateText: vi.fn(),
      generateJson: vi.fn().mockResolvedValue({
        matches: [
          {
            requirementId: reqId,
            status: "covered",
            factCodes: ["FAKE-999"],
            note: "Hallucinated citation",
          },
        ],
      }),
    };

    const summary = await scoreRfpRequirements(rfp.id, {
      handle,
      client: fakeClient,
    });
    expect(summary.usedLlm).toBe(true);
    expect(summary.covered).toBe(0);
    expect(summary.gap).toBe(1);
  });
});

describe("scoring fallbacks", () => {
  it("keeps earlier model decisions when one batch fails, labels fallback and avoids substring or numeric false positives", async () => {
    const handle = createTestDb();
    createFact({ code: "SEC-001", category: "security", title: "SOC 1",
      content: "Social applications for a regional partner.", verified: true }, handle);
    const rfp = createRfpRecord({ title: "Example", requirements: [
      { text: "Secure portal" },
      ...Array.from({ length: 42 }, (_, i) => ({ text: i % 2 ? "SOC 2" : "SOCIALS" })),
    ] }, handle);
    const generateJson = vi.fn().mockResolvedValueOnce({ matches: [
      { requirementId: rfp.requirements[0]!.id, status: "partial", factCodes: ["SEC-001"], note: "Check portal scope." },
    ] }).mockRejectedValue(new Error("model unavailable"));
    const result = await scoreRfpRequirements(rfp.id, { handle, client: {
      provider: "gemini", model: "mock", generateText: vi.fn(), generateJson,
    } });
    expect(generateJson.mock.calls.length).toBeGreaterThan(1);
    expect(result.covered).toBe(0);
    const rows = getRfpById(rfp.id, handle)!.requirements;
    expect(rows[0]?.matchNote).toBe("Check portal scope.");
    expect(rows.at(-1)?.matchNote).toMatch(/keyword/i);
    expect(rows.at(-1)?.matchedFactCodes).toEqual([]);
  });
});
