import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { RfpDetail } from "@/lib/rfps/types";
import {
  parseMarkdownBlocks,
  stripDuplicateLeadingHeading,
  tokenizeInlineMarkdown,
} from "./markdown";

export interface ExportReadiness {
  totalGaps: number;
  unknownCitations: string[];
  unverifiedCitations: string[];
  uncitedSentences: number;
  ready: boolean;
}

export function getExportReadiness(
  sections: ProposalSectionRecord[],
  rfp?: Pick<RfpDetail, "requirements">,
): ExportReadiness {
  const included = sections.filter((section) => !section.excluded);
  const reqRefCodes = new Set(
    (rfp?.requirements ?? []).map((r) => r.refCode.trim().toUpperCase()),
  );
  const unknown = new Set<string>();
  const unverified = new Set<string>();
  let totalGaps = 0;
  let uncitedSentences = 0;

  for (const section of included) {
    totalGaps += section.gapCount;
    uncitedSentences += section.uncitedSentences;
    for (const code of section.unknownCodes) {
      // Requirement reference codes (e.g., [EL-01], [TEC-05]) are valid cross-references.
      if (!reqRefCodes.has(code.trim().toUpperCase())) {
        unknown.add(code);
      }
    }
    for (const code of section.unverifiedCodes) unverified.add(code);
  }

  return {
    totalGaps,
    unknownCitations: Array.from(unknown).sort(),
    unverifiedCitations: Array.from(unverified).sort(),
    uncitedSentences,
    ready: totalGaps === 0 && unknown.size === 0 && included.length > 0,
  };
}

