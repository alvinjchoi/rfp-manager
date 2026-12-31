import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  merge: vi.fn(),
  maxPages: null as number | null,
  listProposalSections: vi.fn(),
  renderPdf: vi.fn(),
  readContentsPages: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({ requireApiAuth: () => null }));
vi.mock("@/lib/rfps/repository", () => ({
  getRfpById: () => ({ maxPages: mocks.maxPages, title: "Example", requirements: [], dueDate: "2027-01-15" }),
}));
vi.mock("@/lib/drafting/repository", () => ({ listProposalSections: mocks.listProposalSections }));
vi.mock("@/lib/export/brand", () => ({ loadBrandConfig: () => null }));
vi.mock("@/lib/export/paginate", () => mocks);

vi.mock("@/lib/attachments/repository", () => ({
  listLibraryAttachments: () => [{includeByDefault: true, verified:true}],
  mergeProposalPdfWithAttachments: mocks.merge,
}));

function request(query: string) {
  return GET(new NextRequest(`http://localhost/api/rfps/test/export?${query}`),
    { params: Promise.resolve({ id: "test" }) });
}

const complete = {
  id: "a", title: "Summary", bodyMarkdown: "Completed response.",
  gapCount: 0, unknownCodes: [], unverifiedCodes: [], citedFactCodes: [], uncitedSentences: 0,
};
const missing = { ...complete, id: "b", title: "Pricing", bodyMarkdown: "[GAP: Enter price]" };

afterEach(() => {
  mocks.maxPages = null;
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe("proposal export boundaries", () => {
  it.each(["pdf", "pdf&clean=1", "pdf-html&clean=1", "pdf&draft=1&clean=1",
    "pdf&volume=technical", "pdf&volume=cost", "pdf-html&print=1"])(
    "rejects incomplete submissions before rendering %s", async (format) => {
      mocks.listProposalSections.mockReturnValue([complete, missing]);
      const response = await request(`format=${format}`);
      expect(response.status).toBe(422);
      expect(mocks.renderPdf).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])("verifies pagination twice, draft=%s", async (draft) => {
    vi.stubEnv("BROWSER_FETCH_URL", "http://renderer");
    mocks.listProposalSections.mockReturnValue([draft ? missing : complete]);
    mocks.renderPdf.mockResolvedValue(new Uint8Array([1]));
    mocks.readContentsPages.mockResolvedValue([3]);
    const response = await request(`format=pdf&${draft ? "draft=1" : "clean=1"}`);
    expect(response.status).toBe(200);
    expect(mocks.readContentsPages).toHaveBeenCalledTimes(2);
    const html = mocks.renderPdf.mock.calls[1]![1];
    expect(html).toContain('class="toc-meta">3</span>');
    expect(html).not.toContain("Enter price");
    expect(html.includes("DRAFT FOR REVIEW")).toBe(draft);
    expect(response.headers.get("content-disposition")?.includes("-draft.pdf")).toBe(draft);
  });
});

it.each(["pdf", "pdf-html"])("checks the rendered limit before returning %s", async format => {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  mocks.maxPages = 1;
  vi.stubEnv("BROWSER_FETCH_URL", "http://renderer");
  mocks.listProposalSections.mockReturnValue([complete]);
  mocks.renderPdf.mockResolvedValue(await doc.save());
  mocks.readContentsPages.mockResolvedValue([1]);
  expect((await request("format=" + format)).status).toBe(422);
  expect((await request("format=" + format + "&draft=1")).status).toBe(200);
});

it("starts the attachment bundle without a blank page and rejects missing volumes", async () => {
  const {PDFDocument} = await import("pdf-lib");
  mocks.merge.mockResolvedValue({mergedCount:0,bytes:new Uint8Array()});
  const res = await request("format=pdf&volume=attachments");
  expect((await PDFDocument.load(mocks.merge.mock.calls[0]![0])).getPageCount()).toBe(0);
  expect(res.status).toBe(422);
});
