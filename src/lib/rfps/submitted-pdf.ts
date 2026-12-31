import fs from "node:fs";
import path from "node:path";
import { getUploadDir } from "@/db/paths";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const SAFE_ID_REGEX = /^rfp_[a-zA-Z0-9-]+$/;

export interface SubmittedPdfMeta {
  filename: string;
  size: number;
  uploadedAt: number;
  volumes?: string[];
}

function resolveRfpUploadDir(rfpId: string, baseDir = getUploadDir()): string {
  if (!SAFE_ID_REGEX.test(rfpId)) {
    throw new Error("Invalid RFP id");
  }
  const dir = path.resolve(baseDir, rfpId);
  const resolvedBase = path.resolve(baseDir);
  if (!dir.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error("Invalid upload path");
  }
  return dir;
}

export function sanitizePdfFilename(raw: string): string {
  const base = path.basename(raw || "proposal.pdf")
    .replace(/[\r\n"\\/:*?<>|]/g, "_")
    .trim();
  const cleaned = base.slice(0, 120) || "proposal.pdf";
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

export function getSubmittedPdfMeta(
  rfpId: string,
  baseDir = getUploadDir(),
): SubmittedPdfMeta | null {
  try {
    const dir = resolveRfpUploadDir(rfpId, baseDir);
    const pdfPath = path.join(dir, "submitted.pdf");
    const metaPath = path.join(dir, "submitted.meta.json");
    if (!fs.existsSync(pdfPath)) return null;
    if (fs.existsSync(metaPath)) {
      return JSON.parse(fs.readFileSync(metaPath, "utf8")) as SubmittedPdfMeta;
    }
    const stat = fs.statSync(pdfPath);
    return {
      filename: "submitted.pdf",
      size: stat.size,
      uploadedAt: stat.mtimeMs,
    };
  } catch {
    return null;
  }
}

export function getSubmittedPdfBuffer(
  rfpId: string,
  baseDir = getUploadDir(),
): { bytes: Buffer; meta: SubmittedPdfMeta } | null {
  const meta = getSubmittedPdfMeta(rfpId, baseDir);
  if (!meta) return null;
  const dir = resolveRfpUploadDir(rfpId, baseDir);
  const bytes = fs.readFileSync(path.join(dir, "submitted.pdf"));
  return { bytes, meta };
}

export function saveSubmittedPdf(
  rfpId: string,
  rawFilename: string,
  bytes: Buffer,
  baseDir = getUploadDir(),
): SubmittedPdfMeta {
  if (bytes.length === 0) throw new Error("Empty PDF file");
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error("PDF exceeds 25 MB limit");
  }
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("File must be a valid PDF");
  }

  const dir = resolveRfpUploadDir(rfpId, baseDir);
  fs.mkdirSync(dir, { recursive: true });
  const meta: SubmittedPdfMeta = {
    filename: sanitizePdfFilename(rawFilename),
    size: bytes.length,
    uploadedAt: Date.now(),
  };

  const tmpPdf = path.join(dir, "submitted.pdf.tmp");
  const tmpMeta = path.join(dir, "submitted.meta.json.tmp");
  fs.writeFileSync(tmpPdf, bytes);
  fs.renameSync(tmpPdf, path.join(dir, "submitted.pdf"));
  fs.writeFileSync(tmpMeta, JSON.stringify(meta));
  fs.renameSync(tmpMeta, path.join(dir, "submitted.meta.json"));
  return meta;
}

export function deleteSubmittedPdf(
  rfpId: string,
  baseDir = getUploadDir(),
): boolean {
  const dir = resolveRfpUploadDir(rfpId, baseDir);
  const pdfPath = path.join(dir, "submitted.pdf");
  const metaPath = path.join(dir, "submitted.meta.json");
  let removed = false;
  if (fs.existsSync(pdfPath)) {
    fs.unlinkSync(pdfPath);
    removed = true;
  }
  if (fs.existsSync(metaPath)) {
    fs.unlinkSync(metaPath);
  }
  return removed;
}

// Companion volumes are keyed by the upload revision, so replacing the main
// document cannot silently attach files from the previous submission.
export function readSubmittedVolume(rfpId: string, filename: string, baseDir = getUploadDir()) {
  const meta = getSubmittedPdfMeta(rfpId, baseDir);
  if (!meta?.volumes?.includes(filename) || !/^[a-zA-Z0-9 _.-]+\.pdf$/i.test(filename)) return null;
  const file = path.join(resolveRfpUploadDir(rfpId, baseDir), String(meta.uploadedAt), filename);
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) return null;
  return fs.readFileSync(file);
}
