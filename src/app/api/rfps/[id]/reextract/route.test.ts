import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  add: vi.fn(),
  db: vi.fn(),
  score: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({ requireApiAuth: () => null }));
vi.mock("@/db", () => ({ getDatabase: mocks.db }));
vi.mock("@/lib/scoring/match", () => ({ scoreRfpRequirements: mocks.score }));
vi.mock("@/lib/rfps/repository", () => ({
  getRfpById: () => ({
    id: "test", title: "Portal", rawText: "Original", requirements: [{ text: "Existing" }],
    fetchStatus: "ok", sourceUrl: null,
  }),
  updateRfp: mocks.update,
  addRequirement: mocks.add,
}));
vi.mock("@/lib/intake/extract", () => ({
  extractRfpDraftFromFetchedPage: () => ({
    draft: { isRfp: true, requirements: [{ text: "Partial result" }] },
    warning: "Chunk 2 could not be analyzed.",
    usedLlm: true,
  }),
}));

it("keeps earlier criteria and source when only part of a replacement was analyzed", async () => {
  const res = await POST(new NextRequest("http://localhost/?replace=1"), {
    params: Promise.resolve({ id: "test" }),
  });
  expect((await res.json()).warning).toContain("Previous requirements were kept");
  expect(mocks.update).toHaveBeenCalledWith("test", {
    fetchStatus: "partial",
    fetchNote: "Chunk 2 could not be analyzed.",
  });
  expect(mocks.db).not.toHaveBeenCalled();
  expect(mocks.add).not.toHaveBeenCalled();
  expect(mocks.score).not.toHaveBeenCalled();
});
