import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { extractText } from "unpdf";
import { getDatabase } from "@/db";
import { proposalSections } from "@/db/schema";

// The archived PDF remains authoritative. Never merge extracted text into an existing draft.
export async function importSubmittedCopy(rfpId: string, bytes: Buffer, handle = getDatabase()) {
  const hasDraft = () => handle.db.select({id: proposalSections.id}).from(proposalSections)
    .where(eq(proposalSections.rfpId, rfpId)).limit(1).get();
  if (hasDraft()) return false;
  const { text } = await extractText(new Uint8Array(bytes), {mergePages: false});
  if (!text.length || text.some(page => !page.trim() || page.length > 40000)) return false;
  return handle.sqlite.transaction(() => {
    if (hasDraft()) return false;
    const updatedAt = Date.now();
    for (const [sortOrder, page] of text.entries()) {
      handle.db.insert(proposalSections).values({
        id: `sec_${randomUUID()}`, rfpId, updatedAt, sortOrder, manualEdit: true,
        title: `Submitted document · Page ${sortOrder + 1}`, bodyMarkdown: page.trim(),
      }).run();
    }
    return true;
  }).immediate();
}
