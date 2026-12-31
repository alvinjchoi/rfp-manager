import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import { RfpProposalWorkspace } from "@/components/rfps/rfp-proposal-workspace";
import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { RfpDetail } from "@/lib/rfps/types";
import {
  buildPrintableProposalHtml,
  buildProposalMarkdown,
  buildRequirementsMatrixCsv,
  buildRequirementsMatrixMarkdown,
  getExportReadiness,
} from "./proposal";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

const rfp: RfpDetail = {
  id: "rfp-1",
  title: "Metro Portal RFP",
  issuer: "Metro Water",
  region: "US · CA",
  stage: "drafting",
  decision: "pending",
  priority: "high",
  rfpSize: "medium",
  maxPages: null,
  dueDate: "2027-01-15",
  qaDeadline: null,
  sourceUrl: "https://example.org/rfp",
  supportingUrl: null,
  fetchStatus: "ok",
  fetchNote: null,
  docsReady: false,
  summary: "Unified portal.",
  nextAction: "Finish draft",
  rawText: null,
  createdAt: 1,
  updatedAt: 1,
  requirementsTotal: 1,
  requirementsCovered: 1,
  requirements: [
    {
      id: "req-1",
      rfpId: "rfp-1",
      refCode: "REQ-1",
      kind: "requirement",
      category: "security",
      text: "=SUM(A1) injection test <script>alert(1)</script>",
      mandatory: true,
      matchStatus: "covered",
      matchNote: "Matched",
      matchedFactCodes: ["SEC-001"],
      sortOrder: 0,
    },
  ],
};

const sections: ProposalSectionRecord[] = [
  {
    id: "sec-1",
    rfpId: "rfp-1",
    requirementId: null,
    kind: "executive_summary",
    title: "Executive Summary",
    bodyMarkdown: "We maintain SOC 2 Type II [SEC-001]. [GAP: Add pricing]",
    citedFactIds: ["fact-1"],
    citedFactCodes: ["SEC-001"],
    unknownCodes: [],
    unverifiedCodes: [],
    gapCount: 1,
    uncitedSentences: 0,
    excluded: false,
    sortOrder: 0,
    updatedAt: 1,
  },
];

