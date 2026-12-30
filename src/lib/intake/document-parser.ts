import path from "node:path";
import JSZip from "jszip";
import { extractText } from "unpdf";

export const MAX_SOURCE_DOC_BYTES = 25 * 1024 * 1024;
export type SupportedDocKind = "pdf" | "docx" | "xlsx" | "text";

export interface ParsedSourceDocument {
  kind: SupportedDocKind;
  filename: string;
  text: string;
  pageCount: number | null;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) =>
      String.fromCharCode(parseInt(h, 16)),
    );
}

function sanitizeFilename(raw: string): string {
  return path.basename(raw || "source-document")
    .replace(/[\r\n"\\/:*?<>|]/g, "_")
    .trim()
    .slice(0, 140) || "source-document";
}

function detectKind(filename: string, contentType: string): SupportedDocKind | null {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".pdf" || contentType.includes("application/pdf")) return "pdf";
  if (
    ext === ".docx" ||
    contentType.includes(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
  ) {
    return "docx";
  }
  if (
    ext === ".xlsx" ||
    contentType.includes(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
  ) {
    return "xlsx";
  }
  if (
    [".txt", ".md", ".csv", ".tsv"].includes(ext) ||
    contentType.startsWith("text/")
  ) {
    return "text";
  }
  return null;
}

async function parseDocx(bytes: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new Error("DOCX archive is missing word/document.xml");
  }
  const xml = await docFile.async("string");
  const paragraphs = xml.split(/<\/w:p>/i);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const withBreaks = para.replace(/<w:tab\b[^>]*\/>/gi, "\t").replace(/<w:br\b[^>]*\/>/gi, "\n");
    const tokens: string[] = [];
    const textRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
    let match: RegExpExecArray | null;
    while ((match = textRegex.exec(withBreaks)) !== null) {
      tokens.push(decodeXmlEntities(match[1] ?? ""));
    }
    const line = tokens.join("").replace(/[ \t]+/g, " ").trim();
    if (line) lines.push(line);
  }
  return lines.join("\n");
}

function parseSharedStrings(xml: string): string[] {
  const values: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const body = siMatch[1] ?? "";
    const parts: string[] = [];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(body)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1] ?? ""));
    }
    values.push(parts.join("").trim());
  }
  return values;
}

async function parseXlsx(bytes: Buffer): Promise<{ text: string; sheetCount: number }> {
  const zip = await JSZip.loadAsync(bytes);
  const sharedFile = zip.file("xl/sharedStrings.xml");
  const sharedStrings = sharedFile
    ? parseSharedStrings(await sharedFile.async("string"))
    : [];

  const sheetFiles = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (sheetFiles.length === 0) {
    throw new Error("XLSX archive contains no worksheets");
  }

  const out: string[] = [];
  for (const sheetName of sheetFiles) {
    const xml = await zip.file(sheetName)!.async("string");
    out.push(`--- ${path.basename(sheetName, ".xml")} ---`);
    const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRegex.exec(xml)) !== null) {
      const cells: string[] = [];
      const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(rowMatch[1] ?? "")) !== null) {
        const attrs = cellMatch[1] ?? "";
        const inner = cellMatch[2] ?? "";
        const typeMatch = /\bt="([^"]+)"/.exec(attrs);
        const type = typeMatch?.[1] ?? "";

        if (type === "inlineStr") {
          const tMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(inner);
          cells.push(decodeXmlEntities(tMatch?.[1] ?? "").trim());
        } else {
          const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(inner);
          if (!vMatch?.[1]) continue;
          const rawVal = decodeXmlEntities(vMatch[1]);
          if (type === "s") {
            const idx = Number(rawVal);
            cells.push((sharedStrings[idx] ?? rawVal).replace(/\s+/g, " ").trim());
          } else {
            cells.push(rawVal.trim());
          }
        }
      }
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length > 0) {
        out.push(nonEmpty.join(" | "));
      }
    }
    out.push("");
  }

  return { text: out.join("\n").trim(), sheetCount: sheetFiles.length };
}

export async function parseSourceDocument(
  rawFilename: string,
  bytes: Buffer,
  contentType = "",
): Promise<ParsedSourceDocument> {
  if (bytes.length === 0) throw new Error("Uploaded file is empty");
  if (bytes.length > MAX_SOURCE_DOC_BYTES) {
    throw new Error("File exceeds 25 MB limit");
  }

  const filename = sanitizeFilename(rawFilename);
  const kind = detectKind(filename, contentType.toLowerCase());
  if (!kind) {
    throw new Error("Unsupported file format. Upload PDF, DOCX, XLSX, CSV, TXT, or MD.");
  }

  if (kind === "pdf") {
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new Error("File is not a valid PDF document");
    }
    const result = await extractText(new Uint8Array(bytes), { mergePages: true });
    const text = (Array.isArray(result.text) ? result.text.join("\n\n") : result.text)
      .replace(/\r\n?/g, "\n")
      .trim();
    return {
      kind,
      filename,
      text,
      pageCount: typeof result.totalPages === "number" ? result.totalPages : null,
    };
  }

  if (kind === "docx") {
    const text = await parseDocx(bytes);
    return { kind, filename, text, pageCount: null };
  }

  if (kind === "xlsx") {
    const { text, sheetCount } = await parseXlsx(bytes);
    return { kind, filename, text, pageCount: sheetCount };
  }

  return {
    kind: "text",
    filename,
    text: bytes.toString("utf8").replace(/\r\n?/g, "\n").trim(),
    pageCount: null,
  };
}
