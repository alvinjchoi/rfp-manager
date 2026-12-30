import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseSourceDocument } from "./document-parser";
import { splitDocumentIntoChunks } from "./chunked-extract";

describe("source document parser and chunking", () => {
  it("parses plain text and markdown uploads", async () => {
    const buf = Buffer.from("Line 1\r\nLine 2\nREQ-1: SOC 2 Type II required.");
    const parsed = await parseSourceDocument("rfp.txt", buf, "text/plain");
    expect(parsed.kind).toBe("text");
    expect(parsed.text).toContain("REQ-1: SOC 2 Type II required.");
  });

  it("parses DOCX paragraphs cleanly", async () => {
    const zip = new JSZip();
    zip.file(
      "word/document.xml",
      `<w:document><w:body>
        <w:p><w:r><w:t>REQ-101: Offline sync &amp; audit log</w:t></w:r></w:p>
        <w:p><w:r><w:t>REQ-102: Role-based access control</w:t></w:r></w:p>
      </w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: "nodebuffer" });
    const parsed = await parseSourceDocument("rfp.docx", bytes);
    expect(parsed.kind).toBe("docx");
    expect(parsed.text).toContain("REQ-101: Offline sync & audit log");
    expect(parsed.text).toContain("REQ-102: Role-based access control");
  });

  it("parses XLSX worksheets with shared strings", async () => {
    const zip = new JSZip();
    zip.file(
      "xl/sharedStrings.xml",
      `<sst><si><t>BUS-001</t></si><si><t>Support SSO via SAML 2.0</t></si></sst>`,
    );
    zip.file(
      "xl/worksheets/sheet1.xml",
      `<worksheet><sheetData><row r="1">
        <c r="A1" t="s"><v>0</v></c>
        <c r="B1" t="s"><v>1</v></c>
      </row></sheetData></worksheet>`,
    );
    const bytes = await zip.generateAsync({ type: "nodebuffer" });
    const parsed = await parseSourceDocument("rtm.xlsx", bytes);
    expect(parsed.kind).toBe("xlsx");
    expect(parsed.pageCount).toBe(1);
    expect(parsed.text).toContain("BUS-001 | Support SSO via SAML 2.0");
  });

  it("splits long text into overlapping chunks", () => {
    const text = "A".repeat(40_000);
    const chunks = splitDocumentIntoChunks(text, 18_000, 1_000, 10);
    expect(chunks.length).toBe(3);
    expect(chunks[0]!.length).toBe(18_000);
  });
});
