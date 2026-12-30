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
  const cleaned = markdown
    .split("\n")
    .filter((line) => !/^#{1,4}\s+/.test(line.trim()))
    .join("\n")
    .trim();
  const escaped = escapeHtml(cleaned);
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
  technical: {
    color: "#0f766e",
    font: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    headingFont: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  executive: {
    color: "#1e3a5f",
    font: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    headingFont: 'Georgia, "Times New Roman", serif',
  },
  classic: {
    color: "#1d1c1a",
    font: 'Georgia, "Times New Roman", serif',
    headingFont: 'Georgia, "Times New Roman", serif',
  },
};

export function buildPrintableProposalHtml(
  rfp: RfpDetail,
  sections: ProposalSectionRecord[],
  autoPrint = false,
  theme: ProposalTheme = "technical",
): string {
  const palette = THEME_ACCENT[theme] ?? THEME_ACCENT.technical;
  const readiness = getExportReadiness(sections);
  const sectionsHtml = sections
    .filter((section) => !section.excluded)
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
      <section class="proposal-section">
        <h2>Requirements Matrix</h2>
        <table>
          <thead><tr><th>Ref</th><th>Mandatory</th><th>Requirement</th><th>Status</th><th>Facts</th></tr></thead>
          <tbody>
            ${rfp.requirements
              .map(
                (req) => `<tr>
                  <td><code>${escapeHtml(req.refCode)}</code></td>
                  <td>${req.mandatory ? "Yes" : "No"}</td>
                  <td>${escapeHtml(req.text)}</td>
                  <td>${escapeHtml(req.matchStatus)}</td>
                  <td>${escapeHtml(req.matchedFactCodes.join(", "))}</td>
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
  <title>${escapeHtml(rfp.title)} — Proposal Draft</title>
  <style>
    @page { margin: 0.65in; }
    * { box-sizing: border-box; }
    body { font-family: ${palette.font}; color: #1d1c1a; background: #ffffff; line-height: 1.55; max-width: 780px; margin: 0 auto; padding: 28px 24px; font-size: 12.5px; }
    .doc-header { border-bottom: 1.5px solid #1d1c1a; padding-bottom: 14px; margin-bottom: 22px; }
    .eyebrow { font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: ${palette.color}; font-weight: 600; margin-bottom: 6px; }
    h1 { font-family: ${palette.headingFont}; font-size: 25px; margin: 0 0 6px; line-height: 1.2; font-weight: 700; }
    h2 { font-family: ${palette.headingFont}; font-size: 13.5px; font-weight: 700; color: ${palette.color}; margin: 22px 0 8px; border-bottom: 1px solid #1d1c1a; padding-bottom: 4px; page-break-after: avoid; }
    p { margin: 0 0 9px; }
    ul { margin: 5px 0 9px; padding-left: 18px; }
    li { margin-bottom: 4px; }
    .meta { font-size: 11.5px; color: #69655d; }
    .warning { font-size: 11.5px; background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; border-radius: 6px; padding: 8px 12px; margin-bottom: 18px; }
    .proposal-section { page-break-inside: avoid; }
    code.cite { font-family: ui-monospace, monospace; font-size: 0.8em; color: #64748b; background: #f1f5f9; padding: 1px 4px; border-radius: 3px; }
    span.gap { font-size: 0.85em; font-weight: 600; background: #fef2f2; color: #991b1b; padding: 1px 5px; border-radius: 3px; }
    .sources { font-size: 10px; color: #69655d; margin-top: 6px; }
    .sources code { font-family: ui-monospace, monospace; background: #f4f2ec; padding: 1px 4px; border-radius: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 8px; }
    th, td { border: 1px solid rgba(29,28,26,0.14); padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f4f2ec; font-weight: 600; }
    @media print { body { padding: 0; } .no-print { display: none; } }
    .no-print { margin-bottom: 18px; }
    .no-print button { background: #222; color: #fbfaf7; border: 0; padding: 7px 14px; border-radius: 6px; cursor: pointer; font-size: 12.5px; }
  </style>
</head>
<body>
  <div class="no-print"><button onclick="window.print()">Print / Save as PDF</button></div>
  <div class="doc-header">
    <div class="eyebrow">Tailored Proposal</div>
    <h1>${escapeHtml(rfp.title)}</h1>
    <div class="meta">
      ${escapeHtml(rfp.issuer ?? "Issuer TBD")} ·
      ${escapeHtml(rfp.region ?? "—")} ·
      Bid due ${escapeHtml(rfp.dueDate ?? "TBD")} ·
      Coverage ${rfp.requirementsCovered}/${rfp.requirementsTotal}
    </div>
  </div>
  ${
    !readiness.ready
      ? `<div class="warning"><strong>Pre-export review needed:</strong> ${readiness.totalGaps} unresolved [GAP] marker(s)${readiness.unknownCitations.length > 0 ? `, unknown citations: ${escapeHtml(readiness.unknownCitations.join(", "))}` : ""}.</div>`
      : ""
  }
  ${sectionsHtml || "<p><em>No drafted sections yet.</em></p>"}
  ${matrixHtml}
  ${autoPrint ? "<script>window.addEventListener('load', () => window.print());</script>" : ""}
</body>
</html>`;
}
