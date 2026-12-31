import { describe, expect, it, vi } from "vitest";
import type { LlmClient } from "@/lib/llm";
import {
  extractHeuristicMetadata,
  extractRfpDraftFromFetchedPage,
  inferMaxPages,
  inferRfpSize,
  normalizeIsoDate,
} from "./extract";
import type { FetchedPageResult } from "./url-fetcher";

const baseFetched: FetchedPageResult = {
  finalUrl: "https://example.org/rfp/2027",
  status: "ok",
  httpStatus: 200,
  contentType: "text/html",
  title: "Fallback Title",
  issuer: "Example",
  description: null,
  source: "page",
  doubtful: false,
  note: null,
  text: "Request for Proposal issued by Metro Water Authority for a unified customer portal supporting SAML SSO, WCAG 2.1 AA accessibility, and cloud hosting. Proposals are due by January 15, 2027 with written questions due January 4, 2027.",
};

describe("extractRfpDraftFromFetchedPage", () => {
  it("extracts due date, Q&A deadline, and wrapped PDF title without an LLM", () => {
    const pdfMeta = extractHeuristicMetadata(
      [
        "Page 1",
        "Request for Proposals (RFP)",
        "Title Design Finalization, Development and Implementation of the Kuyakhanya Digital",
        "Platform",
        "Open to",
        "Deadline for clarification questions December 16, 2026",
        "Issuance Date December 11, 2026 Submission Deadline January 11, 2027",
      ].join("\n"),
      "Request for Proposals (RFP)",
    );
    expect(pdfMeta.title).toBe(
      "Design Finalization, Development and Implementation of the Kuyakhanya Digital Platform",
    );
    expect(pdfMeta.dueDate).toBe("2027-01-11");
    expect(pdfMeta.qaDeadline).toBe("2026-12-16");

    const slashMeta = extractHeuristicMetadata(
      "Release Date: 12/21/2026\nDue Date: 01/13/2027\nQuestions Due: 1/4/2027",
      "Unified Data Dashboard",
    );
    expect(slashMeta.dueDate).toBe("2027-01-13");
    expect(slashMeta.qaDeadline).toBe("2027-01-04");

    const proseMeta = extractHeuristicMetadata(
      "Proposal Deadline: January 6, 2027, at 4:00 p.m. Mountain Time",
      "MECC RFP",
    );
    expect(proseMeta.dueDate).toBe("2027-01-06");
  });

  it("normalizes ISO dates and rejects yearless or invalid dates", () => {
    expect(normalizeIsoDate("2027-01-15")).toBe("2027-01-15");
    expect(normalizeIsoDate("January 15, 2027")).toBe("2027-01-15");
    expect(normalizeIsoDate("15 Oct")).toBeNull();
    expect(normalizeIsoDate("2027-02-30")).toBeNull();
    expect(normalizeIsoDate(null)).toBeNull();
  });

  it("retries once when a small model returns empty metadata", async () => {
    const generateJson = vi
      .fn()
      .mockResolvedValueOnce({
        title: null,
        issuer: null,
        dueDate: null,
        qaDeadline: null,
        requirements: [],
        isRfp: true,
      })
      .mockResolvedValueOnce({
        title: "Customer Portal RFP",
        issuer: "Metro Water Authority",
        dueDate: "2027-01-15",
        qaDeadline: "January 4, 2027",
        requirements: [{ refCode: "REQ-1", kind: "requirement", text: "SAML SSO", mandatory: true }],
        isRfp: true,
      });

    const client: LlmClient = {
      provider: "openai_compatible",
      model: "small-model",
      generateText: vi.fn(),
      generateJson,
    };

    const result = await extractRfpDraftFromFetchedPage(baseFetched, { client });
    expect(generateJson).toHaveBeenCalledTimes(2);
    expect(result.usedLlm).toBe(true);
    expect(result.isRfp).toBe(true);
    expect(result.draft.title).toBe("Customer Portal RFP");
    expect(result.draft.dueDate).toBe("2027-01-15");
    expect(result.draft.qaDeadline).toBe("2027-01-04");
    expect(result.draft.requirements).toHaveLength(1);
  });

  it("coerces plain-string requirements and numbers missing refCodes sequentially", async () => {
    const client: LlmClient = {
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      generateText: vi.fn(),
      generateJson: vi.fn().mockResolvedValue({
        title: "Digital App RFP",
        issuer: "IRD",
        dueDate: "2027-01-11",
        requirements: [
          "Offline-first Android app",
          { kind: "eligibility", text: "Registered software firm", mandatory: true },
          "Separate financial proposal PDF",
        ],
        isRfp: true,
      }),
    };

    const result = await extractRfpDraftFromFetchedPage(baseFetched, { client });
    expect(result.usedLlm).toBe(true);
    expect(result.draft.requirements.map((r) => r.refCode)).toEqual([
      "REQ-1",
      "ELIG-1",
      "REQ-2",
    ]);
  });

  it("deduplicates repeated explicit refCodes returned by fast models", async () => {
    const client: LlmClient = {
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      generateText: vi.fn(),
      generateJson: vi.fn().mockResolvedValue({
        title: "Curriculum RFP",
        requirements: [
          { refCode: "REQ-1", text: "Repository" },
          { refCode: "REQ-1", text: "Search and filter" },
          { refCode: "REQ-1", text: "SSO access" },
        ],
        isRfp: true,
      }),
    };

    const result = await extractRfpDraftFromFetchedPage(baseFetched, { client });
    expect(result.draft.requirements.map((r) => r.refCode)).toEqual([
      "REQ-1",
      "REQ-2",
      "REQ-3",
    ]);
  });

  it("includes expectedTitle in prompt so multi-tender directory pages can be rejected", async () => {
    const generateJson = vi.fn().mockResolvedValue({
      title: "Business Opportunities",
      requirements: [],
      isRfp: false,
    });
    const client: LlmClient = {
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      generateText: vi.fn(),
      generateJson,
    };

    const result = await extractRfpDraftFromFetchedPage(baseFetched, {
      client,
      expectedTitle: "Enterprise Correspondence Management System",
    });
    expect(result.isRfp).toBe(false);
    expect(generateJson.mock.calls[0]?.[0]?.messages[1]?.content).toContain(
      "Enterprise Correspondence Management System",
    );
  });

  it("truncates oversized titles and coerces alternate requirement field names", async () => {
    const client: LlmClient = {
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      generateText: vi.fn(),
      generateJson: vi.fn().mockImplementation((_req, schema) =>
        Promise.resolve(
          schema.parse({
            title: "A".repeat(260),
            requirements: [
              { description: "Provide software maintenance and support", kind: "other" },
              { requirement: "Submit security architecture summary" },
            ],
            isRfp: true,
          }),
        ),
      ),
    };

    const result = await extractRfpDraftFromFetchedPage(baseFetched, { client });
    expect(result.usedLlm).toBe(true);
    expect(result.draft.title?.length).toBe(200);
    expect(result.draft.requirements.map((r) => r.text)).toEqual([
      "Provide software maintenance and support",
      "Submit security architecture summary",
    ]);
  });

  it("aborts requirements extraction cleanly when isRfp is false", async () => {
    const client: LlmClient = {
      provider: "anthropic",
      model: "claude",
      generateText: vi.fn(),
      generateJson: vi.fn().mockResolvedValue({
        title: "Sign in",
        issuer: null,
        dueDate: null,
        requirements: [{ refCode: "REQ-1", kind: "requirement", text: "bad", mandatory: false }],
        isRfp: false,
      }),
    };

    const result = await extractRfpDraftFromFetchedPage(baseFetched, { client });
    expect(result.isRfp).toBe(false);
    expect(result.draft.requirements).toHaveLength(0);
    expect(result.warning).toContain("did not look like an RFP");
  });

  it("extracts explicit page limits and classifies RFP size tiers", () => {
    expect(inferMaxPages("Proposals not exceeding 36 single-sided pages.")).toBe(36);
    expect(inferMaxPages("Maximum length of 20 pages excluding resumes.")).toBe(20);
    expect(inferMaxPages("No page cap stated here.")).toBeNull();

    expect(inferRfpSize("Request for Information (RFI) for portal", 3, null)).toBe("small");
    expect(inferRfpSize("Section L and Section M compliance with subcontracting plan", 10, 80)).toBe("large");
    expect(inferRfpSize("Municipal software platform implementation and training", 7, 36)).toBe("medium");
  });
});

