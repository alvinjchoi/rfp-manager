import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { RfpDetail } from "@/lib/rfps/types";
import type { BrandConfig } from "./brand";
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

const THEME_ACCENT: Record<
  ProposalTheme,
  {
    color: string;
    coverBg: string;
    coverAccent: string;
    coverMuted: string;
    coverLine: string;
    font: string;
    headingFont: string;
  }
> = {
  executive: {
    color: "#1e3a5f",
    coverBg: "#0b243b",
    coverAccent: "#7dd3fc",
    coverMuted: "#b9cde0",
    coverLine: "rgba(125, 211, 252, 0.22)",
    font: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    headingFont: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  classic: {
    color: "#1d1c1a",
    coverBg: "#181715",
    coverAccent: "#d6cfc2",
    coverMuted: "#b5aea2",
    coverLine: "rgba(214, 207, 194, 0.22)",
    font: 'Georgia, "Times New Roman", serif',
    headingFont: 'Georgia, "Times New Roman", serif',
  },
  technical: {
    color: "#0f766e",
    coverBg: "#08282b",
    coverAccent: "#5eead4",
    coverMuted: "#b3d1cf",
    coverLine: "rgba(94, 234, 212, 0.22)",
    font: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    headingFont: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
};

const US_STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "District of Columbia",
};

function cleanCoverRegion(region: string | null | undefined): string {
  if (!region) return "";
  const noEmoji = region.replace(/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}]/gu, "").trim();
  const stateMatch = noEmoji.match(/\b([A-Z]{2})\b$/);
  if (noEmoji.toUpperCase().includes("US") && stateMatch && US_STATE_NAMES[stateMatch[1]!]) {
    return US_STATE_NAMES[stateMatch[1]!]!;
  }
  return noEmoji.replace(/\s*·\s*/g, " / ");
}