describe("proposal exporters", () => {
  it("shows the same branded cover in the editor and the default PDF", () => {
    const brand = {
      companyName: "Metro & Co",
      contactName: "Jane Doe",
      contactEmail: "jane@example.org",
      address: "",
      logoDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    };
    const proposal = { ...rfp, title: 'Metro <img src=x> & Portal' };
    const editor = parse(renderToStaticMarkup(createElement(RfpProposalWorkspace, {
      initialRfp: proposal,
      initialSections: sections,
      initialSubmittedPdf: null,
      brand,
    })));
    const pdf = parse(buildPrintableProposalHtml(proposal, sections, false, "executive", { brand }));
    const cover = editor.querySelector(".cover");
    expect(cover).toBeTruthy();
    expect(cover?.outerHTML).toEqual(pdf.querySelector(".cover")?.outerHTML);
    expect(cover?.querySelector(".cover-logo")?.getAttribute("src")).toBe(brand.logoDataUrl);
    expect(cover?.querySelector(".cover-project")?.text).toBe(proposal.title);
    expect(cover?.querySelectorAll("img")).toHaveLength(1);
    expect(cover?.text).toContain("DRAFT FOR REVIEW");
    expect(editor.querySelector('nav[aria-label="Table of contents"]')?.text).not.toMatch(/gap|ready/i);
    expect(editor.text).not.toContain("[GAP:");
    expect(editor.text).toContain("Review issues");
    expect(editor.querySelector('nav[aria-label="Table of contents"]')).toBeTruthy();
    expect(editor.text).toContain("Edit details");
    expect(editor.text).not.toContain("Request for Proposal Response");
  });

  it("keeps review instructions out of the contents and requires real page targets", () => {
    const html = buildPrintableProposalHtml(rfp, sections, false, "executive", { pages: [3, 9] });
    const toc = parse(html).querySelector(".toc")!;
    expect(toc.querySelectorAll(".toc-meta").map(n => n.text)).toEqual(["3", "9"]);
    expect(toc.text).not.toMatch(/gap|ready|items/i);
    expect(toc.querySelectorAll("a").every(a => parse(html).querySelector(a.getAttribute("href")!))).toBe(true);
    expect(html).not.toContain("Add pricing");
    expect(html).not.toContain("?clean=1");
  });

  it("blocks unfinished submission HTML even with stale counts or hidden placeholders", () => {
    const resolved = { ...sections[0]!, bodyMarkdown: "Resolved.", gapCount: 0 };
    for (const change of [
      { bodyMarkdown: "[GAP: pending]" }, { bodyMarkdown: "Fee: TBD" },
      { bodyMarkdown: " " }, { excluded: true }, { unverifiedCodes: ["SEC-001"] },
      { unknownCodes: ["NOPE-01"] },
    ]) {
      const draft = [{ ...resolved, ...change }];
      expect(getExportReadiness(draft, rfp).ready).toBe(false);
      expect(() => buildPrintableProposalHtml(rfp, draft, false, "executive", { clean: true })).toThrow();
    }
    expect(getExportReadiness([resolved], {
      requirements: [{ ...rfp.requirements[0]!, matchStatus: "gap" }],
    }).ready).toBe(false);
  });

  it("reports readiness warnings when gaps remain and omits excluded sections", () => {
    const readiness = getExportReadiness(sections);
    expect(readiness.ready).toBe(false);
    expect(readiness.totalGaps).toBe(1);

    const withExcluded: ProposalSectionRecord[] = [
      { ...sections[0]!, excluded: true },
      {
        ...sections[0]!,
        id: "sec-2",
        title: "Clean Section",
        bodyMarkdown: "SOC 2 Type II certified [SEC-001].",
        gapCount: 0,
        excluded: false,
      },
    ];
    expect(getExportReadiness(withExcluded).ready).toBe(true);
    expect(buildProposalMarkdown(rfp, withExcluded)).not.toContain("Executive Summary");
    expect(buildPrintableProposalHtml(rfp, withExcluded)).not.toContain("Executive Summary");
  });

  it("neutralizes CSV formula injection and escapes HTML XSS", () => {
    const csv = buildRequirementsMatrixCsv(rfp);
    expect(csv).toContain(`"'=SUM(A1) injection test <script>alert(1)</script>"`);

    const md = buildProposalMarkdown(rfp, sections);
    expect(md).toContain("Pre-export warning");
    expect(md).toContain("`SEC-001`");

    const matrixMd = buildRequirementsMatrixMarkdown(rfp);
    expect(matrixMd).toContain("| REQ-1 |");

    const html = buildPrintableProposalHtml(rfp, sections);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("[GAP:");
    expect(html).toContain("Pending review");

    const withTable: ProposalSectionRecord[] = [
      {
        ...sections[0]!,
        bodyMarkdown: "| Module | Scope |\n| --- | --- |\n| A | Accounts |",
        gapCount: 0,
      },
    ];
    const tableHtml = buildPrintableProposalHtml(rfp, withTable);
    expect(tableHtml).toContain(
      '<table class="keep-together"><thead><tr><th>Module</th><th>Scope</th></tr></thead>',
    );
    expect(tableHtml).toContain("<td>A</td><td>Accounts</td>");
  });

  it("renders extended Markdown, strips duplicate headings, orders Attachment A before B, and ignores req codes as unknown citations", () => {
    const complex: ProposalSectionRecord[] = [
      {
        ...sections[0]!,
        title: "Executive Summary",
        unknownCodes: ["REQ-1", "FAKE-99"],
        bodyMarkdown: [
          "### Executive Summary & Transmittal Letter",
          "Compliant.** Referenced [REQ-1] .",
          "#### Key Drivers",
          "##### Sub Detail",
          "---",
          "* *Contact:* team lead",
          "1. First step",
          "2. Second step",
          "> Callout note with `inline_code`",
          "```",
          "+---+",
          "| A |",
          "+---+",
          "```",
          "Detailed Response\n### Verification & Acceptance Approach\nCheck [GAP: UAT]",
        ].join("\n"),
      },
      {
        ...sections[0]!,
        id: "sec-b",
        title: "Attachment B · Submission Readiness Checklist",
        bodyMarkdown: "Checklist body",
        sortOrder: 1,
        gapCount: 0,
      },
    ];

    const readiness = getExportReadiness(complex, rfp);
    expect(readiness.unknownCitations).toEqual(["FAKE-99"]);

    const html = buildPrintableProposalHtml(rfp, complex);
    expect(html).not.toContain("### Executive Summary &amp; Transmittal Letter");
    expect(html).not.toContain("Compliant.**");
    expect(html).toContain("Compliant.");
    expect(html).toContain("<h4>Key Drivers</h4>");
    expect(html).toContain("<h5>Sub Detail</h5>");
    expect(html).toContain('<hr class="section-rule" />');
    expect(html).toContain("<ul><li><em>Contact:</em> team lead</li></ul>");
    expect(html).toContain("<ol><li>First step</li><li>Second step</li></ol>");
    expect(html).toContain('<blockquote>Callout note with <code class="inline">inline_code</code></blockquote>');
    expect(html).toContain('<pre class="diagram"><code>+---+');
    expect(html).toContain("<h3>Verification &amp; Acceptance Approach</h3>");
    expect(html.indexOf("Requirements Traceability Matrix")).toBeLessThan(
      html.indexOf(">Attachment B · Submission Readiness Checklist</h2>"),
    );

    const resolved = [{ ...sections[0]!, gapCount: 0, bodyMarkdown: "Confirmed." }];
    const cleanHtml = buildPrintableProposalHtml(rfp, resolved, false, "executive", {
      clean: true,
      volumeTitle: "TECHNICAL PROPOSAL",
      brand: {
        companyName: "Northstar Civic",
        contactName: "Jane Doe",
        contactEmail: "hello@northstar.example",
        address: "100 Main St",
        logoDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
    });
    expect(cleanHtml).not.toContain("Draft review note:");
    expect(cleanHtml).not.toContain("open item(s)");
    expect(cleanHtml).toContain("TECHNICAL PROPOSAL");
    expect(cleanHtml).toContain("data:image/png;base64,iVBORw0KGgo=");
    expect(cleanHtml).toContain("Jane Doe");
    expect(cleanHtml).toContain("NORTHSTAR CIVIC  /  PROPOSAL");
    expect(cleanHtml).not.toContain("🇺🇸");
  });
});
