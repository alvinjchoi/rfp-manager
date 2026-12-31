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
import { listProposalSections, reorderProposalSections, updateProposalSection } from "./repository";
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

describe("draft regeneration", () => {
  function setup() {
    const handle = createTestDb();
    const rfp = createRfpRecord({
      title: "Public archive",
      rawText: "Initial terms. " + ".".repeat(16500) + "\nAddendum Q&A\nElectronic bids need no hard copies.\n" + ".".repeat(11000),
      requirements: [
        { text: "Provide full text search over archive records.", mandatory: true },
      ],
    }, handle);
    const generateText = vi.fn<LlmClient["generateText"]>(async ({ messages }) =>
      messages[1]!.content.includes("Requirement REQ-1")
        ? "We propose indexing the archive. Test an exact phrase and a zero-result query."
        : "Plan for " + messages[0]!.content.slice(-80),
    );
    const client: LlmClient = { provider: "openai_compatible", model: "mock", generateText, generateJson: vi.fn() };
    return { id: rfp.id, handle, client, generateText };
  }

  it("commits the current tier only and preserves authored sections when the shape changes", async () => {
    const { id, handle, client } = setup();
    const large = await generateProposalDraft(id, { handle, tier: "large", client });
    const small = await generateProposalDraft(id, { handle, tier: "small", client });
    expect(listProposalSections(id, handle)).toEqual(small.sections);
    expect(small.sections).toHaveLength(3);
    expect(small.sections.some((s) => s.id === large.sections[1]!.id)).toBe(false);
    updateProposalSection(id, small.sections[0]!.id, { bodyMarkdown: "Approved introduction" }, handle);
    updateProposalSection(id, small.sections[1]!.id, { bodyMarkdown: "Approved scope" }, handle);
    const next = await generateProposalDraft(id, { handle, tier: "large", client });
    expect(next.sections[0]?.bodyMarkdown).toBe("Approved introduction");
    expect(next.sections.find(s => s.bodyMarkdown === "Approved scope")?.excluded).toBe(true);
    expect(next.sections.filter(s => !s.excluded)).toHaveLength(7);
    expect(next.warning).toMatch(/preserved/i);
  });

  it("uses clarifications and writes a proposed, review-gated answer without evidence", async () => {
    const { id, handle, client, generateText } = setup();
    const result = await generateProposalDraft(id, { handle, client });
    expect(generateText).toHaveBeenCalledTimes(6);
    for (const [{ messages }] of generateText.mock.calls) {
      expect(messages[1]?.content).toContain("Electronic bids need no hard copies.");
    }
    const answer = result.sections.find(s => s.kind === "requirement_answer")!;
    expect(answer.bodyMarkdown).toContain("indexing the archive");
    expect(answer.gapCount).toBeGreaterThan(0);
    expect(result.warning).toMatch(/review/i);
    expect(result.sections.at(-1)?.bodyMarkdown).not.toMatch(/Form A|SOC 2|VPAT/);
  });

  it("leaves prior content intact on provider failure, empty output or a concurrent edit", async () => {
    const { id, handle, client, generateText } = setup();
    const original = await generateProposalDraft(id, { handle, tier: "large", client });
    generateText.mockResolvedValueOnce("New opening").mockRejectedValueOnce(new Error("Provider failed"));
    await expect(generateProposalDraft(id, { handle, client })).rejects.toThrow();
    expect(listProposalSections(id, handle)).toEqual(original.sections);
    generateText.mockResolvedValueOnce("   ");
    await expect(generateProposalDraft(id, { handle, client })).rejects.toThrow();
    expect(listProposalSections(id, handle)).toEqual(original.sections);
    generateText.mockImplementationOnce(async () => {
      updateProposalSection(id, original.sections[1]!.id, { bodyMarkdown: "Concurrent edit" }, handle);
      return "Another opening";
    });
    await expect(generateProposalDraft(id, { handle, client })).rejects.toThrow(/changed/i);
    const reloaded = listProposalSections(id, handle);
    expect(reloaded[0]).toEqual(original.sections[0]);
    expect(reloaded[1]?.bodyMarkdown).toBe("Concurrent edit");
  });

  it("rolls back earlier writes if inserting a later section fails", async () => {
    const { id, handle, client } = setup();
    const original = await generateProposalDraft(id, { handle, tier: "small", client });
    handle.sqlite.exec("CREATE TRIGGER reject_answer BEFORE INSERT ON proposal_sections WHEN NEW.kind='requirement_answer' BEGIN SELECT RAISE(ABORT, 'failed insert'); END;");
    await expect(generateProposalDraft(id, { handle, tier: "large", client })).rejects.toThrow("failed insert");
    expect(listProposalSections(id, handle)).toEqual(original.sections);
  });
});

it("protects pre-migration text on upgrade, including edits made before provenance tracking", async () => {
  const migrations = fs.mkdtempSync(path.join(os.tmpdir(), "draft-migrations-"));
  tempDirs.push(migrations);
  fs.cpSync(path.resolve("src/db/migrations"), migrations, { recursive: true });
  const journal = path.join(migrations, "meta/_journal.json");
  const data = JSON.parse(fs.readFileSync(journal, "utf8"));
  data.entries = data.entries.slice(0, 5);
  fs.writeFileSync(journal, JSON.stringify(data));
  const handle = openDatabase(":memory:");
  handles.push(handle);
  applyMigrations(handle, migrations);
  const rfp = createRfpRecord({ title: "Upgrade test" }, handle);
  handle.sqlite.prepare(`INSERT INTO proposal_sections
    (id, rfp_id, kind, title, body_markdown, updated_at)
    VALUES ('legacy', ?, 'executive_summary', 'Introduction', 'Original text', 1)`).run(rfp.id);
  applyMigrations(handle);
  applyMigrations(handle);
  const result = await generateProposalDraft(rfp.id, { handle, tier: "small" });
  expect(result.sections[0]).toMatchObject({ id: "legacy", bodyMarkdown: "Original text" });
  expect(handle.sqlite.pragma("foreign_key_check")).toEqual([]);
});
