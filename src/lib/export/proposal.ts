import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { RfpDetail } from "@/lib/rfps/types";

export interface ExportReadiness {
  totalGaps: number;
  unknownCitations: string[];
  unverifiedCitations: string[];
  uncitedSentences: number;
  ready: boolean;
}

export function getExportReadiness(
  sections: ProposalSectionRecord[],
): ExportReadiness {
  const included = sections.filter((section) => !section.excluded);
  const unknown = new Set<string>();
  const unverified = new Set<string>();
  let totalGaps = 0;
  let uncitedSentences = 0;

  for (const section of included) {
    totalGaps += section.gapCount;
    uncitedSentences += section.uncitedSentences;
    for (const code of section.unknownCodes) unknown.add(code);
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

export function buildProposalMarkdown(
  rfp: RfpDetail,
  sections: ProposalSectionRecord[],
): string {
  const readiness = getExportReadiness(sections);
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

  for (const section of sections.filter((s) => !s.excluded)) {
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
      "## Requirements Matrix",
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

function renderSimpleMarkdownToHtml(markdown: string): string {
  const escaped = escapeHtml(markdown.trim());
  const withHighlights = escaped
    .replace(
      /\[GAP(?::\s*([^\]]*))?\]/gi,
      (_m, note) =>
        `<span class="gap">[GAP${note ? `: ${note}` : ""}]</span>`,
    )
    .replace(
      /\[([A-Z][A-Z0-9_-]{1,31}(?:\s*,\s*[A-Z][A-Z0-9_-]{1,31})*)\]/g,
      (_m, codes) => `<code class="cite">[${codes}]</code>`,
    )
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  const blocks = withHighlights.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) return "";
      if (lines.length === 1 && /^#{2,4}\s+/.test(lines[0]!)) {
        const text = lines[0]!.replace(/^#{2,4}\s+/, "");
        return `<h3>${text}</h3>`;
      }
      if (
        lines.length >= 2 &&
        lines.every((l) => l.startsWith("|") && l.endsWith("|")) &&
        /^\|[\s:|-]+\|$/.test(lines[1]!)
      ) {
        const parseCells = (row: string) =>
          row
            .slice(1, -1)
            .split("|")
            .map((cell) => cell.trim());
        const headers = parseCells(lines[0]!);
        const bodyRows = lines.slice(2).map(parseCells);
        return `<table><thead><tr>${headers
          .map((h) => `<th>${h}</th>`)
          .join("")}</tr></thead><tbody>${bodyRows
          .map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`;
      }
      if (lines.every((l) => /^[-*]\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${l.slice(2)}</li>`).join("")}</ul>`;
      }
      return `<p>${lines.join("<br />")}</p>`;
    })
    .join("\n");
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

export function buildPrintableProposalHtml(
  rfp: RfpDetail,
  sections: ProposalSectionRecord[],
  autoPrint = false,
  theme: ProposalTheme = "executive",
): string {
  const palette = THEME_ACCENT[theme] ?? THEME_ACCENT.executive;
  const readiness = getExportReadiness(sections);
  const included = sections.filter((section) => !section.excluded);

  const tocHtml =
    included.length > 0 || rfp.requirements.length > 0
      ? `
      <nav class="toc">
        <div class="toc-label">Table of Contents</div>
        <ol>
          ${included
            .map(
              (s, idx) =>
                `<li><span class="toc-num">${String(idx + 1).padStart(2, "0")}</span><span class="toc-title">${escapeHtml(s.title)}</span><span class="toc-dots"></span><span class="toc-meta">${s.gapCount > 0 ? `${s.gapCount} gap` : "Ready"}</span></li>`,
            )
            .join("\n")}
          ${
            rfp.requirements.length > 0
              ? `<li><span class="toc-num">A</span><span class="toc-title">Requirements Traceability Matrix</span><span class="toc-dots"></span><span class="toc-meta">${rfp.requirements.length} items</span></li>`
              : ""
          }
        </ol>
      </nav>`
      : "";

  const sectionsHtml = included
    .map(
      (section) => `
      <section class="proposal-section">
        <h2>${escapeHtml(section.title)}</h2>
        ${renderSimpleMarkdownToHtml(section.bodyMarkdown)}
        ${
          section.citedFactCodes.length > 0
            ? `<p class="sources">Evidence cited: ${section.citedFactCodes
                .map((c) => `<code>${escapeHtml(c)}</code>`)
                .join(" ")}</p>`
            : ""
        }
      </section>`,
    )
    .join("\n");

  const matrixHtml =
    rfp.requirements.length > 0
      ? `
      <section class="proposal-section matrix-section">
        <div class="eyebrow">Attachment A</div>
        <h2>Requirements Traceability Matrix</h2>
        <table>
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

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(rfp.title)} — Proposal Response</title>
  <style>
    @page {
      size: letter;
      margin: 0.72in 0.7in 0.75in;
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
    body { font-family: ${palette.font}; color: #1d1c1a; background: #ffffff; line-height: 1.55; max-width: 780px; margin: 0 auto; padding: 20px 24px; font-size: 11.5px; }
    .cover { border-top: 6px solid ${palette.color}; padding-top: 48px; margin-bottom: 24px; page-break-after: always; }
    .eyebrow { font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; color: ${palette.color}; font-weight: 700; margin-bottom: 8px; }
    h1 { font-family: ${palette.headingFont}; font-size: 30px; margin: 0 0 10px; line-height: 1.18; font-weight: 700; color: #0f172a; }
    .subtitle { font-size: 14px; color: #475569; margin-bottom: 32px; }
    .cover-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 24px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 6px; padding: 18px 20px; }
    .cover-item dt { font-size: 9px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; margin: 0 0 3px; }
    .cover-item dd { font-size: 12px; font-weight: 600; color: #0f172a; margin: 0; }
    .toc { margin: 8px 0 26px; padding-bottom: 18px; border-bottom: 1px solid #e2e8f0; }
    .toc-label { font-size: 9.5px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: ${palette.color}; margin-bottom: 10px; }
    .toc ol { list-style: none; padding: 0; margin: 0; }
    .toc li { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; font-size: 11px; }
    .toc-num { width: 22px; font-family: ui-monospace, monospace; font-size: 10px; color: #64748b; font-weight: 600; }
    .toc-title { font-weight: 600; color: #0f172a; }
    .toc-dots { flex: 1; border-bottom: 1px dotted #cbd5e1; }
    .toc-meta { font-size: 10px; color: #64748b; }
    h2 { font-family: ${palette.headingFont}; font-size: 14px; font-weight: 700; color: ${palette.color}; margin: 22px 0 10px; border-bottom: 2px solid ${palette.color}; padding-bottom: 4px; page-break-after: avoid; }
    h3 { font-family: ${palette.headingFont}; font-size: 11.8px; font-weight: 700; color: #0f172a; margin: 14px 0 5px; page-break-after: avoid; }
    p { margin: 0 0 8px; }
    ul { margin: 5px 0 9px; padding-left: 18px; }
    li { margin-bottom: 4px; }
    .warning { font-size: 10.5px; background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; border-radius: 6px; padding: 8px 12px; margin-bottom: 16px; }
    .proposal-section { margin-bottom: 18px; }
    .matrix-section { page-break-before: always; }
    code.cite { font-family: ui-monospace, monospace; font-size: 0.8em; color: #64748b; background: #f1f5f9; padding: 1px 4px; border-radius: 3px; }
    span.gap { font-size: 0.85em; font-weight: 600; background: #fef2f2; color: #991b1b; padding: 1px 5px; border-radius: 3px; }
    .sources { font-size: 9.5px; color: #64748b; margin-top: 6px; }
    .sources code { font-family: ui-monospace, monospace; background: #f1f5f9; padding: 1px 4px; border-radius: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; color: #334155; font-weight: 700; text-transform: uppercase; font-size: 8.5px; letter-spacing: 0.04em; }
    td.nowrap { white-space: nowrap; }
    .note { margin-top: 2px; font-size: 9.2px; color: #475569; font-weight: 400; }
    .pill { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 9px; font-weight: 700; }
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
    <div class="eyebrow">Request for Proposal Response</div>
    <h1>${escapeHtml(rfp.title)}</h1>
    <div class="subtitle">Prepared for <strong>${escapeHtml(rfp.issuer ?? "Issuing Agency")}</strong></div>
    <dl class="cover-grid">
      <div class="cover-item"><dt>Submission Due</dt><dd>${escapeHtml(rfp.dueDate ?? "TBD")}</dd></div>
      <div class="cover-item"><dt>Q&amp;A Deadline</dt><dd>${escapeHtml(rfp.qaDeadline ?? "—")}</dd></div>
      <div class="cover-item"><dt>Region</dt><dd>${escapeHtml(rfp.region ?? "—")}</dd></div>
      <div class="cover-item"><dt>Compliance Coverage</dt><dd>${rfp.requirementsCovered}/${rfp.requirementsTotal} meets</dd></div>
      <div class="cover-item"><dt>Open Gaps</dt><dd>${readiness.totalGaps}</dd></div>
      <div class="cover-item"><dt>Prepared Date</dt><dd>${new Date().toISOString().slice(0, 10)}</dd></div>
    </dl>
  </div>
  ${
    !readiness.ready
      ? `<div class="warning"><strong>Pre-export review needed:</strong> ${readiness.totalGaps} unresolved [GAP] marker(s)${readiness.unknownCitations.length > 0 ? `, unknown citations: ${escapeHtml(readiness.unknownCitations.join(", "))}` : ""}.</div>`
      : ""
  }
  ${tocHtml}
  ${sectionsHtml || "<p><em>No drafted sections yet.</em></p>"}
  ${matrixHtml}
  ${autoPrint ? "<script>window.addEventListener('load', () => window.print());</script>" : ""}
</body>
</html>`;
}
