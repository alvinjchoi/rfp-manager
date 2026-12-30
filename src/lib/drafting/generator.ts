import { getDatabase, type DatabaseHandle } from "@/db";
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
  options?: { handle?: DatabaseHandle; client?: LlmClient },
): Promise<{ sections: ProposalSectionRecord[]; usedLlm: boolean; warning: string | null }> {
  const handle = options?.handle ?? getDatabase();
  const rfp = getRfpById(rfpId, handle);
  if (!rfp) throw new Error("RFP not found");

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

  // 1. Executive Summary & Transmittal Letter
  let execBody = buildFallbackExecSummary(rfp, allFacts);
  if (client && allFacts.length > 0) {
    try {
      execBody = await generateWithLlm(
        client,
        "Write a full, evaluator-ready Executive Summary & Transmittal Letter (500-800 words) with subsections: ### Transmittal Letter, ### Understanding of Agency Needs, ### Proposed Solution & Key Value Drivers, ### Compliance & Risk Summary (include a concise Markdown summary table).",
        `RFP: ${rfp.title}\nIssuer: ${rfp.issuer ?? "Unknown"}\nRegion: ${rfp.region ?? "Unknown"}\nDue date: ${rfp.dueDate ?? "Unknown"}\nQ&A deadline: ${rfp.qaDeadline ?? "Unknown"}\nSummary: ${rfp.summary ?? "None"}\nRequirements:\n${reqSummaryList}\n\nMaster Profile Facts:\n${formatFactBlock(allFacts.slice(0, 35))}`,
        2800,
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
        title: "Executive Summary",
        bodyMarkdown: execBody.trim(),
        sortOrder: 0,
      },
      handle,
    ),
  );

  // 2. Formal multi-volume narrative sections (matching winning government RFP structures)
  const coreSections: Array<{
    title: string;
    instruction: string;
    categories: FactRecord["category"][];
    fallback: string;
    maxTokens: number;
  }> = [
    {
      title: "Section 1 · Corporate Overview & Qualifications",
      instruction:
        "Write a comprehensive Corporate Overview volume (700-1,100 words) modeled on winning US government proposals with ### subsections: ### 1.1 Company Profile & Legal Standing, ### 1.2 Relevant Past Performance & Case Studies (include a Markdown comparison table mapping each verified project to this RFP's needs), ### 1.3 Proposed Team & Key Personnel (roles table; mark unnamed staff with [GAP]), ### 1.4 Client References & Compliance Posture (explicit [GAP] for missing references/insurance/audits).",
      categories: ["company_overview", "case_study", "team_bio", "certification", "security"],
      maxTokens: 3600,
      fallback:
        allFacts.some((f) =>
          ["company_overview", "case_study", "team_bio"].includes(f.category),
        )
          ? [
              "### 1.1 Company Profile & Qualifications",
              "",
              ...allFacts
                .filter((f) =>
                  ["company_overview", "case_study", "team_bio", "certification"].includes(
                    f.category,
                  ),
                )
                .slice(0, 8)
                .map(
                  (f) =>
                    `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified fact]"}`,
                ),
              "",
              "### 1.2 Key Personnel & References",
              "",
              "[GAP: Confirm named delivery team members, resumes, comparable public-sector references with contact info, and current insurance COI.]",
            ].join("\n")
          : "[GAP: Add verified company overview, case studies, and key personnel facts in Master Profile.]",
    },
    {
      title: "Section 2 · Technical Approach & Solution Architecture",
      instruction:
        "Write a detailed Technical Approach volume (1,000-1,500 words) modeled on winning government software proposals with ### subsections: ### 2.1 System Overview & Design Principles, ### 2.2 Application, Data & Cloud Architecture (component table), ### 2.3 Integrations, APIs & Data Migration/Conversion (include error recovery & reconciliation), ### 2.4 Security, Privacy, Access Control & Audit Logging, ### 2.5 Reporting, Dashboards & Accessibility (WCAG/UX), ### 2.6 Hosting, Backup, Disaster Recovery & Business Continuity. Clearly distinguish proven capabilities [CODE] from custom/planned work [GAP: ...].",
      categories: ["capability", "security", "boilerplate", "certification"],
      maxTokens: 4096,
      fallback:
        allFacts.some((f) =>
          ["capability", "security", "boilerplate"].includes(f.category),
        )
          ? [
              "### 2.1 System Overview & Proven Capabilities",
              "",
              ...allFacts
                .filter((f) =>
                  ["capability", "security", "boilerplate"].includes(f.category),
                )
                .slice(0, 8)
                .map(
                  (f) =>
                    `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified fact]"}`,
                ),
              "",
              "### 2.2 Architecture, Security & DR Details Required",
              "",
              "[GAP: Attach architecture diagram, data-flow security controls, RTO/RPO backup targets, and WCAG accessibility conformance plan.]",
            ].join("\n")
          : "[GAP: Document technical architecture, integrations, security controls, and DR/BC plan.]",
    },
    {
      title: "Section 3 · Implementation Plan & Operations",
      instruction:
        "Write a thorough Implementation & Project Management volume (900-1,300 words) structured in the 4 classic government phases: ### 3.1 Phase 1 — Project Planning & Analysis, ### 3.2 Phase 2 — Design, Development & Implementation (DDI), ### 3.3 Phase 3 — Testing, UAT, Pilot & Training, ### 3.4 Phase 4 — Post-Implementation Support & O&M. Include a Markdown ### Key Deliverables & Milestones Table (Phase | Deliverables | Acceptance Gate | Dependencies) and a ### Risk Register Table (Risk | Impact | Mitigation). Flag unconfirmed dates/SLAs with [GAP: ...].",
      categories: ["capability", "pricing", "boilerplate", "team_bio"],
      maxTokens: 3800,
      fallback: [
        "### 3.1 Delivery Methodology",
        "",
        "Delivery follows four gated phases aligned with public-sector DDI standards: (1) Planning & Analysis, (2) Design, Development & Implementation (DDI), (3) Testing, UAT, Pilot & Training, and (4) Post-Implementation Support & Operations & Maintenance (O&M).",
        "",
        "| Phase | Core Activities & Deliverables | Acceptance Gate |",
        "| --- | --- | --- |",
        "| 1. Planning & Analysis | Kickoff, discovery, finalized RTM baseline, project management plan | Signed baseline & schedule |",
        "| 2. DDI | Configuration, custom modules, integrations, data migration rehearsal | Feature-complete staging build |",
        "| 3. Testing, UAT & Training | Automated/manual QA, security review, UAT scripts, user training | Signed UAT & go-live readiness |",
        "| 4. Support & O&M | Hypercare, monitoring, defect remediation, runbooks, handover | Formal project acceptance |",
        "",
        "[GAP: Confirm specific sprint/calendar schedule, staffing allocation, SLA response times, and agency dependencies.]",
      ].join("\n"),
    },
    {
      title: "Section 4 · Commercial Approach & Pricing Assumptions",
      instruction:
        "Write a clear Commercial Approach section (350-600 words) explaining pricing model, payment milestones/T&M structure, included vs excluded items, and key cost assumptions strictly grounded in any pricing facts provided. NEVER invent dollar rates or totals — insert [GAP: ...] wherever rates, hours, or template numbers must be completed by the bidder.",
      categories: ["pricing", "company_overview", "boilerplate"],
      maxTokens: 2000,
      fallback: [
        "### 4.1 Pricing Structure & Assumptions",
        "",
        allFacts.some((f) => f.category === "pricing")
          ? allFacts
              .filter((f) => f.category === "pricing")
              .map(
                (f) =>
                  `- **${f.title}:** ${f.content.replace(/\s+/g, " ").trim()} [${f.code}]${f.verified ? "" : " [GAP: Verify unverified pricing baseline]"}`,
              )
              .join("\n")
          : "[GAP: Insert approved labor rates, estimated hours, or fixed-fee milestone pricing in the agency's required Cost Proposal format.]",
        "",
        "[GAP: Confirm separate sealed Cost Proposal requirement, payment schedule, third-party hosting/licensing exclusions, and quote validity period.]",
      ].join("\n"),
    },
  ];

  for (let sIdx = 0; sIdx < coreSections.length; sIdx += 1) {
    const spec = coreSections[sIdx]!;
    const relevantFacts = allFacts.filter((f) => spec.categories.includes(f.category));
    let body = spec.fallback;
    if (client && relevantFacts.length > 0) {
      try {
        body = await generateWithLlm(
          client,
          spec.instruction,
          `RFP: ${rfp.title}\nIssuer: ${rfp.issuer ?? "Unknown"}\nRegion: ${rfp.region ?? "Unknown"}\nDue date: ${rfp.dueDate ?? "Unknown"}\nSummary: ${rfp.summary ?? "None"}\nSource excerpt:\n${(rfp.rawText ?? "").slice(0, 6000) || "(none)"}\n\nRequirements:\n${reqSummaryList}\n\nFacts:\n${formatFactBlock(relevantFacts.slice(0, 30))}`,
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
  }

  // 3. Detailed per-requirement RTM responses in bounded parallel batches (concurrency 3)
  const factByCode = new Map(
    allFacts.map((fact) => [fact.code.toUpperCase(), fact]),
  );

  const reqResults = new Array<ProposalSectionRecord>(rfp.requirements.length);
  const BATCH_SIZE = 3;
  for (let start = 0; start < rfp.requirements.length; start += BATCH_SIZE) {
    const slice = rfp.requirements.slice(start, start + BATCH_SIZE);
    await Promise.all(
      slice.map(async (req, offset) => {
        const i = start + offset;
        const relevantFacts = req.matchedFactCodes
          .map((code) => factByCode.get(code.toUpperCase()))
          .filter((fact): fact is FactRecord => Boolean(fact));

        let body = buildFallbackRequirementAnswer(req, allFacts);
        if (client && relevantFacts.length > 0) {
          try {
            body = await generateWithLlm(
              client,
              `Write a thorough, evaluator-ready response for this single RFP requirement (200-400 words). Start with a short Markdown compliance table (Compliance Status: ${complianceLabel(req.matchStatus)} | Delivery Method: ${inferDeliveryMethod(req)} | Cited Evidence). Then add ### How We Meet This Requirement (specific technical/operational implementation, configuration vs custom work) and ### Verification & Acceptance Test (how the agency verifies compliance). Cite exact [CODE] tags and mark any missing proof or effort estimate with [GAP: ...].`,
              `RFP: ${rfp.title}\nRequirement ${req.refCode} (mandatory=${req.mandatory}, status=${req.matchStatus}): ${req.text}\nMatch rationale: ${req.matchNote ?? "None"}\n\nMatched facts:\n${formatFactBlock(relevantFacts)}`,
              1600,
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
            title: `${req.refCode}: ${req.text.slice(0, 80)}`,
            bodyMarkdown: body.trim(),
            sortOrder: coreSections.length + 1 + i,
          },
          handle,
        );
      }),
    );
  }
  saved.push(...reqResults);

  // 4. Attachment B · Submission Readiness & Evidence Checklist (prevents nonresponsive disqualifications)
  saved.push(
    createOrReplaceSection(
      {
        rfpId,
        requirementId: null,
        kind: "section",
        title: "Attachment B · Submission Readiness & Attachments Checklist",
        bodyMarkdown: buildAttachmentChecklistMarkdown(rfp, allFacts),
        sortOrder: coreSections.length + 1 + rfp.requirements.length,
      },
      handle,
    ),
  );

  return { sections: saved, usedLlm, warning };
}
