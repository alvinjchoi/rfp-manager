import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { applyMigrations, openDatabase } from "@/db";
import { listProposalSections } from "@/lib/drafting/repository";
import { createRfpRecord } from "./repository";
import { importSubmittedCopy } from "./submitted-copy";

it("creates a copy for every text page and leaves existing drafts alone", async () => {
  const handle = openDatabase(":memory:");
  try {
    applyMigrations(handle);
    const {id} = createRfpRecord({title:"Sample"}, handle);
    const pdf = await PDFDocument.create();
    for (const text of ["Terms", "Written agreement required"]) pdf.addPage().drawText(text);
    const bytes = Buffer.from(await pdf.save());
    expect(await importSubmittedCopy(id, bytes, handle)).toBe(true);
    expect(await importSubmittedCopy(id, bytes, handle)).toBe(false);
    expect(listProposalSections(id, handle).map(s => s.bodyMarkdown)).toEqual(["Terms","Written agreement required"]);
  } finally {
    handle.sqlite.close();
  }
});
