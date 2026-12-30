import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "@/db";
import { createFact } from "@/lib/facts/repository";
import type { LlmClient } from "@/lib/llm";
import { createRfpRecord } from "@/lib/rfps/repository";
import { scoreRfpRequirements } from "@/lib/scoring/match";
import { generateProposalDraft } from "./generator";
import { reorderProposalSections, updateProposalSection } from "./repository";
import { validateDraftMarkdown } from "./validator";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function createTestDb(): DatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-draft-test-"));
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

describe("draft validator and generator", () => {
  it("flags unknown citations, unverified facts, gaps, and uncited sentences", () => {
    const handle = createTestDb();
    const sec = createFact(
      {
        code: "SEC-001",
        category: "security",
        title: "SOC 2",
        content: "Verified audit.",
        verified: true,
      },
      handle,
    );
    const cert = createFact(
      {
        code: "CERT-009",
        category: "certification",
        title: "Draft ISO",
        content: "In progress.",
        verified: false,
      },
      handle,
    );

    const validation = validateDraftMarkdown(
      [
        "We hold SOC 2 Type II certification [SEC-001].",
        "Our ISO certification is pending verification [CERT-009].",
        "We also claim FedRAMP High authorization [FAKE-777].",
        "This substantive sentence contains no citation marker at all.",
        "[GAP: Provide three public-sector references]",
      ].join("\n"),
      [sec, cert],
    );

    expect(validation.citedFactCodes).toEqual(["CERT-009", "SEC-001"]);
    expect(validation.unknownCodes).toEqual(["FAKE-777"]);
    expect(validation.unverifiedCodes).toEqual(["CERT-009"]);
    expect(validation.gapCount).toBe(1);
    expect(validation.uncitedSentences).toBe(2);
  });

  it("extracts comma-separated citations inside one bracket group", () => {
    const handle = createTestDb();
    const f1 = createFact(
      { code: "CO-001", category: "company_overview", title: "Legal", content: "Corp.", verified: true },
      handle,
    );
    const f2 = createFact(
      { code: "CAP-001", category: "capability", title: "Web", content: "Web apps.", verified: true },
      handle,
    );
    const validation = validateDraftMarkdown(
      "Delivered hospitality platforms since 2019 [CO-001, CAP-001, FAKE-999].",
      [f1, f2],
    );
    expect(validation.citedFactCodes).toEqual(["CAP-001", "CO-001"]);
    expect(validation.unknownCodes).toEqual(["FAKE-999"]);
    expect(validation.uncitedSentences).toBe(0);
  });

  it("generates grounded fallback sections with explicit GAP markers", async () => {
    const handle = createTestDb();
    createFact(
      {
        code: "SEC-001",
        category: "security",
        title: "SOC 2 Type II",
        content: "Annual independent audit covering encryption and SSO.",
        tags: ["soc2", "sso"],
        verified: true,
      },
      handle,
    );

    const rfp = createRfpRecord(
      {
        title: "City Portal RFP",
        issuer: "Metro City",
        stage: "drafting",
        requirements: [
          { text: "SOC 2 Type II and SSO support", mandatory: true },
          { text: "On-site physical security guards in Mars", mandatory: false },
        ],
      },
      handle,
    );

    await scoreRfpRequirements(rfp.id, { handle });
    const draft = await generateProposalDraft(rfp.id, { handle });
    expect(draft.usedLlm).toBe(false);
    expect(draft.sections).toHaveLength(8);
    expect(draft.sections[0]?.title).toBe("Executive Summary");
    expect(draft.sections[1]?.title).toContain("Corporate Overview");
    expect(draft.sections[2]?.title).toContain("Technical Approach");
    expect(draft.sections[3]?.title).toContain("Implementation Plan");
    expect(draft.sections[4]?.title).toContain("Commercial Approach");
    expect(draft.sections[7]?.title).toContain("Submission Readiness");
    expect(draft.sections[0]?.citedFactCodes).toContain("SEC-001");
    expect(draft.sections[5]?.citedFactCodes).toContain("SEC-001");
    expect(draft.sections[6]?.gapCount).toBeGreaterThanOrEqual(1);

    const edited = updateProposalSection(
      rfp.id,
      draft.sections[6]!.id,
      { bodyMarkdown: "Handled via partner [FAKE-001]." },
      handle,
    );
    expect(edited?.unknownCodes).toEqual(["FAKE-001"]);
  });

  it("uses provided LLM client when available", async () => {
    const handle = createTestDb();
    createFact(
      {
        code: "CO-001",
        category: "company_overview",
        title: "Acme Corp",
        content: "Founded 2020.",
        verified: true,
      },
      handle,
    );
    const rfp = createRfpRecord({ title: "Quick RFP", stage: "drafting" }, handle);
    const client: LlmClient = {
      provider: "openai_compatible",
      model: "mock",
      generateText: vi
        .fn()
        .mockResolvedValue("Acme Corp has operated since 2020 [CO-001]."),
      generateJson: vi.fn(),
    };

    const result = await generateProposalDraft(rfp.id, { handle, client });
    expect(result.usedLlm).toBe(true);
    expect(result.sections[0]?.citedFactCodes).toEqual(["CO-001"]);
  });

  it("persists section excluded visibility and reorder order", async () => {
    const handle = createTestDb();
    createFact(
      {
        code: "SEC-001",
        category: "security",
        title: "SOC 2",
        content: "Annual audit.",
        tags: ["soc2"],
        verified: true,
      },
      handle,
    );
    const rfp = createRfpRecord(
      {
        title: "Order Test RFP",
        stage: "drafting",
        requirements: [
          { text: "SOC 2 audit", mandatory: true },
          { text: "24/7 phone desk", mandatory: false },
        ],
      },
      handle,
    );
    const draft = await generateProposalDraft(rfp.id, { handle });
    expect(draft.sections.length).toBeGreaterThanOrEqual(3);

    const [first, second, third] = draft.sections;
    const reordered = reorderProposalSections(
      rfp.id,
      [third!.id, first!.id, second!.id],
      handle,
    );
    expect(reordered.slice(0, 3).map((s) => s.id)).toEqual([
      third!.id,
      first!.id,
      second!.id,
    ]);

    const hidden = updateProposalSection(
      rfp.id,
      third!.id,
      { excluded: true },
      handle,
    );
    expect(hidden?.excluded).toBe(true);
  });

  it("adapts generated sections to small vs large RFP tiers", async () => {
    const handle = createTestDb();
    createFact(
      {
        code: "CO-001",
        category: "company_overview",
        title: "Acme",
        content: "Public sector software.",
        verified: true,
      },
      handle,
    );
    const rfp = createRfpRecord(
      {
        title: "Tiered RFP",
        stage: "drafting",
        requirements: [{ text: "Cloud hosting", mandatory: true }],
      },
      handle,
    );

    const small = await generateProposalDraft(rfp.id, {
      handle,
      tier: "small",
    });
    expect(small.sections).toHaveLength(3);
    expect(small.sections[1]?.title).toContain("Approach, Scope");

    const large = await generateProposalDraft(rfp.id, {
      handle,
      tier: "large",
      maxPages: 36,
    });
    expect(large.sections.some((s) => s.title.includes("Subcontracting"))).toBe(true);
    expect(large.sections.some((s) => s.title.includes("Section L/M"))).toBe(true);
  });
});
