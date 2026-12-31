import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  score: vi.fn(),
  extract: vi.fn(),
  fetch: vi.fn(),
  create: vi.fn(row => ({ ...row, id: "test" })),
}));
vi.mock("@/lib/auth/server", () => ({ requireApiAuth: () => null }));
vi.mock("@/lib/scoring/match", () => ({ scoreRfpRequirements: mocks.score }));
vi.mock("@/lib/rfps/repository", () => ({
  createRfpRecord: mocks.create,
  getRfpById: vi.fn(),
  getRfpStageCounts: vi.fn(),
}));
vi.mock("@/lib/intake/url-fetcher", () => ({ fetchRfpUrl: mocks.fetch }));
vi.mock("@/lib/intake/extract", () => ({ extractRfpDraftFromFetchedPage: mocks.extract }));

it("tries a supporting document on first import, preserves the primary URL and scores the chosen bid", async () => {
  const url = "https://example.org/portal";
  const supportingUrl = "https://example.org/notice.pdf";
  mocks.fetch.mockResolvedValueOnce({ text: "", status: "failed", finalUrl: url })
    .mockResolvedValueOnce({ text: "Agency notice", status: "ok", finalUrl: supportingUrl });
  mocks.extract.mockResolvedValueOnce({ draft: { requirements: [], isRfp: false } })
    .mockResolvedValueOnce({ draft: { requirements: [{ text: "Build secure portal" }], isRfp: true, title: "Portal" } });
  const response = await POST(new NextRequest("http://localhost", {
    method: "POST",
    body: JSON.stringify({ url, supportingUrl }),
  }));
  expect(response.status).toBe(201);
  expect((await response.json()).rfp).toMatchObject({
    id: "test", title: "Portal", stage: "drafting", sourceUrl: url, supportingUrl,
    rawText: "Agency notice", fetchStatus: "ok", fetchNote: "Used supporting link.",
  });
  expect(mocks.score).toHaveBeenCalledWith("test");
});
