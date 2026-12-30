import { getDatabase, type DatabaseHandle } from "@/db";
import type { RfpSize } from "@/db/schema";
import { listFacts } from "@/lib/facts/repository";
import type { FactRecord } from "@/lib/facts/types";
import { createLlmClient, type LlmClient, type LlmConfig } from "@/lib/llm";
import { loadLlmSettingsRecord } from "@/lib/llm/settings";
import { getRfpById } from "@/lib/rfps/repository";
import type { RequirementRecord, RfpDetail } from "@/lib/rfps/types";
import {
  createOrReplaceSection,
  type ProposalSectionRecord,
} from "./repository";

function isLlmUsable(config: LlmConfig): boolean {
  if (!config.model.trim()) return false;
  if (
    (config.provider === "anthropic" || config.provider === "gemini") &&
    !config.apiKey?.trim()
  ) {
    return false;
  }
  return true;
}

function formatFactBlock(facts: FactRecord[]): string {
  return facts
    .map(
      (fact) =>
        `[${fact.code}] (${fact.category}${fact.verified ? ", verified" : ", UNVERIFIED"}) ${fact.title}\n${fact.content}`,
    )
    .join("\n\n");
}

function complianceLabel(status: RequirementRecord["matchStatus"]): string {
  switch (status) {
    case "covered":
    case "pass":
      return "Meets";
    case "partial":
      return "Partial (Configuration / Custom Integration Required)";
    case "unverified":
      return "Pending Verification";
    case "fail":
      return "Non-Compliant";
    default:
      return "Gap / Requires Exception or Partner";
  }
}

function inferDeliveryMethod(req: RequirementRecord): string {
  if (req.matchStatus === "covered" || req.matchStatus === "pass") return "Core / Proven";
  if (req.matchStatus === "partial") return "Custom / Integration";
  if (req.matchStatus === "unverified") return "Pending Verification";
  return "TBD / 3rd Party";
}

function truncateRequirementTitle(refCode: string, text: string, maxLen = 80): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return `${refCode}: ${clean}`;
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  const stem = (lastSpace > 36 ? cut.slice(0, lastSpace) : cut).replace(/[,:;\-–]+$/, "");
  return `${refCode}: ${stem}…`;
}

function buildFallbackExecSummary(
  rfp: RfpDetail,
  facts: FactRecord[],
): string {
  const overviewFacts = facts
    .filter(
      (f) =>
        f.verified &&
        (f.category === "company_overview" ||
          f.category === "capability" ||
          f.category === "certification" ||
          f.category === "security"),
    )
    .slice(0, 6);

  const coveredCount = rfp.requirements.filter(
    (r) => r.matchStatus === "covered" || r.matchStatus === "pass",
  ).length;
  const partialCount = rfp.requirements.filter(
    (r) => r.matchStatus === "partial",
  ).length;
  const gapCount = rfp.requirements.filter(
    (r) => r.matchStatus === "gap" || r.matchStatus === "fail",
  ).length;

  const lines: string[] = [
    `### Transmittal Statement`,
    "",
    `We are pleased to submit our formal proposal in response to **${rfp.title}**${rfp.issuer ? ` issued by **${rfp.issuer}**` : ""}. This response is organized into formal narrative volumes and a requirement-by-requirement Requirements Traceability Matrix (Attachment A) so evaluators can score each mandatory and optional criterion directly against verified evidence.`,
    "",
    `### Solution & Compliance Snapshot`,
    "",
    `| Metric | Value |`,
    `| --- | --- |`,
    `| Solicitation | ${rfp.title} |`,
    `| Issuing Agency | ${rfp.issuer ?? "TBD"} |`,
    `| Submission Deadline | ${rfp.dueDate ?? "TBD"} |`,
    `| Requirements Evaluated | ${rfp.requirements.length} (${coveredCount} Meets, ${partialCount} Partial, ${gapCount} Gap) |`,
  ];

  if (overviewFacts.length === 0) {
    lines.push(
      "",
      "[GAP: Add verified company overview, capability, and certification facts in Master Profile before finalizing this executive summary.]",
    );
  } else {
    lines.push("", "### Key Qualifications & Differentiators", "");
    for (const fact of overviewFacts) {
      const snippet = fact.content.replace(/\s+/g, " ").trim();
      lines.push(`- **${fact.title}:** ${snippet} [${fact.code}]`);
    }
  }

  if (gapCount > 0) {
    lines.push(
      "",
      "### Open Items Requiring Review Before Submission",
      "",
      `[GAP: ${gapCount} requirement(s) currently lack verified evidence and must be resolved via documented partner commitment, exception statement, or added proof before submission.]`,
    );
  }

  return lines.join("\n");
}

