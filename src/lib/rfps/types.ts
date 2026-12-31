import { MAX_SOURCE_CHARS } from "@/lib/intake/status";
import { z } from "zod";
import {
  MATCH_STATUSES,
  REQUIREMENT_KINDS,
  RFP_DECISIONS,
  RFP_FETCH_STATUSES,
  RFP_PRIORITIES,
  RFP_SIZES,
  RFP_STAGES,
  type MatchStatus,
  type RequirementKind,
  type RfpDecision,
  type RfpFetchStatus,
  type RfpPriority,
  type RfpSize,
  type RfpStage,
} from "@/db/schema";

export const RFP_STAGE_META: Record<
  RfpStage,
  { label: string; dotClass: string; color: string; defaultAction: string }
> = {
  intake: {
    label: "Intake",
    dotClass: "bg-stone-400",
    color: "#a8a29e",
    defaultAction: "Review & qualify",
  },
  go_no_go: {
    label: "Go / No-Go",
    dotClass: "bg-sky-500",
    color: "#0ea5e9",
    defaultAction: "Make Go/No-Go call",
  },
  drafting: {
    label: "Drafting",
    dotClass: "bg-violet-500",
    color: "#8b5cf6",
    defaultAction: "Finish draft",
  },
  review: {
    label: "Review",
    dotClass: "bg-amber-500",
    color: "#f59e0b",
    defaultAction: "Verify citations",
  },
  submitted: {
    label: "Submitted",
    dotClass: "bg-teal-500",
    color: "#14b8a6",
    defaultAction: "Await decision",
  },
  won: {
    label: "Won",
    dotClass: "bg-emerald-500",
    color: "#10b981",
    defaultAction: "Kick off delivery",
  },
  lost: {
    label: "Lost",
    dotClass: "bg-stone-500",
    color: "#78716c",
    defaultAction: "Archive notes",
  },
};

const optionalUrlSchema = z
  .union([
    z
      .string()
      .trim()
      .url("Enter a valid http(s) URL")
      .refine(
        (v) => v.startsWith("http://") || v.startsWith("https://"),
        "URL must start with http:// or https://",
      ),
    z.literal(""),
    z.null(),
  ])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? v : null));

export const createRfpFromUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .url("Enter a valid http(s) URL")
    .refine(
      (v) => v.startsWith("http://") || v.startsWith("https://"),
      "URL must start with http:// or https://",
    ),
  supportingUrl: optionalUrlSchema,
  stage: z.enum(RFP_STAGES).default("drafting"),
  title: optionalText(200),
  issuer: optionalText(200),
  region: optionalText(80),
  dueDate: optionalText(60),
  priority: z.enum(RFP_PRIORITIES).nullable().optional(),
  summary: optionalText(4000),
  nextAction: optionalText(300),
});

export const createRfpSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  issuer: optionalText(200),
  region: optionalText(80),
  stage: z.enum(RFP_STAGES).default("drafting"),
  decision: z.enum(RFP_DECISIONS).default("pending"),
  priority: z.enum(RFP_PRIORITIES).nullable().optional(),
  rfpSize: z.enum(RFP_SIZES).default("medium"),
  maxPages: z.number().int().min(1).max(2000).nullable().optional(),
  dueDate: optionalText(60),
  qaDeadline: optionalText(60),
  submissionFormat: optionalText(200),
  sourceUrl: optionalUrlSchema,
  supportingUrl: optionalUrlSchema,
  fetchStatus: z.enum(RFP_FETCH_STATUSES).default("manual"),
  fetchNote: optionalText(500),
  docsReady: z.boolean().default(false),
  summary: optionalText(8000),
  rawText: z.string().max(MAX_SOURCE_CHARS).nullable().optional(),
  nextAction: optionalText(300),
});

export const updateRfpSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  issuer: optionalText(200),
  region: optionalText(80),
  stage: z.enum(RFP_STAGES).optional(),
  decision: z.enum(RFP_DECISIONS).optional(),
  priority: z.enum(RFP_PRIORITIES).nullable().optional(),
  rfpSize: z.enum(RFP_SIZES).optional(),
  maxPages: z.number().int().min(1).max(2000).nullable().optional(),
  dueDate: optionalText(60),
  qaDeadline: optionalText(60),
  submissionFormat: optionalText(200),
  sourceUrl: optionalUrlSchema,
  supportingUrl: optionalUrlSchema,
  fetchStatus: z.enum(RFP_FETCH_STATUSES).optional(),
  fetchNote: optionalText(500),
  docsReady: z.boolean().optional(),
  summary: optionalText(8000),
  rawText: z.string().max(MAX_SOURCE_CHARS).nullable().optional(),
  nextAction: optionalText(300),
});

export const createRequirementSchema = z.object({
  refCode: z.string().trim().min(1).max(32).optional(),
  kind: z.enum(REQUIREMENT_KINDS).default("requirement"),
  category: optionalText(80),
  text: z.string().trim().min(1).max(2000),
  mandatory: z.boolean().default(false),
  matchStatus: z.enum(MATCH_STATUSES).default("unreviewed"),
  matchNote: optionalText(1000),
});

export const updateRequirementSchema = z.object({
  text: z.string().trim().min(1).max(2000).optional(),
  kind: z.enum(REQUIREMENT_KINDS).optional(),
  category: optionalText(80),
  mandatory: z.boolean().optional(),
  matchStatus: z.enum(MATCH_STATUSES).optional(),
  matchNote: optionalText(1000),
});

export interface RequirementRecord {
  id: string;
  rfpId: string;
  refCode: string;
  kind: RequirementKind;
  category: string | null;
  text: string;
  mandatory: boolean;
  matchStatus: MatchStatus;
  matchNote: string | null;
  matchedFactCodes: string[];
  sortOrder: number;
}

export interface RfpListItem {
  id: string;
  title: string;
  issuer: string | null;
  region: string | null;
  stage: RfpStage;
  decision: RfpDecision;
  priority: RfpPriority | null;
  rfpSize: RfpSize;
  maxPages: number | null;
  dueDate: string | null;
  qaDeadline: string | null;
  sourceUrl: string | null;
  supportingUrl: string | null;
  fetchStatus: RfpFetchStatus;
  fetchNote: string | null;
  docsReady: boolean;
  summary: string | null;
  nextAction: string | null;
  createdAt: number;
  updatedAt: number;
  requirementsTotal: number;
  requirementsCovered: number;
}

export interface RfpDetail extends RfpListItem {
  rawText: string | null;
  requirements: RequirementRecord[];
}

export type RfpStageCounts = {
  total: number;
  byStage: Record<RfpStage, number>;
};

export type CreateRfpFromUrlInput = z.input<typeof createRfpFromUrlSchema>;
export type UpdateRfpInput = z.input<typeof updateRfpSchema>;
export type CreateRequirementInput = z.input<typeof createRequirementSchema>;
export type UpdateRequirementInput = z.input<typeof updateRequirementSchema>;
