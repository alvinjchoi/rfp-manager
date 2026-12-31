import { describe, expect, it } from "vitest";
import {
  mergeReextractedRfpPatch,
  pickBetterExtraction,
  shouldTrySupportingUrl,
} from "./reextract";
import type { ExtractedRfpDraft } from "./extract";
import type { FetchedPageResult } from "./url-fetcher";

const baseFetched: FetchedPageResult = {
  finalUrl: "https://portal.example.gov/rfp/1",
  status: "partial",
  httpStatus: 200,
  contentType: "text/html",
  title: "Sign In",
  issuer: "",
  description: null,
  text: "Please sign in.",
  source: "page",
  doubtful: true,
  note: "Page had limited readable text.",
};

const emptyDraft: ExtractedRfpDraft = {
  title: "Sign In",
  issuer: null,
  region: null,
  dueDate: null,
  qaDeadline: null,
  summary: "Login page",
  nextAction: "Open source",
  requirements: [],
  isRfp: false,
};

describe("reextract helpers", () => {
  it("falls back to supportingUrl when primary is partial, empty, or not an RFP", () => {
    expect(
      shouldTrySupportingUrl(
        {
          sourceUrl: "https://portal.example.gov/rfp/1",
          supportingUrl: "https://docs.example.gov/rfp.pdf",
        },
        baseFetched,
        emptyDraft,
      ),
    ).toBe(true);

    expect(
      shouldTrySupportingUrl(
        {
          sourceUrl: "https://portal.example.gov/rfp/1",
          supportingUrl: "https://portal.example.gov/rfp/1",
        },
        baseFetched,
        emptyDraft,
      ),
    ).toBe(false);
  });

  it("picks supporting extraction when it finds more requirements", () => {
    const primary = {
      fetched: baseFetched,
      draft: emptyDraft,
      usedLlm: true,
      warning: null,
      label: "source" as const,
    };
    const fallback = {
      fetched: {
        ...baseFetched,
        finalUrl: "https://docs.example.gov/rfp.pdf",
        status: "ok" as const,
        doubtful: false,
        text: "Full RFP text ".repeat(50),
        note: null,
      },
      draft: {
        ...emptyDraft,
        isRfp: true,
        title: "Real RFP Title",
        dueDate: "2027-02-01",
        requirements: [
          {
            refCode: "REQ-1",
            kind: "requirement" as const,
            category: null,
            text: "Build accessible web portal",
            mandatory: true,
          },
        ],
      },
      usedLlm: true,
      warning: null,
      label: "supporting" as const,
    };

    expect(pickBetterExtraction(primary, fallback)).toBe(fallback);
  });

  it("preserves existing title, issuer, region, dueDate, and Sheet summary metadata", () => {
    const patch = mergeReextractedRfpPatch(
      {
        title: "National Observatory for Labor Portal",
        issuer: "HRDF",
        region: "Saudi Arabia",
        dueDate: "2027-01-03",
        qaDeadline: null,
        summary: "Short note.\n\nSheet stage: Qualify",
        sourceUrl: "https://portal.example.gov/rfp/1",
        rawText: null,
      },
      {
        fetched: {
          ...baseFetched,
          status: "ok",
          doubtful: false,
          text: "Detailed requirements ".repeat(40),
          note: null,
        },
        draft: {
          ...emptyDraft,
          isRfp: true,
          title: "Completely Different Scraped Title",
          issuer: "Wrong Issuer",
          region: "Wrong Region",
          dueDate: "2027-09-09",
          qaDeadline: "2026-12-28",
          summary: "Overwritten summary",
          requirements: [
            {
              refCode: "REQ-1",
              kind: "requirement",
              category: null,
              text: "Deliver portal",
              mandatory: false,
            },
          ],
        },
        warning: null,
        label: "supporting",
      },
    );

    expect(patch.title).toBe("National Observatory for Labor Portal");
    expect(patch.issuer).toBe("HRDF");
    expect(patch.region).toBe("Saudi Arabia");
    expect(patch.dueDate).toBe("2027-01-03");
    expect(patch.qaDeadline).toBe("2026-12-28");
    expect(patch.summary).toBe("Short note.\n\nSheet stage: Qualify");
    expect(patch.fetchNote).toContain("Saved 2027-01-03, source says 2027-09-09");
    expect(patch.fetchNote).toContain("Used supporting link.");
    expect(patch.rawText).toContain("Detailed requirements");
  });

  it("does not overwrite existing metadata when fetch fails or returns login page", () => {
    const patch = mergeReextractedRfpPatch(
      {
        title: "Existing Clean Title",
        issuer: "Agency",
        region: "US",
        dueDate: "2027-01-12",
        qaDeadline: null,
        summary: "Notes",
        sourceUrl: "https://portal.example.gov/rfp/1",
        rawText: null,
      },
      {
        fetched: baseFetched,
        draft: emptyDraft,
        warning: null,
        label: "source",
      },
    );

    expect(patch.title).toBeUndefined();
    expect(patch.issuer).toBeUndefined();
    expect(patch.summary).toBeUndefined();
    expect(patch.fetchStatus).toBe("partial");
  });
});
