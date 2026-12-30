import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { getDatabase, type DatabaseHandle } from "@/db";
import { getUploadDir } from "@/db/paths";
import {
  libraryAttachments,
  type AttachmentCategory,
} from "@/db/schema";

const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
const SAFE_ATT_ID_RE = /^att_[a-zA-Z0-9-]+$/;

export interface LibraryAttachmentRecord {
  id: string;
  title: string;
  category: AttachmentCategory;
  filename: string;
  sizeBytes: number;
  pageCount: number;
  verified: boolean;
  includeByDefault: boolean;
  createdAt: number;
}

function libraryDir(baseDir = getUploadDir()): string {
  return path.resolve(baseDir, "library");
}

function resolveAttachmentPath(id: string, baseDir = getUploadDir()): string {
  if (!SAFE_ATT_ID_RE.test(id)) {
    throw new Error("Invalid attachment id");
  }
  const dir = libraryDir(baseDir);
  const full = path.resolve(dir, `${id}.pdf`);
  if (!full.startsWith(`${dir}${path.sep}`)) {
    throw new Error("Invalid attachment path");
  }
  return full;
}

function sanitizeFilename(raw: string): string {
  const base = path.basename(raw || "attachment.pdf")
    .replace(/[\r\n"\\/:*?<>|]/g, "_")
    .trim();
  const cleaned = base.slice(0, 140) || "attachment.pdf";
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

function toRecord(row: typeof libraryAttachments.$inferSelect): LibraryAttachmentRecord {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    filename: row.filename,
    sizeBytes: row.sizeBytes,
    pageCount: row.pageCount,
    verified: Boolean(row.verified),
    includeByDefault: Boolean(row.includeByDefault),
    createdAt: row.createdAt,
  };
}

export function listLibraryAttachments(
  handle: DatabaseHandle = getDatabase(),
): LibraryAttachmentRecord[] {
  return handle.db
    .select()
    .from(libraryAttachments)
    .orderBy(desc(libraryAttachments.createdAt))
    .all()
    .map(toRecord);
}

export function getLibraryAttachmentById(
  id: string,
  handle: DatabaseHandle = getDatabase(),
): LibraryAttachmentRecord | null {
  const row = handle.db
    .select()
    .from(libraryAttachments)
    .where(eq(libraryAttachments.id, id))
    .get();
  return row ? toRecord(row) : null;
}

export function readLibraryAttachmentBytes(
  id: string,
  baseDir = getUploadDir(),
): Buffer | null {
  try {
    const filePath = resolveAttachmentPath(id, baseDir);
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

export async function saveLibraryAttachment(
  input: {
    title: string;
    category: AttachmentCategory;
    filename: string;
    bytes: Buffer;
    verified?: boolean;
    includeByDefault?: boolean;
  },
  options?: { handle?: DatabaseHandle; baseDir?: string },
): Promise<LibraryAttachmentRecord> {
  if (input.bytes.length === 0) throw new Error("Empty PDF file");
  if (input.bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new Error("PDF exceeds 50 MB limit");
  }
  if (input.bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Attachment must be a valid PDF file");
  }

  let pageCount = 0;
  try {
    const pdf = await PDFDocument.load(input.bytes, { ignoreEncryption: true });
    pageCount = pdf.getPageCount();
  } catch {
    pageCount = 0;
  }

  const id = `att_${crypto.randomUUID()}`;
  const dir = libraryDir(options?.baseDir);
  fs.mkdirSync(dir, { recursive: true });
  const target = resolveAttachmentPath(id, options?.baseDir);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, input.bytes);
  fs.renameSync(tmp, target);

  const handle = options?.handle ?? getDatabase();
  const filename = sanitizeFilename(input.filename);
  const createdAt = Date.now();
  handle.db
    .insert(libraryAttachments)
    .values({
      id,
      title: input.title.trim() || filename.replace(/\.pdf$/i, ""),
      category: input.category,
      filename,
      sizeBytes: input.bytes.length,
      pageCount,
      verified: input.verified ?? true,
      includeByDefault: input.includeByDefault ?? false,
      createdAt,
    })
    .run();

  return {
    id,
    title: input.title.trim() || filename.replace(/\.pdf$/i, ""),
    category: input.category,
    filename,
    sizeBytes: input.bytes.length,
    pageCount,
    verified: input.verified ?? true,
    includeByDefault: input.includeByDefault ?? false,
    createdAt,
  };
}

export function updateLibraryAttachment(
  id: string,
  patch: {
    title?: string;
    category?: AttachmentCategory;
    verified?: boolean;
    includeByDefault?: boolean;
  },
  handle: DatabaseHandle = getDatabase(),
): LibraryAttachmentRecord | null {
  const existing = handle.db
    .select()
    .from(libraryAttachments)
    .where(eq(libraryAttachments.id, id))
    .get();
  if (!existing) return null;

  handle.db
    .update(libraryAttachments)
    .set({
      title: patch.title ?? existing.title,
      category: patch.category ?? existing.category,
      verified: patch.verified ?? existing.verified,
      includeByDefault: patch.includeByDefault ?? existing.includeByDefault,
    })
    .where(eq(libraryAttachments.id, id))
    .run();

  const updated = handle.db
    .select()
    .from(libraryAttachments)
    .where(eq(libraryAttachments.id, id))
    .get();
  return updated ? toRecord(updated) : null;
}

export function deleteLibraryAttachment(
  id: string,
  options?: { handle?: DatabaseHandle; baseDir?: string },
): boolean {
  const handle = options?.handle ?? getDatabase();
  const result = handle.db
    .delete(libraryAttachments)
    .where(eq(libraryAttachments.id, id))
    .run();
  try {
    const filePath = resolveAttachmentPath(id, options?.baseDir);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore missing file cleanup error
  }
  return result.changes > 0;
}

/**
 * Appends selected (or default) library PDF attachments to a rendered proposal PDF.
 */
export async function mergeProposalPdfWithAttachments(
  basePdfBytes: Uint8Array,
  attachments: LibraryAttachmentRecord[],
  options?: { baseDir?: string },
): Promise<{ bytes: Uint8Array; mergedCount: number; totalPages: number }> {
  if (attachments.length === 0) {
    const doc = await PDFDocument.load(basePdfBytes);
    return { bytes: basePdfBytes, mergedCount: 0, totalPages: doc.getPageCount() };
  }

  const merged = await PDFDocument.load(basePdfBytes);
  let mergedCount = 0;

  for (const att of attachments) {
    const raw = readLibraryAttachmentBytes(att.id, options?.baseDir);
    if (!raw) continue;
    try {
      const donor = await PDFDocument.load(raw, { ignoreEncryption: true });
      const indices = donor.getPageIndices();
      const copied = await merged.copyPages(donor, indices);
      for (const page of copied) {
        merged.addPage(page);
      }
      mergedCount += 1;
    } catch {
      // Skip corrupted/encrypted PDFs cleanly
    }
  }

  const out = await merged.save();
  return { bytes: out, mergedCount, totalPages: merged.getPageCount() };
}