describe("complete solicitation intake", () => {
  it("reads requirements and dated updates beyond the first 28k characters", async () => {
    const generateJson = vi.fn().mockImplementation((prompt, schema) => {
      const source = prompt.messages[1].content;
      return schema.parse({
        title: "Agency portal",
        requirements: source.includes("OAuth 2.1") ? ["Support OAuth 2.1 sign in"] : [],
      });
    });
    const client: LlmClient = { provider: "gemini", model: "mock", generateText: vi.fn(), generateJson };
    const result = await extractRfpDraftFromFetchedPage({
      ...baseFetched,
      text: "Solicitation text. ".repeat(2400) + "\nSupport OAuth 2.1 sign in.\nProposals are due by January 15, 2027",
    }, { client });
    expect(result.draft.requirements.map(r => r.text)).toEqual(["Support OAuth 2.1 sign in"]);
    expect(result.draft.dueDate).toBe("2027-01-15");
  });

  it("flags an empty analysis even if metadata is present", async () => {
    const client: LlmClient = { provider: "gemini", model: "mock", generateText: vi.fn(),
      generateJson: vi.fn().mockResolvedValue({ title: "Agency portal", requirements: [], isRfp: true }) };
    const result = await extractRfpDraftFromFetchedPage(baseFetched, { client });
    expect(result.warning).toMatch(/no requirements/i);
    expect(result.draft.nextAction).not.toBe("Finish draft");
  });

  it("treats wrapped labels, response deadlines and a one-page cap as explicit", () => {
    expect(extractHeuristicMetadata("Question deadline:\nJanuary 6, 2027\nProposals must be received by February 1, 2027", "Portal"))
      .toMatchObject({ qaDeadline: "2027-01-06", dueDate: "2027-02-01" });
    expect(inferMaxPages("Response limited to 1 page.")).toBe(1);
  });
});

it("does not select a conflicting deadline from an earlier chunk or heuristic", async () => {
  const generateJson = vi.fn().mockImplementation((prompt, schema) => schema.parse({
    title: "Agency portal",
    dueDate: prompt.messages[1].content.includes("Extension notice") ? "2027-01-25" : "2027-01-15",
    requirements: ["Support district login"],
  }));
  const result = await extractRfpDraftFromFetchedPage({
    ...baseFetched,
    text: "Proposals are due by January 15, 2027. " + "Solicitation text. ".repeat(1600) + "Extension notice",
  }, {client: {provider:"gemini", model:"mock", generateText:vi.fn(), generateJson}});
  expect(result.warning).toContain("2027-01-25");
  expect(result.draft.dueDate).toBeNull();
});
