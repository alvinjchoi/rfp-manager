import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "@/db";
import {
  deleteLibraryAttachment,
  listLibraryAttachments,
  mergeProposalPdfWithAttachments,
  saveLibraryAttachment,
  updateLibraryAttachment,
} from "./repository";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-att-test-"));
  tempDirs.push(dir);
  const handle = openDatabase(path.join(dir, "test.db"));
  handles.push(handle);
  applyMigrations(handle);
  return { dir, handle };
}

async function makePdf(pageCount: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) doc.addPage();
  return Buffer.from(await doc.save());
}

afterEach(() => {
  while (handles.length > 0) handles.pop()?.sqlite.close();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("library attachments and PDF merge", () => {
  it("saves PDF, extracts page count, updates flags, merges, and deletes", async () => {
    const { dir, handle } = setup();
    const basePdf = await makePdf(2);
    const socPdf = await makePdf(3);

    const saved = await saveLibraryAttachment(
      {
        title: "SOC 2 Type II Report",
        category: "audit_report",
        filename: "soc2.pdf",
        bytes: socPdf,
        includeByDefault: false,
      },
      { handle, baseDir: dir },
    );

    expect(saved.pageCount).toBe(3);
    expect(listLibraryAttachments(handle)).toHaveLength(1);

    const updated = updateLibraryAttachment(
      saved.id,
      { includeByDefault: true },
      handle,
    );
    expect(updated?.includeByDefault).toBe(true);

    const merged = await mergeProposalPdfWithAttachments(basePdf, [updated!], {
      baseDir: dir,
    });
    expect(merged.mergedCount).toBe(1);
    expect(merged.totalPages).toBe(5);

    expect(deleteLibraryAttachment(saved.id, { handle, baseDir: dir })).toBe(true);
    expect(listLibraryAttachments(handle)).toHaveLength(0);
  });

  it("rejects non-PDF files", async () => {
    const { dir, handle } = setup();
    await expect(
      saveLibraryAttachment(
        {
          title: "Fake",
          category: "other",
          filename: "fake.pdf",
          bytes: Buffer.from("not a pdf"),
        },
        { handle, baseDir: dir },
      ),
    ).rejects.toThrow("valid PDF");
  });
});
