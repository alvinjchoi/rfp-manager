import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  deleteSubmittedPdf,
  getSubmittedPdfBuffer,
  getSubmittedPdfMeta,
  saveSubmittedPdf,
} from "./submitted-pdf";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) {
    const d = dirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("submitted PDF storage", () => {
  it("saves, reads, and deletes a valid PDF safely", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-pdf-"));
    dirs.push(base);
    const id = "rfp_12345678-abcd";
    const bytes = Buffer.from("%PDF-1.4\nhello world\n%%EOF");

    const saved = saveSubmittedPdf(id, "Final Proposal", bytes, base);
    expect(saved.filename).toBe("Final Proposal.pdf");
    expect(saved.size).toBe(bytes.length);

    expect(getSubmittedPdfMeta(id, base)?.filename).toBe("Final Proposal.pdf");
    expect(getSubmittedPdfBuffer(id, base)?.bytes.equals(bytes)).toBe(true);
    expect(deleteSubmittedPdf(id, base)).toBe(true);
    expect(getSubmittedPdfMeta(id, base)).toBeNull();
  });

  it("rejects non-PDF files and traversal IDs", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-pdf-"));
    dirs.push(base);
    expect(() =>
      saveSubmittedPdf("rfp_valid-1", "fake.pdf", Buffer.from("not a pdf"), base),
    ).toThrow("valid PDF");
    expect(() =>
      saveSubmittedPdf("../escape", "a.pdf", Buffer.from("%PDF-1.4"), base),
    ).toThrow("Invalid RFP id");
  });
});