function buildFallbackRequirementAnswer(
  req: RequirementRecord,
  allFacts: FactRecord[],
): string {
  const factByCode = new Map(
    allFacts.map((fact) => [fact.code.toUpperCase(), fact]),
  );
  const linked = req.matchedFactCodes
    .map((code) => factByCode.get(code.toUpperCase()))
    .filter((fact): fact is FactRecord => Boolean(fact));

  const lines: string[] = [
    `**Requirement (${req.refCode}${req.mandatory ? ", Mandatory" : ", Optional"}):** ${req.text}`,
    "",
    `| Attribute | Assessment |`,
    `| --- | --- |`,
    `| Compliance Status | ${complianceLabel(req.matchStatus)} |`,
    `| Delivery Method | ${inferDeliveryMethod(req)} |`,
    `| Cited Evidence | ${req.matchedFactCodes.join(", ") || "None"} |`,
    "",
    `### Detailed Response`,
    "",
  ];

  if (linked.length === 0) {
    lines.push(
      `[GAP: No verified Master Profile fact is currently linked for "${req.text}". Provide a concrete technical approach, third-party product/partner plan, or formal exception before submission.]`,
    );
  } else {
    for (const fact of linked) {
      const tag = fact.verified
        ? `[${fact.code}]`
        : `[${fact.code}] [GAP: Verify unverified fact ${fact.code}]`;
      lines.push(
        `**${fact.title}:** ${fact.content.replace(/\s+/g, " ").trim()} ${tag}`,
      );
      lines.push("");
    }
    if (req.matchStatus === "partial") {
      lines.push(
        `[GAP: Confirm customization/integration effort, timeline, and acceptance test criteria for the uncovered portion of ${req.refCode}.]`,
      );
      lines.push("");
    }
  }

  lines.push(
    "",
    `### Verification & Acceptance Approach`,
    "",
    `[GAP: Define measurable demonstration or UAT test scenario proving ${req.refCode} compliance prior to go-live.]`,
  );

  return lines.join("\n");
}

