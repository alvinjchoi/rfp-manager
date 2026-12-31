import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const FACT_CATEGORIES = [
  "company_overview",
  "capability",
  "case_study",
  "team_bio",
  "certification",
  "security",
  "pricing",
  "boilerplate",
] as const;

export type FactCategory = (typeof FACT_CATEGORIES)[number];

export const RFP_STAGES = [
  "intake",
  "go_no_go",
  "drafting",
  "review",
  "submitted",
  "won",
  "lost",
] as const;

export type RfpStage = (typeof RFP_STAGES)[number];

export const RFP_DECISIONS = ["pending", "go", "no_go"] as const;
export type RfpDecision = (typeof RFP_DECISIONS)[number];

export const RFP_PRIORITIES = ["high", "medium", "low"] as const;
export type RfpPriority = (typeof RFP_PRIORITIES)[number];

export const RFP_FETCH_STATUSES = ["ok", "partial", "failed", "manual"] as const;
export type RfpFetchStatus = (typeof RFP_FETCH_STATUSES)[number];

export const REQUIREMENT_KINDS = ["eligibility", "requirement"] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

export const MATCH_STATUSES = [
  "unreviewed",
  "covered",
  "partial",
  "gap",
  "unverified",
  "pass",
  "fail",
] as const;

export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const SECTION_KINDS = [
  "executive_summary",
  "requirement_answer",
  "section",
] as const;

export type SectionKind = (typeof SECTION_KINDS)[number];

export const facts = sqliteTable(
  "facts",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    category: text("category").$type<FactCategory>().notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    tagsJson: text("tags_json").notNull().default("[]"),
    sourceNote: text("source_note"),
    validUntil: text("valid_until"),
    verified: integer("verified", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("facts_code_unique").on(table.code),
    index("facts_category_idx").on(table.category),
  ],
);

export const RFP_SIZES = ["small", "medium", "large"] as const;
export type RfpSize = (typeof RFP_SIZES)[number];

export const rfps = sqliteTable(
  "rfps",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    issuer: text("issuer"),
    stage: text("stage").$type<RfpStage>().notNull().default("intake"),
    decision: text("decision").$type<RfpDecision>().notNull().default("pending"),
    dueDate: text("due_date"),
    qaDeadline: text("qa_deadline"),
    submissionFormat: text("submission_format"),
    region: text("region"),
    priority: text("priority").$type<RfpPriority>(),
    rfpSize: text("rfp_size").$type<RfpSize>().notNull().default("medium"),
    maxPages: integer("max_pages"),
    sourceUrl: text("source_url"),
    supportingUrl: text("supporting_url"),
    fetchStatus: text("fetch_status").$type<RfpFetchStatus>().default("manual"),
    fetchNote: text("fetch_note"),
    docsReady: integer("docs_ready", { mode: "boolean" }).notNull().default(false),
    summary: text("summary"),
    rawText: text("raw_text"),
    sourceFileName: text("source_file_name"),
    sourceFilePath: text("source_file_path"),
    scoreSummary: text("score_summary"),
    fitScore: real("fit_score"),
    nextAction: text("next_action"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("rfps_stage_idx").on(table.stage),
    index("rfps_due_date_idx").on(table.dueDate),
  ],
);

export const requirements = sqliteTable(
  "requirements",
  {
    id: text("id").primaryKey(),
    rfpId: text("rfp_id")
      .notNull()
      .references(() => rfps.id, { onDelete: "cascade" }),
    refCode: text("ref_code").notNull(),
    kind: text("kind").$type<RequirementKind>().notNull().default("requirement"),
    category: text("category"),
    text: text("text").notNull(),
    mandatory: integer("mandatory", { mode: "boolean" }).notNull().default(false),
    weight: real("weight"),
    matchStatus: text("match_status")
      .$type<MatchStatus>()
      .notNull()
      .default("unreviewed"),
    matchNote: text("match_note"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("requirements_rfp_idx").on(table.rfpId)],
);

export const requirementFacts = sqliteTable(
  "requirement_facts",
  {
    requirementId: text("requirement_id")
      .notNull()
      .references(() => requirements.id, { onDelete: "cascade" }),
    factId: text("fact_id")
      .notNull()
      .references(() => facts.id, { onDelete: "cascade" }),
    relevanceNote: text("relevance_note"),
  },
  (table) => [primaryKey({ columns: [table.requirementId, table.factId] })],
);

export const proposalSections = sqliteTable(
  "proposal_sections",
  {
    id: text("id").primaryKey(),
    rfpId: text("rfp_id")
      .notNull()
      .references(() => rfps.id, { onDelete: "cascade" }),
    requirementId: text("requirement_id").references(() => requirements.id, {
      onDelete: "set null",
    }),
    kind: text("kind").$type<SectionKind>().notNull().default("section"),
    title: text("title").notNull(),
    bodyMarkdown: text("body_markdown").notNull().default(""),
    citedFactIdsJson: text("cited_fact_ids_json").notNull().default("[]"),
    gapCount: integer("gap_count").notNull().default(0),
    manualEdit: integer("manual_edit", { mode: "boolean" }).notNull().default(true),
    excluded: integer("excluded", { mode: "boolean" }).notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("proposal_sections_rfp_idx").on(table.rfpId)],
);

export const deliverables = sqliteTable(
  "deliverables",
  {
    id: text("id").primaryKey(),
    rfpId: text("rfp_id")
      .notNull()
      .references(() => rfps.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
    dueDate: text("due_date"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [index("deliverables_rfp_idx").on(table.rfpId)],
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const ATTACHMENT_CATEGORIES = [
  "security_plan",
  "audit_report",
  "accessibility",
  "dr_bc",
  "insurance",
  "references",
  "resumes",
  "case_study",
  "other",
] as const;

export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

export const libraryAttachments = sqliteTable("library_attachments", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  category: text("category").$type<AttachmentCategory>().notNull().default("other"),
  filename: text("filename").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  pageCount: integer("page_count").notNull().default(0),
  verified: integer("verified", { mode: "boolean" }).notNull().default(true),
  includeByDefault: integer("include_by_default", { mode: "boolean" })
    .notNull()
    .default(false),
  createdAt: integer("created_at").notNull(),
});

export const DRAFT_JOB_STATUSES = ["running", "completed", "failed"] as const;
export type DraftJobStatus = (typeof DRAFT_JOB_STATUSES)[number];

export const draftJobs = sqliteTable(
  "draft_jobs",
  {
    id: text("id").primaryKey(),
    rfpId: text("rfp_id")
      .notNull()
      .references(() => rfps.id, { onDelete: "cascade" }),
    status: text("status").$type<DraftJobStatus>().notNull().default("running"),
    tier: text("tier").$type<RfpSize>().notNull().default("medium"),
    totalSteps: integer("total_steps").notNull().default(0),
    completedSteps: integer("completed_steps").notNull().default(0),
    currentLabel: text("current_label"),
    usedLlm: integer("used_llm", { mode: "boolean" }).notNull().default(false),
    warning: text("warning"),
    error: text("error"),
    startedAt: integer("started_at").notNull(),
    finishedAt: integer("finished_at"),
  },
  (table) => [index("draft_jobs_rfp_idx").on(table.rfpId)],
);