function extractSolicitationCode(rfp: RfpDetail): string {
  const haystack = `${rfp.title}\n${rfp.summary ?? ""}\n${(rfp.rawText ?? "").slice(0, 2500)}`;
  const explicit = haystack.match(
    /\b(?:RFP|RFQ|RFI|IFB|SSoM|LP)[-\s#]*([A-Z]{2,8}[-\s]\d{4}[-\s]\d{2,4}|\d{2,4}[-\s][A-Z0-9]{2,6})\b/i,
  );
  if (explicit) return explicit[0]!.replace(/^RFP\s*#?\s*/i, "").replace(/\s+/g, "-").trim();
  const code = haystack.match(/\b([A-Za-z]{2,6}-\d{4}-\d{2,4})\b/);
  return code?.[1] ?? "RFP RESPONSE";
}

function formatCoverDate(isoDate: string | null | undefined): string {
  const raw = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
    ? isoDate
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = raw.split("-").map(Number);
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${d} ${months[(m ?? 1) - 1] ?? "January"} ${y}`;
}

function buildCoverWavesSvg(
  coverBg: string,
  accentColor: string,
  lineColor: string,
): string {
  const paths: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const dy = i * 10;
    paths.push(
      `<path d="M -20 ${110 + dy} C 160 ${56 + dy}, 260 ${172 + dy}, 420 ${122 + dy} C 560 ${76 + dy}, 670 ${30 + dy}, 840 ${82 + dy}" fill="none" stroke="${lineColor}" stroke-width="1"/>`,
    );
  }
  const primary = `<path d="M -20 116 C 160 62, 260 178, 420 128 C 560 82, 670 36, 840 88" fill="none" stroke="${accentColor}" stroke-width="1.8" stroke-opacity="0.72"/>`;
  const dots = [
    [136, 108],
    [358, 144],
    [662, 64],
  ]
    .map(
      ([cx, cy]) =>
        `<circle cx="${cx}" cy="${cy}" r="7" fill="${coverBg}" stroke="${accentColor}" stroke-width="1.8"/>` +
        `<circle cx="${cx}" cy="${cy}" r="2.6" fill="${accentColor}"/>`,
    )
    .join("");
  return `<svg class="cover-waves" viewBox="0 0 816 240" preserveAspectRatio="none" aria-hidden="true">${paths.join("")}${primary}${dots}</svg>`;
}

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
  /** Optional vendor branding / logo loaded from Brand Settings (never hardcoded). */
  brand?: BrandConfig | null;
  /** Optional document volume heading shown on the cover (e.g. "TECHNICAL PROPOSAL"). */
  volumeTitle?: string;
}

// Both surfaces use the same escaped markup. Screen units scale from an 816px-wide Letter page.
export function buildProposalCover(
  rfp: RfpDetail,
  readiness: ExportReadiness,
  theme: ProposalTheme,
  options?: PrintableProposalOptions,
) {
  const palette = THEME_ACCENT[theme] ?? THEME_ACCENT.executive;
  const clean = Boolean(options?.clean);
  const brand = options?.brand;
  const volumeTitle = options?.volumeTitle ?? "PROPOSAL RESPONSE";
  const solicitationCode = extractSolicitationCode(rfp);
  const coverRegion = cleanCoverRegion(rfp.region);
  const coverMetaLeft = [solicitationCode, coverRegion]
    .filter(Boolean)
    .map((part) => part.toUpperCase())
    .join("  /  ");
  const coverContact = [brand?.contactName, brand?.contactEmail]
    .filter(Boolean)
    .join("  /  ");
  const coverBrandMark = brand?.logoDataUrl
    ? `<img class="cover-logo" src="${escapeHtml(brand.logoDataUrl)}" alt="${escapeHtml(brand.companyName || "Company logo")}" />`
    : brand?.companyName
      ? `<span class="cover-wordmark">${escapeHtml(brand.companyName)}</span>`
      : "";
  const coverFooterLeft = brand?.companyName
    ? `${brand.companyName.toUpperCase()}  /  PROPOSAL`
    : "PROPOSAL RESPONSE";
  const coverDate = formatCoverDate(rfp.dueDate);
  const statusLine = readiness.ready
    ? "Ready for Submission"
    : `${readiness.totalGaps} open item(s) to confirm`;

  const css = `
    .cover { font-family: ${palette.font}; line-height: 1.5; overflow-wrap: anywhere; position: relative; display: flex; flex-direction: column; justify-content: space-between; width: 8.5in; height: 11in; --u: 1px; margin: 0 auto; background: ${palette.coverBg}; color: #f8fafc; overflow: hidden; page-break-after: always; break-after: page; }
    @media screen {
      .cover { width: 100%; height: auto; aspect-ratio: 17 / 22; container-type: inline-size; }
      .cover > * { --u: calc(100cqw / 816); }
    }
    .cover-top { position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: calc(16 * var(--u)); padding: calc(69.12 * var(--u)) calc(74.88 * var(--u)) 0; }
    .cover-meta { font-size: calc(10.5 * var(--u)); font-weight: 700; letter-spacing: 0.14em; color: ${palette.coverAccent}; }
    .cover-logo { height: calc(28 * var(--u)); width: auto; max-width: calc(190 * var(--u)); object-fit: contain; display: block; }
    .cover-wordmark { font-size: calc(24 * var(--u)); font-weight: 800; letter-spacing: -0.04em; color: #ffffff; }
    .cover-center { position: relative; z-index: 2; text-align: center; padding: 0 calc(81.6 * var(--u)); margin-top: calc(-76.8 * var(--u)); }
    .cover-eyebrow { font-size: calc(10.5 * var(--u)); font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; color: ${palette.coverAccent}; margin-bottom: calc(18 * var(--u)); }
    .cover h1 { font-family: ${palette.headingFont}; font-size: calc(36 * var(--u)); font-weight: 500; letter-spacing: 0.04em; line-height: 1.16; margin: 0; color: #ffffff; }
    .cover-rule { width: calc(58 * var(--u)); height: calc(1.5 * var(--u)); background: ${palette.coverAccent}; margin: calc(26 * var(--u)) auto; }
    .cover-project { font-size: calc(23 * var(--u)); font-weight: 700; line-height: 1.28; color: #ffffff; max-width: calc(560 * var(--u)); margin: 0 auto calc(22 * var(--u)); }
    .cover-for { font-size: calc(14 * var(--u)); color: ${palette.coverMuted}; margin-bottom: calc(24 * var(--u)); }
    .cover-for strong { color: #f1f5f9; font-weight: 600; }
    .cover-eval-note { font-size: calc(10.5 * var(--u)); font-weight: 600; letter-spacing: 0.06em; color: ${palette.coverAccent}; margin-bottom: calc(8 * var(--u)); }
    .cover-contact { font-size: calc(13 * var(--u)); font-weight: 600; color: #ffffff; }
    .cover-bottom { position: relative; z-index: 2; padding: 0 calc(74.88 * var(--u)) calc(53.76 * var(--u)); }
    .cover-footer { display: flex; justify-content: space-between; align-items: baseline; border-top: 1px solid rgba(255,255,255,0.2); padding-top: calc(14 * var(--u)); font-size: calc(10.2 * var(--u)); color: ${palette.coverMuted}; }
    .cover-footer strong { letter-spacing: 0.08em; color: #f8fafc; font-weight: 700; }
    .cover-waves { position: absolute; left: 0; right: 0; bottom: calc(91.2 * var(--u)); width: 100%; height: calc(273.6 * var(--u)); z-index: 1; pointer-events: none; }`;
  const html = `<div class="cover">
    <div class="cover-top">
      <div class="cover-meta">${escapeHtml(coverMetaLeft)}</div>
      ${coverBrandMark}
    </div>
    <div class="cover-center">
      <div class="cover-eyebrow">${clean ? "FORMAL SUBMISSION  ·  VOLUME 01" : escapeHtml(statusLine.toUpperCase())}</div>
      <h1>${escapeHtml(volumeTitle)}</h1>
      <div class="cover-rule"></div>
      <div class="cover-project">${escapeHtml(rfp.title)}</div>
      <div class="cover-for">Prepared for <strong>${escapeHtml(rfp.issuer ?? "Issuing Agency")}</strong>${coverRegion ? ` &nbsp;/&nbsp; ${escapeHtml(coverRegion)}` : ""}</div>
      <div class="cover-eval-note">For proposal evaluation only</div>
      ${coverContact ? `<div class="cover-contact">${escapeHtml(coverContact)}</div>` : ""}
    </div>
    ${buildCoverWavesSvg(palette.coverBg, palette.coverAccent, palette.coverLine)}
    <div class="cover-bottom">
      <div class="cover-footer">
        <strong>${escapeHtml(coverFooterLeft)}</strong>
        <span>${escapeHtml(coverDate)}</span>
      </div>
    </div>
  </div>`;
  return { css, html };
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
  const cover = buildProposalCover(rfp, readiness, theme, options);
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
      size: letter;
      margin: 0;
      @top-left { content: none; }
      @top-right { content: none; }
      @bottom-right { content: none; }
    }
    * { box-sizing: border-box; }
    body { font-family: ${palette.font}; color: #1d1c1a; background: #ffffff; line-height: 1.5; max-width: 780px; margin: 0 auto; padding: 20px 24px; font-size: 10.8px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    ${cover.css}
    @media screen { .cover { border-radius: 6px; margin-bottom: 24px; } }
    .eyebrow { font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; color: ${palette.color}; font-weight: 700; margin-bottom: 10px; }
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
    @media print { body { max-width: none; padding: 0; margin: 0; } .no-print { display: none; } }
    .no-print { margin-bottom: 18px; }
    .no-print button { background: ${palette.color}; color: #ffffff; border: 0; padding: 7px 14px; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="no-print"><button onclick="window.print()">Print / Save as PDF</button></div>
  ${cover.html}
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