async function generateWithLlm(
  client: LlmClient,
  instructions: string,
  userContent: string,
  maxTokens = 3200,
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await client.generateText({
        temperature: 0.2,
        maxTokens,
        messages: [
          {
            role: "system",
            content: `You are a senior government/enterprise RFP proposal writer producing evaluator-ready, full-length submission volumes (comparable to winning state/federal procurement proposals, NOT one-page summaries).
Rules:
- Write substantive, concrete, structured prose with Markdown ### / #### subsections and Markdown tables wherever they improve scannability and evaluator scoring.
- Cite the exact fact code in square brackets (e.g. [SEC-001]) on EVERY factual claim drawn from the Master Profile.
- NEVER invent certifications, audit reports, SLA numbers, insurance limits, client references, pricing rates, dates, or capabilities not present in the provided facts.
- Whenever a solicitation detail, artifact, metric, or capability lacks verified proof, insert an explicit [GAP: concise actionable item] marker so proposal leads can close it honestly before submission.
- Use formal, authoritative third-person/we proposal voice with zero meta-commentary or preamble.
${instructions}`,
          },
          { role: "user", content: userContent },
        ],
      });
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (attempt < 2 && /503|429|UNAVAILABLE|timeout|rate/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("LLM generation failed");
}

function buildAttachmentChecklistMarkdown(
  rfp: RfpDetail,
  facts: FactRecord[],
): string {
  const hasVerified = (cat: FactRecord["category"], kw?: RegExp) =>
    facts.some(
      (f) =>
        f.verified &&
        f.category === cat &&
        (!kw || kw.test(`${f.title} ${f.content} ${f.tags.join(" ")}`)),
    );

  const items: Array<[string, string, string]> = [
    [
      "Form A · Bidder Point of Contact",
      "[GAP: Confirm legal name, street address, authorized signatory, phone, and email]",
      "Required for responsiveness",
    ],
    [
      "Security Plan & Architecture Diagram",
      hasVerified("security")
        ? `Partial evidence in Master Profile (${facts.filter((f) => f.category === "security" && f.verified).map((f) => `[${f.code}]`).join(", ")}) — [GAP: Attach formal Security Plan PDF & diagram]`
        : "[GAP: Attach formal Security Plan PDF & architecture diagram]",
      "Usually mandatory for IT/cloud bids",
    ],
    [
      "SOC 2 / ISO 27001 / Compliance Reports",
      hasVerified("certification", /soc\s*2|iso\s*27001|hipaa|pci|fedramp/i)
        ? `Verified facts available (${facts.filter((f) => f.category === "certification" && f.verified).map((f) => `[${f.code}]`).join(", ")}) — attach current report PDF`
        : "[GAP: Attach current third-party audit report or written compliance exception]",
      "Evaluated in Vendor Risk Assessment",
    ],
    [
      "Accessibility Conformance Report (VPAT / WCAG)",
      hasVerified("certification", /wcag|vpat|508|accessib/i)
        ? "Verified accessibility fact present — attach latest VPAT"
        : "[GAP: Complete VPAT 2.x / WCAG 2.1 AA conformance report]",
      "Required for most US public-sector UIs",
    ],
    [
      "Backup, Disaster Recovery & BC Plan",
      "[GAP: Attach RTO/RPO targets, backup cadence, and annual DR test procedure]",
      "Standard government evaluation attachment",
    ],
    [
      "Client References & Past Performance",
      hasVerified("case_study")
        ? `${facts.filter((f) => f.category === "case_study" && f.verified).length} verified case study fact(s) — [GAP: Confirm contact names, phone numbers, and permission to cite]`
        : "[GAP: Provide minimum 3 comparable client references with contact details]",
      "Scored under Corporate Overview",
    ],
    [
      "Insurance Certificate (COI) & Bonding",
      "[GAP: Attach current COI confirming GL / Cyber / E&O limits required by solicitation]",
      "Mandatory prior to award",
    ],
    [
      "Separate Cost Proposal / Pricing Workbook",
      hasVerified("pricing")
        ? `Pricing baseline present (${facts.filter((f) => f.category === "pricing" && f.verified).map((f) => `[${f.code}]`).join(", ")}) — [GAP: Complete agency pricing template separately]`
        : "[GAP: Complete agency-provided pricing template in separate sealed file]",
      "Never mix prices into Technical Volume if RFP prohibits it",
    ],
  ];

  const mandatoryCount = rfp.requirements.filter((r) => r.mandatory).length;
  return [
    "Public-sector solicitations routinely disqualify submissions as **nonresponsive** for missing required forms or attachments. Use this checklist before packaging the final submission.",
    "",
    "| Required Artifact / Attachment | Status & Action Needed | Evaluation Note |",
    "| --- | --- | --- |",
    ...items.map(([doc, status, note]) => `| ${doc} | ${status} | ${note} |`),
    "",
    `### Solicitation Verification`,
    "",
    `- Mandatory / eligibility requirements flagged in RTM: **${mandatoryCount}** of **${rfp.requirements.length}**.`,
    `- Submission deadline: **${rfp.dueDate ?? "[GAP: Verify exact submission date, time, and timezone]"}**.`,
    `- Q&A deadline: **${rfp.qaDeadline ?? "[GAP: Confirm written question cutoff]"}**.`,
  ].join("\n");
}

export async function generateProposalDraft(
  rfpId: string,
  options?: {
    handle?: DatabaseHandle;
    client?: LlmClient;
    tier?: RfpSize;
    maxPages?: number | null;
    onProgress?: (completed: number, total: number, label: string) => void;
  },
): Promise<{ sections: ProposalSectionRecord[]; usedLlm: boolean; warning: string | null }> {
  const handle = options?.handle ?? getDatabase();
  const rfp = getRfpById(rfpId, handle);
  if (!rfp) throw new Error("RFP not found");

  const tier: RfpSize = options?.tier ?? rfp.rfpSize ?? "medium";
  const maxPages = options?.maxPages !== undefined ? options.maxPages : rfp.maxPages;
  const recommendedPages = tier === "small" ? 5 : tier === "large" ? 80 : 20;
  const budgetNote = maxPages
    ? `HARD PAGE LIMIT: the entire proposal MUST fit within ${maxPages} pages (~${maxPages * 360} words total across all sections). Stay strictly under this limit.`
    : `Recommended target length for this ${tier.toUpperCase()} RFP (no explicit page cap stated): ~${recommendedPages} pages total across sections, attachments, and RTM.`;

  const allFacts = listFacts({}, handle);
  let client: LlmClient | null = options?.client ?? null;
  if (!client) {
    try {
      const config = loadLlmSettingsRecord(handle).config;
      if (isLlmUsable(config)) client = createLlmClient(config);
    } catch {
      client = null;
    }
  }

  let usedLlm = false;
  let warning: string | null = null;
  const saved: ProposalSectionRecord[] = [];
  const reqSummaryList =
    rfp.requirements
      .map(
        (r) =>
          `- ${r.refCode} (${r.mandatory ? "Mandatory" : "Optional"}, ${r.matchStatus}): ${r.text}`,
      )
      .join("\n") || "(none extracted)";

  const coreSections: Array<{
    title: string;
    instruction: string;
    categories: FactRecord["category"][];
    fallback: string;
    maxTokens: number;
  }> =
    tier === "small"
      ? [
          {
            title: "Section 1 · Approach, Scope & Deliverables",
            instruction:
              "Small RFP / RFQ mode (concise, direct, 300-500 words). Cover how we meet the requested deliverables, timeline, and key strengths with no bureaucratic boilerplate. Cite [CODE] tags and mark missing proof with [GAP: ...].",
            categories: ["company_overview", "capability", "case_study", "security"],
            maxTokens: 1600,
            fallback: allFacts
              .filter((f) =>
                ["company_overview", "capability", "case_study"].includes(f.category),
              )
              .slice(0, 5)
              .map(
                (f) =>
                  `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]`,
              )
              .join("\n") || "[GAP: Document concise scope and deliverables approach.]",
          },
          {
            title: "Section 2 · Timeline, Pricing & Key Assumptions",
            instruction:
              "Small RFP / RFQ mode (200-350 words). Present straightforward delivery milestones, pricing basis from provided facts only (never invent rates — use [GAP: ...]), and submission assumptions.",
            categories: ["pricing", "boilerplate", "company_overview"],
            maxTokens: 1200,
            fallback:
              "[GAP: Add fixed-price or T&M quote, timeline weeks, and validity period.]",
          },
        ]
      : tier === "large"
        ? [
            {
              title: "Volume I · Corporate Overview, Past Performance & Subcontracting",
              instruction:
                "Large regulated/federal RFP mode (900-1,400 words). Include subsections: ### 1.1 Company Profile & Legal Standing, ### 1.2 Comparable Past Performance & Case Studies (Markdown table), ### 1.3 Key Personnel & Organizational Governance (roles table; [GAP] for unnamed staff), ### 1.4 Subcontracting & Small Business / Teaming Plan (flag requirements >$900K with [GAP] where unconfirmed), ### 1.5 References & Compliance Posture.",
              categories: ["company_overview", "case_study", "team_bio", "certification", "security"],
              maxTokens: 4096,
              fallback:
                allFacts
                  .filter((f) =>
                    ["company_overview", "case_study", "team_bio", "certification"].includes(
                      f.category,
                    ),
                  )
                  .slice(0, 8)
                  .map(
                    (f) =>
                      `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified fact]"}`,
                  )
                  .join("\n") || "[GAP: Add corporate overview, past performance, and subcontracting plan.]",
            },
            {
              title: "Volume II · Technical Approach & Solution Architecture",
              instruction:
                "Large regulated/federal RFP mode (1,200-1,800 words). Include subsections: ### 2.1 System Overview & Design Principles, ### 2.2 Application, Data & Cloud Architecture (component table), ### 2.3 Integrations, APIs & Data Migration/Conversion (error recovery & reconciliation), ### 2.4 Security, Privacy, Access Control & Audit Logging, ### 2.5 Reporting, Dashboards & Accessibility (WCAG/Section 508), ### 2.6 Hosting, Backup, Disaster Recovery & Business Continuity. Distinguish proven capabilities [CODE] from custom/planned work [GAP: ...].",
              categories: ["capability", "security", "boilerplate", "certification"],
              maxTokens: 4096,
              fallback:
                allFacts
                  .filter((f) =>
                    ["capability", "security", "boilerplate"].includes(f.category),
                  )
                  .slice(0, 8)
                  .map(
                    (f) =>
                      `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified fact]"}`,
                  )
                  .join("\n") || "[GAP: Document technical architecture, integrations, security, and DR/BC.]",
            },
            {
              title: "Volume II · Implementation, DDI Phases, Risk Register & O&M",
              instruction:
                "Large regulated/federal RFP mode (1,000-1,500 words). Structure across 4 gated phases: ### 3.1 Planning & Analysis, ### 3.2 Design, Development & Implementation (DDI), ### 3.3 Testing, UAT, Pilot & Training, ### 3.4 Post-Implementation Support & O&M. Include Deliverables & Milestones Table and Risk Register Table (Risk | Impact | Mitigation). Flag unconfirmed dates/SLAs with [GAP: ...].",
              categories: ["capability", "pricing", "boilerplate", "team_bio"],
              maxTokens: 4096,
              fallback:
                "### 3.1 Four-Phase DDI Methodology\n\nPlanning & Analysis → DDI → Testing/UAT/Training → Post-Implementation Support & O&M. [GAP: Confirm staffing, schedule, SLAs, and agency dependencies.]",
            },
            {
              title: "Volume III · Commercial / Cost Volume (Separate Pricing Basis)",
              instruction:
                "Separate Cost Volume (400-700 words) per Uniform Contract Format best practices. Focus strictly on pricing structure, labor categories, milestone/T&M model, one-time vs recurring costs, optional add-ons quoted separately, included vs excluded costs, and renewal-year escalation assumptions. Do NOT repeat Executive Summary, Corporate Overview, Technical Architecture, Implementation Schedule, or References. NEVER invent dollar rates or totals — insert [GAP: ...] wherever rates, hours, or agency templates must be entered.",
              categories: ["pricing", "company_overview", "boilerplate"],
              maxTokens: 2200,
              fallback:
                "[GAP: Complete separate sealed Cost Volume using agency pricing workbook.]",
            },
          ]
        : [
            {
              title: "Section 1 · Corporate Overview & Qualifications",
              instruction:
                "Medium RFP mode (650-1,000 words). Include ### 1.1 Company Profile & Qualifications, ### 1.2 Relevant Past Performance & Case Studies (comparison table), ### 1.3 Proposed Team & Key Personnel ([GAP] for unnamed staff), ### 1.4 Client References & Compliance Posture.",
              categories: ["company_overview", "case_study", "team_bio", "certification", "security"],
              maxTokens: 3200,
              fallback:
                allFacts
                  .filter((f) =>
                    ["company_overview", "case_study", "team_bio", "certification"].includes(
                      f.category,
                    ),
                  )
                  .slice(0, 8)
                  .map(
                    (f) =>
                      `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified fact]"}`,
                  )
                  .join("\n") || "[GAP: Add verified company overview, case studies, and key personnel facts.]",
            },
            {
              title: "Section 2 · Technical Approach & Solution Architecture",
              instruction:
                "Medium RFP mode (800-1,200 words). Include ### 2.1 System Overview, ### 2.2 Architecture & Integrations, ### 2.3 Security, Privacy & Access Control, ### 2.4 Reporting & Accessibility, ### 2.5 Backup & Support Readiness.",
              categories: ["capability", "security", "boilerplate", "certification"],
              maxTokens: 3600,
              fallback:
                allFacts
                  .filter((f) =>
                    ["capability", "security", "boilerplate"].includes(f.category),
                  )
                  .slice(0, 8)
                  .map(
                    (f) =>
                      `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified fact]"}`,
                  )
                  .join("\n") || "[GAP: Document technical architecture, integrations, and security posture.]",
            },
            {
              title: "Section 3 · Implementation Plan & Operations",
              instruction:
                "Medium RFP mode (650-1,000 words). Focus strictly on implementation delivery across Planning, Build/Integration, Testing/UAT/Training, and Support/O&M with a Milestones Table and Risk Register Table. Do NOT repeat Executive Summary, Corporate Overview, Technical Architecture, or Pricing/Cost tables (those belong in Sections 1, 2, and 4).",
              categories: ["capability", "pricing", "boilerplate", "team_bio"],
              maxTokens: 3600,
              fallback:
                "Delivery follows four phases: Planning, Build/Integration, Testing/UAT/Training, and Support/O&M. [GAP: Confirm sprint schedule, SLAs, and dependencies.]",
            },
            {
              title: "Section 4 · Commercial Approach & Pricing Assumptions",
              instruction:
                "Medium RFP mode (300-500 words). Focus strictly on pricing model, one-time vs recurring cost separation table, optional add-on line items, payment milestones, assumptions, and exclusions. Do NOT repeat Executive Summary, Corporate Overview, Technical Architecture, Implementation Schedule, References, or Submission Checklist (those belong in earlier sections). Never invent rates — insert [GAP: ...] wherever pricing numbers are missing.",
              categories: ["pricing", "company_overview", "boilerplate"],
              maxTokens: 1800,
              fallback:
                "[GAP: Insert approved labor rates, estimated hours, or fixed-fee milestone pricing.]",
            },
          ];

  const includeReqSections = tier !== "small";
  const includeChecklist = tier !== "small";
  const totalSteps =
    1 +
    coreSections.length +
    (includeReqSections ? rfp.requirements.length : 0) +
    (includeChecklist ? 1 : 0);
  let completedSteps = 0;
  const report = (label: string) => {
    options?.onProgress?.(completedSteps, totalSteps, label);
  };

  const rawText = rfp.rawText ?? "";
  const sourceExcerpt =
    rawText.length <= 24000
      ? rawText || "(none)"
      : `${rawText.slice(0, 14000)}\n\n[...middle omitted...]\n\n${rawText.slice(-10000)}`;

  // 1. Executive Summary
  const execTitle =
    tier === "large"
      ? "Volume I · Executive Summary & Transmittal Letter"
      : "Executive Summary";
  report(execTitle);
  let execBody = buildFallbackExecSummary(rfp, allFacts);
  if (client && allFacts.length > 0) {
    try {
      const execGuide =
        tier === "small"
          ? "Small RFP mode: write a crisp Executive Summary (200-350 words) with key fit highlights and a tiny compliance summary table."
          : "Write a full, evaluator-ready Executive Summary & Transmittal Letter (500-800 words) with ### Transmittal Letter, ### Understanding of Agency Needs, ### Proposed Solution & Key Value Drivers, ### Compliance & Risk Summary (include a Markdown summary table).";
      execBody = await generateWithLlm(
        client,
        [budgetNote, execGuide].filter(Boolean).join("\n"),
        `RFP: ${rfp.title}\nIssuer: ${rfp.issuer ?? "Unknown"}\nRegion: ${rfp.region ?? "Unknown"}\nDue date: ${rfp.dueDate ?? "Unknown"}\nQ&A deadline: ${rfp.qaDeadline ?? "Unknown"}\nSummary: ${rfp.summary ?? "None"}\nRequirements:\n${reqSummaryList}\n\nMaster Profile Facts:\n${formatFactBlock(allFacts.slice(0, 35))}`,
        tier === "small" ? 1400 : 2800,
      );
      usedLlm = true;
    } catch (error) {
      warning =
        error instanceof Error
          ? `Fell back to grounded template (${error.message})`
          : "Fell back to grounded template.";
    }
  }

  saved.push(
    createOrReplaceSection(
      {
        rfpId,
        requirementId: null,
        kind: "executive_summary",
        title: execTitle,
        bodyMarkdown: execBody.trim(),
        sortOrder: 0,
      },
      handle,
    ),
  );
  completedSteps += 1;
  report(execTitle);

  for (let sIdx = 0; sIdx < coreSections.length; sIdx += 1) {
    const spec = coreSections[sIdx]!;
    report(spec.title);
    const relevantFacts = allFacts.filter((f) => spec.categories.includes(f.category));
    let body = spec.fallback;
    if (client && relevantFacts.length > 0) {
      try {
        body = await generateWithLlm(
          client,
          [budgetNote, spec.instruction].filter(Boolean).join("\n"),
          `RFP: ${rfp.title}\nIssuer: ${rfp.issuer ?? "Unknown"}\nRegion: ${rfp.region ?? "Unknown"}\nDue date: ${rfp.dueDate ?? "Unknown"}\nSummary: ${rfp.summary ?? "None"}\nSource excerpt:\n${sourceExcerpt}\n\nRequirements:\n${reqSummaryList}\n\nFacts:\n${formatFactBlock(relevantFacts.slice(0, 30))}`,
          spec.maxTokens,
        );
        usedLlm = true;
      } catch (error) {
        if (!warning && error instanceof Error) {
          warning = `Some sections used grounded templates (${error.message})`;
        }
      }
    }

    saved.push(
      createOrReplaceSection(
        {
          rfpId,
          requirementId: null,
          kind: "section",
          title: spec.title,
          bodyMarkdown: body.trim(),
          sortOrder: sIdx + 1,
        },
        handle,
      ),
    );
    completedSteps += 1;
    report(spec.title);
  }

  // 3. Detailed per-requirement RTM responses in bounded parallel batches (Medium & Large)
  if (includeReqSections) {
    const factByCode = new Map(
      allFacts.map((fact) => [fact.code.toUpperCase(), fact]),
    );

    const reqResults = new Array<ProposalSectionRecord>(rfp.requirements.length);
    const BATCH_SIZE = 3;
    for (let start = 0; start < rfp.requirements.length; start += BATCH_SIZE) {
      const slice = rfp.requirements.slice(start, start + BATCH_SIZE);
      report(`Requirements ${start + 1}–${Math.min(start + BATCH_SIZE, rfp.requirements.length)} of ${rfp.requirements.length}`);
      await Promise.all(
        slice.map(async (req, offset) => {
          const i = start + offset;
          const relevantFacts = req.matchedFactCodes
            .map((code) => factByCode.get(code.toUpperCase()))
            .filter((fact): fact is FactRecord => Boolean(fact));

          let body = buildFallbackRequirementAnswer(req, allFacts);
          if (client && relevantFacts.length > 0) {
            try {
              const reqWords = tier === "large" ? "250-450 words" : "150-300 words";
              body = await generateWithLlm(
                client,
                [
                  budgetNote,
                  `Write a thorough, evaluator-ready response for this single RFP requirement (${reqWords}). Start with a short Markdown compliance table (Compliance Status: ${complianceLabel(req.matchStatus)} | Delivery Method: ${inferDeliveryMethod(req)} | Cited Evidence). Then add ### How We Meet This Requirement and ### Verification & Acceptance Test. Cite exact [CODE] tags and mark any missing proof with [GAP: ...].`,
                ]
                  .filter(Boolean)
                  .join("\n"),
                `RFP: ${rfp.title}\nRequirement ${req.refCode} (mandatory=${req.mandatory}, status=${req.matchStatus}): ${req.text}\nMatch rationale: ${req.matchNote ?? "None"}\n\nMatched facts:\n${formatFactBlock(relevantFacts)}`,
                tier === "large" ? 1800 : 1200,
              );
              usedLlm = true;
            } catch (error) {
              if (!warning && error instanceof Error) {
                warning = `Some sections used grounded templates (${error.message})`;
              }
            }
          }

          reqResults[i] = createOrReplaceSection(
            {
              rfpId,
              requirementId: req.id,
              kind: "requirement_answer",
              title: truncateRequirementTitle(req.refCode, req.text),
              bodyMarkdown: body.trim(),
              sortOrder: coreSections.length + 1 + i,
            },
            handle,
          );
          completedSteps += 1;
          report(`${req.refCode}`);
        }),
      );
    }
    saved.push(...reqResults);
  }

  // 4. Attachment B · Submission Readiness Checklist (Medium & Large)
  if (includeChecklist) {
    const checklistTitle =
      tier === "large"
        ? "Attachment B · Section L/M Compliance & Evidence Checklist"
        : "Attachment B · Submission Readiness & Attachments Checklist";
    saved.push(
      createOrReplaceSection(
        {
          rfpId,
          requirementId: null,
          kind: "section",
          title: checklistTitle,
          bodyMarkdown: buildAttachmentChecklistMarkdown(rfp, allFacts),
          sortOrder:
            coreSections.length + 1 + (includeReqSections ? rfp.requirements.length : 0),
        },
        handle,
      ),
    );
    completedSteps += 1;
    report(checklistTitle);
  }

  return { sections: saved, usedLlm, warning };
}