function escapeCsvCell(raw: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildRequirementsMatrixCsv(rfp: RfpDetail): string {
  const header = [
    "Ref",
    "Kind",
    "Mandatory",
    "Requirement",
    "Status",
    "Cited Facts",
    "Note",
  ].join(",");

  const rows = rfp.requirements.map((req) =>
    [
      req.refCode,
      req.kind,
      req.mandatory ? "Yes" : "No",
      req.text,
      req.matchStatus,
      req.matchedFactCodes.join(" "),
      req.matchNote ?? "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  return [header, ...rows].join("\n");
}

function escapeMdCell(raw: string): string {
  return raw.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

export function buildRequirementsMatrixMarkdown(rfp: RfpDetail): string {
  const lines = [
    `# Requirements Matrix — ${rfp.title}`,
    "",
    "| Ref | Kind | Mandatory | Requirement | Status | Cited Facts | Note |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const req of rfp.requirements) {
    lines.push(
      `| ${escapeMdCell(req.refCode)} | ${escapeMdCell(req.kind)} | ${req.mandatory ? "Yes" : "No"} | ${escapeMdCell(req.text)} | ${escapeMdCell(req.matchStatus)} | ${escapeMdCell(req.matchedFactCodes.join(", "))} | ${escapeMdCell(req.matchNote ?? "")} |`,
    );
  }

  return lines.join("\n");
}

function isAttachmentBSection(section: ProposalSectionRecord): boolean {
  return /^attachment\s+b\b/i.test(section.title.trim());
}

export function buildProposalMarkdown(
  rfp: RfpDetail,
  sections: ProposalSectionRecord[],
): string {
  const readiness = getExportReadiness(sections, rfp);
  const lines: string[] = [
    `# ${rfp.title}`,
    "",
    `- **Issuer:** ${rfp.issuer ?? "TBD"}`,
    `- **Region:** ${rfp.region ?? "—"}`,
    `- **Bid due:** ${rfp.dueDate ?? "TBD"}`,
    `- **Coverage:** ${rfp.requirementsCovered}/${rfp.requirementsTotal}`,
    ...(rfp.sourceUrl ? [`- **Source:** ${rfp.sourceUrl}`] : []),
    "",
  ];

  if (!readiness.ready) {
    lines.push(
      `> **Pre-export warning:** ${readiness.totalGaps} unresolved \`[GAP]\` marker(s)` +
        (readiness.unknownCitations.length > 0
          ? `, unknown citations: ${readiness.unknownCitations.join(", ")}`
          : "") +
        ". Review before external submission.",
      "",
    );
  }

  const included = sections.filter((s) => !s.excluded);
  const bodySections = included.filter((s) => !isAttachmentBSection(s));
  const trailingSections = included.filter(isAttachmentBSection);

  for (const section of bodySections) {
    lines.push(`## ${section.title}`, "", section.bodyMarkdown.trim(), "");
    if (section.citedFactCodes.length > 0) {
      lines.push(
        `*Sources cited: ${section.citedFactCodes.map((c) => `\`${c}\``).join(", ")}*`,
        "",
      );
    }
  }

  if (rfp.requirements.length > 0) {
    lines.push(
      "## Attachment A · Requirements Traceability Matrix",
      "",
      "| Ref | Mandatory | Requirement | Status | Cited Facts |",
      "| --- | --- | --- | --- | --- |",
      ...rfp.requirements.map(
        (req) =>
          `| ${escapeMdCell(req.refCode)} | ${req.mandatory ? "Yes" : "No"} | ${escapeMdCell(req.text)} | ${escapeMdCell(req.matchStatus)} | ${escapeMdCell(req.matchedFactCodes.join(", "))} |`,
      ),
      "",
    );
  }

  for (const section of trailingSections) {
    lines.push(`## ${section.title}`, "", section.bodyMarkdown.trim(), "");
    if (section.citedFactCodes.length > 0) {
      lines.push(
        `*Sources cited: ${section.citedFactCodes.map((c) => `\`${c}\``).join(", ")}*`,
        "",
      );
    }
  }

  return lines.join("\n").trim() + "\n";
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineToHtml(text: string): string {
  return tokenizeInlineMarkdown(text)
    .map((token) => {
      switch (token.type) {
        case "gap":
          return `<span class="gap">${escapeHtml(token.label)}</span>`;
        case "cite":
          return `<code class="cite">[${escapeHtml(token.codes)}]</code>`;
        case "bold":
          return `<strong>${renderInlineToHtml(token.value)}</strong>`;
        case "italic":
          return `<em>${renderInlineToHtml(token.value)}</em>`;
        case "code":
          return `<code class="inline">${escapeHtml(token.value)}</code>`;
        case "br":
          return `<br />`;
        default:
          return escapeHtml(token.value);
      }
    })
    .join("");
}

function renderMarkdownToHtml(markdown: string, sectionTitle?: string): string {
  const rawBlocks = parseMarkdownBlocks(markdown);
  const blocks = sectionTitle
    ? stripDuplicateLeadingHeading(rawBlocks, sectionTitle)
    : rawBlocks;

  return blocks
    .map((block) => {
      switch (block.type) {
        case "heading": {
          const tag = block.level <= 3 ? "h3" : block.level === 4 ? "h4" : "h5";
          return `<${tag}>${renderInlineToHtml(block.text)}</${tag}>`;
        }
        case "hr":
          return `<hr class="section-rule" />`;
        case "code":
          return `<pre class="diagram"><code>${escapeHtml(block.content)}</code></pre>`;
        case "blockquote":
          return `<blockquote>${block.lines.map((l) => renderInlineToHtml(l)).join("<br />")}</blockquote>`;
        case "table": {
          const keepClass = block.rows.length <= 7 ? ' class="keep-together"' : "";
          return `<table${keepClass}><thead><tr>${block.headers
            .map((h) => `<th>${renderInlineToHtml(h)}</th>`)
            .join("")}</tr></thead><tbody>${block.rows
            .map(
              (row) =>
                `<tr>${row.map((c) => `<td>${renderInlineToHtml(c)}</td>`).join("")}</tr>`,
            )
            .join("")}</tbody></table>`;
        }
        case "ul":
          return `<ul>${block.items.map((item) => `<li>${renderInlineToHtml(item)}</li>`).join("")}</ul>`;
        case "ol":
          return `<ol>${block.items.map((item) => `<li>${renderInlineToHtml(item)}</li>`).join("")}</ol>`;
        case "p":
          return `<p>${renderInlineToHtml(block.text)}</p>`;
      }
    })
    .join("\n");
}

function shortTocTitle(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length <= 86) return cleaned;
  const cut = cleaned.slice(0, 86);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 48 ? cut.slice(0, lastSpace) : cut).replace(/[,:;\-–]+$/, "")}…`;
}

export type ProposalTheme = "technical" | "executive" | "classic";

const THEME_ACCENT: Record<ProposalTheme, { color: string; font: string; headingFont: string }> = {
  executive: {
    color: "#1e3a5f",
    font: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    headingFont: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  classic: {
    color: "#1d1c1a",
    font: 'Georgia, "Times New Roman", serif',
    headingFont: 'Georgia, "Times New Roman", serif',
  },
  technical: {
    color: "#0f766e",
    font: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    headingFont: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
};

const COMPLIANCE_LABEL: Record<string, string> = {
  covered: "Meets",
  pass: "Pass",
  partial: "Partial",
  gap: "Gap",
  fail: "Non-compliant",
  unverified: "Verify",
  unreviewed: "Pending",
};

export interface PrintableProposalOptions {
  /** Hide internal draft review banner and gap counts for clean submission PDFs. */
  clean?: boolean;
}

export function buildPrintableProposalHtml(
  rfp: RfpDetail,
  sections: ProposalSectionRecord[],
  autoPrint = false,
  theme: ProposalTheme = "executive",
  options?: PrintableProposalOptions,
): string {
  const palette = THEME_ACCENT[theme] ?? THEME_ACCENT.executive;
  const clean = Boolean(options?.clean);
  const readiness = getExportReadiness(sections, rfp);
  const included = sections.filter((section) => !section.excluded);

  // Order Attachment A (RTM) ahead of Attachment B (Submission Readiness Checklist).
  const bodySections = included.filter((section) => !isAttachmentBSection(section));
  const trailingSections = included.filter(isAttachmentBSection);

  const tocEntries: Array<{ num: string; title: string; meta: string }> = [
    ...bodySections.map((s, idx) => ({
      num: String(idx + 1).padStart(2, "0"),
      title: shortTocTitle(s.title),
      meta: clean ? "Section" : s.gapCount > 0 ? `${s.gapCount} gap` : "Ready",
    })),
    ...(rfp.requirements.length > 0
      ? [
          {
            num: "A",
            title: "Requirements Traceability Matrix",
            meta: `${rfp.requirements.length} items`,
          },
        ]
      : []),
    ...trailingSections.map((s, idx) => ({
      num: idx === 0 ? "B" : `B${idx + 1}`,
      title: shortTocTitle(s.title),
      meta: clean ? "Attachment" : s.gapCount > 0 ? `${s.gapCount} gap` : "Ready",
    })),
  ];

  const compactToc = tocEntries.length > 26;
  const tocHtml =
    tocEntries.length > 0
      ? `
      <nav class="toc${compactToc ? " toc-compact" : ""}">
        <div class="toc-label">Table of Contents</div>
        <ol>
          ${tocEntries
            .map(
              (entry) =>
                `<li><span class="toc-num">${escapeHtml(entry.num)}</span><span class="toc-title">${escapeHtml(entry.title)}</span><span class="toc-dots"></span><span class="toc-meta">${escapeHtml(entry.meta)}</span></li>`,
            )
            .join("\n")}
        </ol>
      </nav>`
      : "";

  const renderSection = (section: ProposalSectionRecord) => `
      <section class="proposal-section">
        <h2>${escapeHtml(section.title)}</h2>
        ${renderMarkdownToHtml(section.bodyMarkdown, section.title)}
        ${
          section.citedFactCodes.length > 0
            ? `<p class="sources">Evidence cited: ${section.citedFactCodes
                .map((c) => `<code>${escapeHtml(c)}</code>`)
                .join(" ")}</p>`
            : ""
        }
      </section>`;

  const sectionsHtml = bodySections.map(renderSection).join("\n");
  const trailingHtml = trailingSections.map(renderSection).join("\n");

  const matrixHtml =
    rfp.requirements.length > 0
      ? `
      <section class="proposal-section matrix-section">
        <div class="eyebrow">Attachment A</div>
        <h2>Requirements Traceability Matrix</h2>
        <table class="rtm-table">
          <thead><tr><th>Ref</th><th>Req</th><th>Requirement &amp; Rationale</th><th>Compliance</th><th>Method</th><th>Facts</th></tr></thead>
          <tbody>
            ${rfp.requirements
              .map(
                (req) => `<tr>
                  <td class="nowrap"><code>${escapeHtml(req.refCode)}</code></td>
                  <td class="nowrap">${req.mandatory ? "Mandatory" : "Optional"}</td>
                  <td><strong>${escapeHtml(req.text)}</strong>${req.matchNote ? `<div class="note">${escapeHtml(req.matchNote)}</div>` : ""}</td>
                  <td class="nowrap"><span class="pill pill-${escapeHtml(req.matchStatus)}">${escapeHtml(COMPLIANCE_LABEL[req.matchStatus] ?? req.matchStatus)}</span></td>
                  <td class="nowrap">${req.matchStatus === "covered" || req.matchStatus === "pass" ? "Core" : req.matchStatus === "partial" ? "Custom" : req.matchStatus === "unverified" ? "Verify" : "TBD"}</td>
                  <td class="nowrap"><code>${escapeHtml(req.matchedFactCodes.join(", ") || "—")}</code></td>
                </tr>`,
              )
              .join("\n")}
          </tbody>
        </table>
      </section>`
      : "";

  const statusLine = readiness.ready
    ? "Ready for Submission"
    : `${readiness.totalGaps} open item(s) to confirm`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(rfp.title)} — Proposal Response</title>
  <style>
    @page {
      size: letter;
      margin: 0.68in 0.68in 0.7in;
      @top-left { content: "${escapeHtml(rfp.title).replace(/"/g, "'")}"; font-size: 8.5px; color: #64748b; }
      @top-right { content: "${escapeHtml(rfp.issuer ?? "RFP Response").replace(/"/g, "'")}"; font-size: 8.5px; color: #64748b; }
      @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 8.5px; color: #64748b; }
    }
    @page :first {
      @top-left { content: none; }
      @top-right { content: none; }
      @bottom-right { content: none; }
    }
    * { box-sizing: border-box; }
    body { font-family: ${palette.font}; color: #1d1c1a; background: #ffffff; line-height: 1.5; max-width: 780px; margin: 0 auto; padding: 20px 24px; font-size: 10.8px; }
    .cover { display: flex; flex-direction: column; justify-content: space-between; min-height: 9.2in; border-top: 6px solid ${palette.color}; padding-top: 64px; page-break-after: always; }
    .cover-main { max-width: 640px; }
    .eyebrow { font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; color: ${palette.color}; font-weight: 700; margin-bottom: 10px; }
    h1 { font-family: ${palette.headingFont}; font-size: 31px; margin: 0 0 12px; line-height: 1.18; font-weight: 700; color: #0f172a; }
    .subtitle { font-size: 14px; color: #475569; margin-bottom: 36px; }
    .cover-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 28px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 6px; padding: 20px 22px; }
    .cover-item dt { font-size: 8.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; margin: 0 0 3px; }
    .cover-item dd { font-size: 12px; font-weight: 600; color: #0f172a; margin: 0; }
    .cover-footer { border-top: 1px solid #cbd5e1; padding-top: 14px; display: flex; justify-content: space-between; align-items: baseline; font-size: 9.5px; color: #64748b; }
    .cover-footer strong { color: #0f172a; }
    .toc { margin: 4px 0 18px; page-break-after: always; }
    .toc-label { font-size: 9.5px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: ${palette.color}; margin-bottom: 12px; padding-bottom: 6px; border-bottom: 2px solid ${palette.color}; }
    .toc ol { list-style: none; padding: 0; margin: 0; }
    .toc li { display: flex; align-items: baseline; gap: 7px; margin-bottom: 5px; font-size: 10.2px; break-inside: avoid; }
    .toc-compact li { margin-bottom: 2.6px; font-size: 8.4px; line-height: 1.28; }
    .toc-num { width: 20px; flex-shrink: 0; font-family: ui-monospace, monospace; font-size: 0.9em; color: #64748b; font-weight: 600; }
    .toc-title { font-weight: 600; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 78%; }
    .toc-dots { flex: 1; min-width: 14px; border-bottom: 1px dotted #cbd5e1; transform: translateY(-2px); }
    .toc-meta { flex-shrink: 0; font-size: 0.9em; color: #64748b; }
    h2 { font-family: ${palette.headingFont}; font-size: 13.5px; font-weight: 700; color: ${palette.color}; margin: 20px 0 9px; border-bottom: 2px solid ${palette.color}; padding-bottom: 4px; break-after: avoid; page-break-after: avoid; }
    h3 { font-family: ${palette.headingFont}; font-size: 11.4px; font-weight: 700; color: #0f172a; margin: 13px 0 5px; break-after: avoid; page-break-after: avoid; }
    h4 { font-family: ${palette.headingFont}; font-size: 10.6px; font-weight: 700; color: #1e293b; margin: 10px 0 4px; break-after: avoid; page-break-after: avoid; }
    h5 { font-family: ${palette.headingFont}; font-size: 10px; font-weight: 700; color: #334155; margin: 8px 0 3px; text-transform: uppercase; letter-spacing: 0.04em; break-after: avoid; page-break-after: avoid; }
    p { margin: 0 0 7px; orphans: 2; widows: 2; }
    ul, ol { margin: 4px 0 8px; padding-left: 18px; }
    li { margin-bottom: 3.5px; break-inside: avoid; }
    hr.section-rule { border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0; }
    pre.diagram { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 8.6px; line-height: 1.35; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 10px 12px; margin: 8px 0 10px; white-space: pre; overflow: hidden; break-inside: avoid; page-break-inside: avoid; color: #1e293b; }
    blockquote { border-left: 3px solid ${palette.color}; background: #f8fafc; padding: 7px 11px; margin: 8px 0; color: #334155; font-size: 10.1px; break-inside: avoid; page-break-inside: avoid; border-radius: 0 4px 4px 0; }
    .warning { font-size: 9.2px; background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; border-radius: 5px; padding: 7px 10px; margin-bottom: 12px; break-inside: avoid; }
    .proposal-section { margin-bottom: 16px; }
    .matrix-section { page-break-before: always; break-before: page; }
    code.cite { font-family: ui-monospace, monospace; font-size: 0.78em; color: #475569; background: #f1f5f9; padding: 0.5px 3.5px; border-radius: 3px; white-space: nowrap; }
    code.inline { font-family: ui-monospace, monospace; font-size: 0.88em; color: #0f172a; background: #f1f5f9; padding: 0.5px 3.5px; border-radius: 3px; }
    span.gap { font-size: 0.86em; font-weight: 600; background: #fef2f2; color: #991b1b; padding: 0.5px 4px; border-radius: 3px; }
    .sources { font-size: 9px; color: #64748b; margin-top: 6px; }
    .sources code { font-family: ui-monospace, monospace; background: #f1f5f9; padding: 1px 4px; border-radius: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 9.4px; margin: 7px 0 10px; }
    table.keep-together { break-inside: avoid; page-break-inside: avoid; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; color: #334155; font-weight: 700; text-transform: uppercase; font-size: 8px; letter-spacing: 0.04em; }
    table.rtm-table { font-size: 8.6px; line-height: 1.32; }
    table.rtm-table th, table.rtm-table td { padding: 3.5px 5.5px; }
    td.nowrap { white-space: nowrap; }
    .note { margin-top: 1.5px; font-size: 8.1px; color: #475569; font-weight: 400; }
    .pill { display: inline-block; padding: 1px 5px; border-radius: 3px; font-size: 8.2px; font-weight: 700; }
    .pill-covered, .pill-pass { background: #ecfdf5; color: #065f46; }
    .pill-partial { background: #fffbeb; color: #92400e; }
    .pill-gap, .pill-fail { background: #fef2f2; color: #991b1b; }
    .pill-unverified, .pill-unreviewed { background: #f1f5f9; color: #334155; }
    @media print { body { padding: 0; } .no-print { display: none; } }
    .no-print { margin-bottom: 18px; }
    .no-print button { background: ${palette.color}; color: #ffffff; border: 0; padding: 7px 14px; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="no-print"><button onclick="window.print()">Print / Save as PDF</button></div>
  <div class="cover">
    <div class="cover-main">
      <div class="eyebrow">Request for Proposal Response</div>
      <h1>${escapeHtml(rfp.title)}</h1>
      <div class="subtitle">Prepared for <strong>${escapeHtml(rfp.issuer ?? "Issuing Agency")}</strong></div>
      <dl class="cover-grid">
        <div class="cover-item"><dt>Submission Due</dt><dd>${escapeHtml(rfp.dueDate ?? "TBD")}</dd></div>
        <div class="cover-item"><dt>Q&amp;A Deadline</dt><dd>${escapeHtml(rfp.qaDeadline ?? "—")}</dd></div>
        <div class="cover-item"><dt>Region</dt><dd>${escapeHtml(rfp.region ?? "—")}</dd></div>
        <div class="cover-item"><dt>Requirements Mapped</dt><dd>${rfp.requirementsTotal > 0 ? `${rfp.requirementsCovered}/${rfp.requirementsTotal} meets` : "—"}</dd></div>
        ${
          clean
            ? `<div class="cover-item"><dt>Document Volume</dt><dd>${tocEntries.length} sections &amp; attachments</dd></div>`
            : `<div class="cover-item"><dt>Draft Status</dt><dd>${escapeHtml(statusLine)}</dd></div>`
        }
        <div class="cover-item"><dt>Prepared Date</dt><dd>${new Date().toISOString().slice(0, 10)}</dd></div>
      </dl>
    </div>
    <div class="cover-footer">
      <span><strong>Solicitation:</strong> ${escapeHtml(rfp.title)}</span>
      <span>${clean ? "Formal Proposal Submission" : "Working Draft — Review Before Submission"}</span>
    </div>
  </div>
  ${
    !clean && !readiness.ready
      ? `<div class="warning"><strong>Draft review note:</strong> ${readiness.totalGaps} unresolved [GAP] marker(s)${readiness.unknownCitations.length > 0 ? `, unknown citations: ${escapeHtml(readiness.unknownCitations.join(", "))}` : ""}. Pass <code>?clean=1</code> to hide this note on final submission PDFs.</div>`
      : ""
  }
  ${tocHtml}
  ${sectionsHtml || "<p><em>No drafted sections yet.</em></p>"}
  ${matrixHtml}
  ${trailingHtml}
  ${autoPrint ? "<script>window.addEventListener('load', () => window.print());</script>" : ""}
</body>
</html>`;
}
