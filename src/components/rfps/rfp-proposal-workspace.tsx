"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Loader2,
  MoreHorizontal,
  Printer,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  MATCH_STATUSES,
  RFP_SIZES,
  type MatchStatus,
  type RfpSize,
  type RfpStage,
} from "@/db/schema";
import type { DraftJobRecord } from "@/lib/drafting/jobs";
import { ProposalContents } from "./proposal-contents";
import { previewText } from "@/lib/export/review";
import { StagePillSelect } from "./stage-pill-select";
import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { BrandConfig } from "@/lib/export/brand";
import {
  buildProposalCover,
  getExportReadiness,
  type ProposalTheme,
} from "@/lib/export/proposal";
import {
  parseMarkdownBlocks,
  stripDuplicateLeadingHeading,
  tokenizeInlineMarkdown,
} from "@/lib/export/markdown";
import type { SubmittedPdfMeta } from "@/lib/rfps/submitted-pdf";
import { RFP_STAGE_META, type RfpDetail } from "@/lib/rfps/types";

interface RfpProposalWorkspaceProps {
  brand: BrandConfig;
  initialRfp: RfpDetail;
  initialSections: ProposalSectionRecord[];
  initialSubmittedPdf: SubmittedPdfMeta | null;
}

type WorkspaceTab = "proposal" | "summary" | "source";

const MATCH_LABELS: Record<MatchStatus, string> = {
  unreviewed: "Unreviewed",
  covered: "Covered",
  partial: "Partial",
  gap: "Unresolved",
  unverified: "Unverified",
  pass: "Pass",
  fail: "Fail",
};

const ASK_QUICK_PROMPTS = [
  "What matters most to them?",
  "Which gaps should I address?",
  "What should I ask them?",
];

const CHANGE_QUICK_PROMPTS = [
  "Make the summary shorter",
  "Emphasize hospitality scale",
  "Highlight security posture",
];

const THEME_CONFIG: Record<
  ProposalTheme,
  {
    label: string;
    headingColor: string;
    headingFont: string;
    bodyFont: string;
    eyebrowColor: string;
    ruleColor: string;
  }
> = {
  executive: {
    label: "Government RFP",
    headingColor: "text-[#1e3a5f]",
    headingFont: "font-sans",
    bodyFont: "font-sans",
    eyebrowColor: "text-[#1e3a5f]",
    ruleColor: "border-[#1e3a5f]",
  },
  classic: {
    label: "Classic serif",
    headingColor: "text-stone-900",
    headingFont: "font-serif",
    bodyFont: "font-serif",
    eyebrowColor: "text-stone-600",
    ruleColor: "border-stone-900",
  },
  technical: {
    label: "Technical",
    headingColor: "text-emerald-800",
    headingFont: "font-mono",
    bodyFont: "font-sans",
    eyebrowColor: "text-emerald-700",
    ruleColor: "border-emerald-800",
  },
};

const RTM_BADGE_STYLES: Record<MatchStatus, string> = {
  covered: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  pass: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  partial: "bg-amber-50 text-amber-800 ring-amber-200",
  gap: "bg-rose-50 text-rose-800 ring-rose-200",
  fail: "bg-rose-50 text-rose-800 ring-rose-200",
  unverified: "bg-slate-100 text-slate-700 ring-slate-200",
  unreviewed: "bg-stone-100 text-stone-600 ring-stone-200",
};

const RTM_COMPLIANCE_LABEL: Record<MatchStatus, string> = {
  covered: "Meets",
  pass: "Pass",
  partial: "Partial",
  gap: "Unresolved",
  fail: "Non-compliant",
  unverified: "Verify",
  unreviewed: "Pending",
};

function FitRingLarge({ covered, total }: { covered: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, covered / total)) : 0;
  const r = 18;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - ratio);

  return (
    <div className="relative grid size-11 place-items-center">
      <svg className="size-11 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          className="text-[var(--line-strong)]"
        />
        {total > 0 ? (
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray={c}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className="text-[var(--ink)]"
          />
        ) : null}
      </svg>
      <span className="absolute text-[10.5px] font-semibold tabular-nums text-[var(--ink)]">
        {total > 0 ? `${covered}/${total}` : "–"}
      </span>
    </div>
  );
}

function ReqDot({ status }: { status: MatchStatus }) {
  if (status === "covered" || status === "pass") {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-[var(--primary)] text-[var(--on-primary)]">
        <Check className="h-3 w-3 stroke-[2.5]" />
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className="grid size-5 place-items-center rounded-full border border-amber-300 bg-amber-50 text-[11px] font-semibold leading-none text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        ~
      </span>
    );
  }
  return (
    <span className="grid size-5 place-items-center rounded-full border border-[var(--line-strong)] bg-[var(--bg-card)] text-[10px] font-semibold leading-none text-[var(--muted)]">
      {status === "unverified" ? "?" : "!"}
    </span>
  );
}

function renderInlineTokens(text: string): React.ReactNode[] {
  return tokenizeInlineMarkdown(text).map((token, idx) => {
    switch (token.type) {
      case "gap":
        return (
          <span
            key={idx}
            className="text-[12.5px] font-medium text-amber-700 underline decoration-amber-300 decoration-dotted underline-offset-2"
          >
            Pending review
          </span>
        );
      case "cite":
        return (
          <sup
            key={idx}
            className="ml-0.5 font-mono text-[9.5px] font-medium text-stone-400"
          >
            [{token.codes}]
          </sup>
        );
      case "bold":
        return (
          <strong key={idx} className="font-semibold text-stone-900">
            {renderInlineTokens(token.value)}
          </strong>
        );
      case "italic":
        return (
          <em key={idx} className="italic text-stone-800">
            {renderInlineTokens(token.value)}
          </em>
        );
      case "code":
        return (
          <code
            key={idx}
            className="rounded bg-stone-100 px-1 py-0.5 font-mono text-[12px] text-stone-800"
          >
            {token.value}
          </code>
        );
      case "br":
        return <br key={idx} />;
      default:
        return <span key={idx}>{token.value}</span>;
    }
  });
}

function renderProposalBodyNodes(markdown: string, sectionTitle?: string): React.ReactNode {
  const cleaned = markdown.trim();
  if (!cleaned) return null;

  const rawBlocks = parseMarkdownBlocks(cleaned);
  const blocks = sectionTitle
    ? stripDuplicateLeadingHeading(rawBlocks, sectionTitle)
    : rawBlocks;

  return blocks.map((block, bIdx) => {
    switch (block.type) {
      case "heading":
        return (
          <h4
            key={bIdx}
            className={`font-semibold text-stone-900 ${
              block.level <= 3
                ? "mt-5 mb-1.5 text-[13.5px]"
                : block.level === 4
                  ? "mt-3.5 mb-1 text-[12.5px]"
                  : "mt-3 mb-1 text-[11.5px] uppercase tracking-wide text-stone-600"
            }`}
          >
            {renderInlineTokens(block.text)}
          </h4>
        );
      case "hr":
        return <hr key={bIdx} className="my-3.5 border-stone-200" />;
      case "code":
        return (
          <pre
            key={bIdx}
            className="my-3 overflow-x-auto rounded border border-stone-200 bg-stone-50 p-3 font-mono text-[11px] leading-snug text-stone-800"
          >
            <code>{block.content}</code>
          </pre>
        );
      case "blockquote":
        return (
          <blockquote
            key={bIdx}
            className="my-2.5 border-l-2 border-stone-400 bg-stone-50 px-3 py-2 text-[12.5px] leading-relaxed text-stone-700"
          >
            {block.lines.map((line, lIdx) => (
              <span key={lIdx}>
                {lIdx > 0 ? <br /> : null}
                {renderInlineTokens(line)}
              </span>
            ))}
          </blockquote>
        );
      case "table":
        return (
          <div key={bIdx} className="my-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px] leading-snug">
              <thead>
                <tr className="border-b border-stone-300 text-stone-500">
                  {block.headers.map((h, hIdx) => (
                    <th key={hIdx} className="py-2 pr-4 font-semibold">
                      {renderInlineTokens(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {block.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`py-2 pr-4 align-top ${
                          cIdx === 0
                            ? "font-medium whitespace-nowrap text-stone-900"
                            : "text-stone-700"
                        }`}
                      >
                        {renderInlineTokens(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "ul":
        return (
          <ul
            key={bIdx}
            className="my-2 list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-stone-800"
          >
            {block.items.map((item, lIdx) => (
              <li key={lIdx}>{renderInlineTokens(item)}</li>
            ))}
          </ul>
        );
      case "ol":
        return (
          <ol
            key={bIdx}
            className="my-2 list-decimal space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-stone-800"
          >
            {block.items.map((item, lIdx) => (
              <li key={lIdx}>{renderInlineTokens(item)}</li>
            ))}
          </ol>
        );
      case "p":
        return (
          <p key={bIdx} className="my-2 text-[13.5px] leading-[1.65] text-stone-800">
            {renderInlineTokens(block.text)}
          </p>
        );
    }
  });
}

export function RfpProposalWorkspace({
  brand,
  initialRfp,
  initialSections,
  initialSubmittedPdf,
}: RfpProposalWorkspaceProps) {
  const router = useRouter();
  const [rfp, setRfp] = useState<RfpDetail>(initialRfp);
  const [sections, setSections] = useState<ProposalSectionRecord[]>(initialSections);
  const readiness = useMemo(() => getExportReadiness(sections, rfp), [sections, rfp]);
  const [submittedPdf, setSubmittedPdf] = useState<SubmittedPdfMeta | null>(
    initialSubmittedPdf,
  );
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadingSourceDoc, setUploadingSourceDoc] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [tab, setTab] = useState<WorkspaceTab>("proposal");
  const [proposalView, setProposalView] = useState<"pdf" | "preview">(
    initialSections.length > 0 ? "preview" : initialSubmittedPdf ? "pdf" : "preview",
  );
  const [theme, setTheme] = useState<ProposalTheme>("executive");
  const cover = useMemo(
    () => buildProposalCover(rfp, theme, { brand, clean: readiness.ready }),
    [rfp, theme, brand, readiness.ready],
  );
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [sectionsMenuOpen, setSectionsMenuOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const [maxPagesDraft, setMaxPagesDraft] = useState(
    initialRfp.maxPages ? String(initialRfp.maxPages) : "",
  );
  const [draftJob, setDraftJob] = useState<DraftJobRecord | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [detailsSectionId, setDetailsSectionId] = useState<string | null>(null);
  const [regenSectionId, setRegenSectionId] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<{
    sectionId: string;
    label: string;
    previousBody?: string;
    previousOrder?: string[];
    restoreVisibility?: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceDocInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileFit, setMobileFit] = useState(false);
  const [fitPanelOpen, setFitPanelOpen] = useState(true);
  const [expandedReqId, setExpandedReqId] = useState<string | null>(null);
  const [addingReqOpen, setAddingReqOpen] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(
    initialSections[0]?.id ?? null,
  );

  const [generating, setGenerating] = useState(false);
  const [reextracting, setReextracting] = useState(false);
  const [rescoring, setRescoring] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingSummary, setSavingSummary] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "ok" | "warn" | "error";
    text: string;
  } | null>(null);
  const [draftBodies, setDraftBodies] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialSections.map((s) => [s.id, s.bodyMarkdown])),
  );
  const [summaryNote, setSummaryNote] = useState(initialRfp.summary ?? "");
  const [nextActionNote, setNextActionNote] = useState(initialRfp.nextAction ?? "");
  const [newReqText, setNewReqText] = useState("");

  // Floating Ask / Change AI composer state
  const [composerMode, setComposerMode] = useState<"ask" | "change">("ask");
  const [composerInput, setComposerInput] = useState("");
  const [composerSending, setComposerSending] = useState(false);
  const [assistantReply, setAssistantReply] = useState<{
    mode: "ask" | "change";
    prompt: string;
    answer: string;
  } | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  async function refreshRfp() {
    const res = await fetch(`/api/rfps/${rfp.id}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { rfp: RfpDetail };
      setRfp(data.rfp);
      setSummaryNote(data.rfp.summary ?? "");
      setNextActionNote(data.rfp.nextAction ?? "");
      router.refresh();
    }
  }

  async function handleSizeChange(nextSize: RfpSize) {
    setRfp((prev) => ({ ...prev, rfpSize: nextSize }));
    await fetch(`/api/rfps/${rfp.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rfpSize: nextSize }),
    });
  }

  async function handleMaxPagesBlur() {
    const trimmed = maxPagesDraft.trim();
    const num = trimmed ? Number(trimmed) : null;
    if (trimmed && (!Number.isInteger(num) || (num ?? 0) < 1)) return;
    if (num === rfp.maxPages) return;
    setRfp((prev) => ({ ...prev, maxPages: num }));
    await fetch(`/api/rfps/${rfp.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ maxPages: num }),
    });
  }

  async function handleGenerateDraft() {
    setMenuOpen(false);
    if (writing || unsaved || closed) return;
    setGenerating(true);
    setBanner(null);
    setTab("proposal");
    setProposalView("preview");
    try {
      const res = await fetch(
        `/api/rfps/${rfp.id}/draft?async=1&tier=${rfp.rfpSize}`,
        { method: "POST" },
      );
      const started = (await res.json()) as { job?: DraftJobRecord; error?: string };
      if (!res.ok || !started.job) {
        throw new Error(started.error ?? "Draft generation failed");
      }
      setDraftJob(started.job);
      setBanner({
        tone: "ok",
        text: `Drafting ${started.job.tier.toUpperCase()} proposal (0/${started.job.totalSteps})…`,
      });

      while (true) {
        await new Promise((r) => setTimeout(r, 1500));
        const pollRes = await fetch(`/api/rfps/${rfp.id}/draft`, { cache: "no-store" });
        if (!pollRes.ok) continue;
        const poll = (await pollRes.json()) as {
          sections?: ProposalSectionRecord[];
          job?: DraftJobRecord | null;
        };
        if (poll.job) {
          setDraftJob(poll.job);
          if (poll.job.status === "running") {
            setBanner({
              tone: "ok",
              text: `Drafting ${poll.job.tier.toUpperCase()} proposal (${poll.job.completedSteps}/${poll.job.totalSteps})${poll.job.currentLabel ? ` — ${poll.job.currentLabel}` : ""}…`,
            });
            continue;
          }
          if (poll.job.status === "failed") {
            throw new Error(poll.job.error ?? "Draft generation failed");
          }
          if (poll.sections) {
            setSections(poll.sections);
            setActiveSectionId(poll.sections[0]?.id ?? null);
            setDraftBodies(
              Object.fromEntries(poll.sections.map((s) => [s.id, s.bodyMarkdown])),
            );
            setBanner({
              tone: poll.job.warning ? "warn" : "ok",
              text: poll.job.warning
                ? poll.job.warning
                : `Drafted ${poll.sections.length} ${poll.job.tier.toUpperCase()} RFP section(s).`,
            });
          }
          break;
        }
      }
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Draft generation failed",
      });
    } finally {
      setGenerating(false);
      setDraftJob(null);
    }
  }

  async function handleUploadPdf(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadingPdf(true);
    setBanner(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/rfps/${rfp.id}/submitted-pdf`, {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        file?: SubmittedPdfMeta;
        imported?: boolean;
        error?: string;
      };
      if (!res.ok || !data.file) {
        throw new Error(data.error ?? "PDF upload failed");
      }
      if (data.imported) {
        window.location.reload();
        return;
      }
      setSubmittedPdf(data.file);
      setTab("proposal");
      setProposalView("pdf");
      setBanner({ tone: "ok", text: `Uploaded "${data.file.filename}". ${sections.length ? "Existing edits preserved separately." : "No complete text copy could be extracted. Review the original PDF."}` });
      router.refresh();
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "PDF upload failed",
      });
    } finally {
      setUploadingPdf(false);
    }
  }

  async function handleDeletePdf() {
    const res = await fetch(`/api/rfps/${rfp.id}/submitted-pdf`, {
      method: "DELETE",
    });
    if (!res.ok) return;
    setSubmittedPdf(null);
    setProposalView("preview");
    setBanner({ tone: "ok", text: "Removed uploaded PDF." });
    router.refresh();
  }

  async function handleSaveSection(sectionId: string) {
    setSavingId(sectionId);
    setBanner(null);
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/sections/${sectionId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: draftBodies[sectionId] ?? "" }),
      });
      const data = (await res.json()) as {
        section?: ProposalSectionRecord;
        error?: string;
      };
      if (!res.ok || !data.section) {
        throw new Error(data.error ?? "Could not save section");
      }
      setSections((prev) =>
        prev.map((s) => (s.id === sectionId ? data.section! : s)),
      );
      setDraftBodies((prev) => ({ ...prev, [sectionId]: data.section!.bodyMarkdown }));
      setUndoState({sectionId, label: "Edited section", previousBody: sections.find(s => s.id === sectionId)?.bodyMarkdown});
      setEditingSectionId(null);
      setBanner({ tone: "ok", text: `Saved "${data.section.title}".` });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not save section",
      });
    } finally {
      setSavingId(null);
    }
  }

  async function handleStageChange(stage: RfpStage) {
    const res = await fetch(`/api/rfps/${rfp.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stage }),
    });
    if (res.ok) await refreshRfp();
  }

  async function handleSaveSummary(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingSummary(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/rfps/${rfp.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          summary: summaryNote.trim() || null,
          nextAction: nextActionNote.trim() || null,
        }),
      });
      if (!res.ok) throw new Error("Failed to save notes");
      await refreshRfp();
      setBanner({ tone: "ok", text: "Saved brief notes." });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Failed to save notes",
      });
    } finally {
      setSavingSummary(false);
    }
  }

  async function handleReextract() {
    setMenuOpen(false);
    setReextracting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/reextract?refetch=1&replace=1`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        rfp?: RfpDetail;
        usedLlm?: boolean;
        warning?: string | null;
        error?: string;
      };
      if (!res.ok || !data.rfp) {
        throw new Error(data.error ?? "Re-extraction failed");
      }
      setRfp(data.rfp);
      router.refresh();
      setBanner({
        tone: data.warning ? "warn" : "ok",
        text: data.warning
          ? data.warning
          : data.usedLlm
            ? "Re-extracted metadata and requirements with LLM."
            : "Re-extracted metadata from source.",
      });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Re-extraction failed",
      });
    } finally {
      setReextracting(false);
    }
  }

  async function handleRescore() {
    setRescoring(true);
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/rescore`, { method: "POST" });
      if (res.ok) {
        await refreshRfp();
        setBanner({ tone: "ok", text: "Requirements re-checked against Master Profile." });
      }
    } finally {
      setRescoring(false);
    }
  }

  async function handleAddRequirement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newReqText.trim()) return;
    const res = await fetch(`/api/rfps/${rfp.id}/requirements`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: newReqText.trim() }),
    });
    if (!res.ok) return;
    setNewReqText("");
    await refreshRfp();
  }

  async function handleReqStatus(reqId: string, matchStatus: MatchStatus) {
    const res = await fetch(`/api/rfps/${rfp.id}/requirements/${reqId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ matchStatus }),
    });
    if (res.ok) await refreshRfp();
  }

  async function handleSetSectionExcluded(
    sectionId: string,
    excluded: boolean,
    label?: string,
  ) {
    if (writing || unsaved) {
      setBanner({tone:"warn", text:"Finish the current edit before changing section visibility."});
      return;
    }
    setSections((prev) =>
      prev.map((s) => (s.id === sectionId ? { ...s, excluded } : s)),
    );
    const res = await fetch(`/api/rfps/${rfp.id}/sections/${sectionId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ excluded }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        section: ProposalSectionRecord;
      };
      setSections((prev) =>
        prev.map((s) => (s.id === sectionId ? data.section : s)),
      );
      if (label) {
        setUndoState({
          sectionId,
          label,
          restoreVisibility: true,
        });
      }
    } else {
      setSections((prev) =>
        prev.map((s) => (s.id === sectionId ? { ...s, excluded: !excluded } : s)),
      );
    }
  }

  async function handleUndo() {
    if (!undoState || writing || unsaved) return;
    const snap = undoState;
    setUndoState(null);
    if (snap.previousOrder) {
      await saveOrder(snap.previousOrder);
      return;
    }
    if (snap.restoreVisibility) {
      await handleSetSectionExcluded(snap.sectionId, false);
      return;
    }
    if (snap.previousBody !== undefined) {
      const res = await fetch(`/api/rfps/${rfp.id}/sections/${snap.sectionId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: snap.previousBody }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          section: ProposalSectionRecord;
        };
        setSections((prev) =>
          prev.map((s) => (s.id === snap.sectionId ? data.section : s)),
        );
        setDraftBodies((prev) => ({
          ...prev,
          [snap.sectionId]: data.section.bodyMarkdown,
        }));
      }
    }
  }

  async function handleUploadSourceDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSourceDoc(true);
    setBanner({
      tone: "ok",
      text: `Parsing "${file.name}" and extracting all requirements…`,
    });
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("replace", "1");
      const res = await fetch(`/api/rfps/${rfp.id}/source-document`, {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        rfp?: RfpDetail;
        parsed?: { chars: number; pageCount: number | null; chunksProcessed: number };
        addedCount?: number;
        warning?: string | null;
        error?: string;
      };
      if (!res.ok || !data.rfp) {
        throw new Error(data.error ?? "Failed to parse source document");
      }
      setRfp(data.rfp);
      setBanner({
        tone: data.warning ? "warn" : "ok",
        text: `Imported ${data.addedCount ?? 0} requirement(s) from ${file.name} (${data.parsed?.chars.toLocaleString() ?? 0} chars, ${data.parsed?.chunksProcessed ?? 1} chunk(s)).${data.warning ? ` Note: ${data.warning}` : ""}`,
      });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Source upload failed",
      });
    } finally {
      setUploadingSourceDoc(false);
      if (sourceDocInputRef.current) sourceDocInputRef.current.value = "";
    }
  }

  const unsaved = sections.some((s) => (draftBodies[s.id] ?? "") !== s.bodyMarkdown);
  const writing = Boolean(generating || savingId || regenSectionId || composerSending);
  const canSubmit = readiness.ready && !unsaved && !writing;
  const closed = ["submitted","won","lost"].includes(rfp.stage);

  function editIssue(sectionId: string, marker?: string, offset?: number) {
    setActiveSectionId(sectionId);
    setEditingSectionId(sectionId);
    requestAnimationFrame(() => {
      const input = document.getElementById(`edit-${sectionId}`) as HTMLTextAreaElement | null;
      if (!input) return;
      input.focus();
      if (marker) {
        const start = offset !== undefined && input.value.startsWith(marker, offset)
          ? offset : input.value.indexOf(marker);
        if (start >= 0) input.setSelectionRange(start, start + marker.length);
      }
      input.scrollIntoView({ block: "center" });
    });
  }

  async function handleDownloadPdf(
    volume: "all" | "technical" | "cost" | "attachments" = "all",
    draft = false,
  ) {
    if (downloadingPdf || writing) return;
    setPdfMenuOpen(false);
    if (volume !== "attachments" && (unsaved || (!draft && !canSubmit))) {
      setReviewOpen(true);
      return;
    }
    setDownloadingPdf(true);
    setBanner({
      tone: "ok",
      text:
        volume === "attachments"
          ? "Bundling checked attachment PDFs…"
          : `Rendering ${volume === "all" ? "full PDF package" : `${volume} volume`} on the server. It'll download in a moment.`,
    });
    const params = new URLSearchParams({ format: "pdf", theme, download: "1", volume });
    params.set(draft ? "draft" : "clean", "1");
    if (volume === "all" && !draft) params.set("includeAttachments", "1");
    const url = `/api/rfps/${rfp.id}/export?${params}`;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "PDF render failed");
      }
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/pdf")) {
        throw new Error("Expected a PDF. Check the browser service.");
      }
      const disposition = res.headers.get("content-disposition") ?? "";
      const fileMatch = /filename="([^"]+)"/i.exec(disposition);
      const filename = fileMatch?.[1] ?? "proposal.pdf";
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      setBanner(null);
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "PDF download failed",
      });
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleMoveSection(sectionId: string, dir: -1 | 1) {
    const visible = sections.filter((s) => !s.excluded);
    const visIdx = visible.findIndex((s) => s.id === sectionId);
    const targetVisIdx = visIdx + dir;
    if (visIdx < 0 || targetVisIdx < 0 || targetVisIdx >= visible.length) return;
    const neighborId = visible[targetVisIdx]!.id;

    const fromIdx = sections.findIndex((s) => s.id === sectionId);
    const toIdx = sections.findIndex((s) => s.id === neighborId);
    if (fromIdx < 0 || toIdx < 0) return;

    const previous = sections;
    const reordered = [...sections];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved!);
    if (await saveOrder(reordered.map(s => s.id))) {
      setUndoState({sectionId, label: "Moved section", previousOrder: previous.map(s => s.id)});
    }
  }

  async function saveOrder(sectionIds: string[]) {
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/sections/reorder`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({sectionIds}),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setSections(data.sections);
      return true;
    } catch {
      setBanner({tone: "error", text: "Could not save section order."});
      return false;
    }
  }

  async function handleRegenerateSection(section: ProposalSectionRecord) {
    if (writing || unsaved) return;
    setRegenSectionId(section.id);
    const prevBody = section.bodyMarkdown;
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/assistant`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "change",
          prompt:
            "Tighten and polish this section so it reads cleanly and persuasively while strictly keeping verified [CODE] citations and [GAP: ...] markers where evidence is missing.",
          sectionId: section.id,
        }),
      });
      const data = (await res.json()) as {
        section?: ProposalSectionRecord;
        error?: string;
      };
      if (!res.ok || !data.section) {
        throw new Error(data.error ?? "Regeneration failed");
      }
      setSections((prev) =>
        prev.map((s) => (s.id === data.section!.id ? data.section! : s)),
      );
      setDraftBodies((prev) => ({
        ...prev,
        [data.section!.id]: data.section!.bodyMarkdown,
      }));
      setUndoState({
        sectionId: section.id,
        label: `Regenerated "${section.title.slice(0, 36)}"`,
        previousBody: prevBody,
      });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Regeneration failed",
      });
    } finally {
      setRegenSectionId(null);
    }
  }

  async function sendComposer(promptOverride?: string, modeOverride?: "ask" | "change") {
    const prompt = (promptOverride ?? composerInput).trim();
    const mode = modeOverride ?? composerMode;
    if (!prompt || writing) return;
    if (mode === "change" && unsaved) {
      setBanner({tone:"warn", text:"Save or cancel your edits before asking AI to change the draft."});
      return;
    }

    const targetPrev =
      mode === "change"
        ? sections.find((s) => s.id === (activeSectionId ?? sections[0]?.id))
        : undefined;

    setComposerSending(true);
    setBanner(null);
    if (!promptOverride) setComposerInput("");
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/assistant`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode,
          prompt,
          sectionId: activeSectionId,
        }),
      });
      const data = (await res.json()) as {
        mode?: "ask" | "change";
        answer?: string;
        section?: ProposalSectionRecord;
        error?: string;
      };
      if (!res.ok || !data.answer) {
        throw new Error(data.error ?? "Assistant request failed");
      }
      if (data.mode === "change" && data.section) {
        setSections((prev) =>
          prev.map((s) => (s.id === data.section!.id ? data.section! : s)),
        );
        setDraftBodies((prev) => ({
          ...prev,
          [data.section!.id]: data.section!.bodyMarkdown,
        }));
        setTab("proposal");
        setProposalView("preview");
        setUndoState({
          sectionId: data.section.id,
          label: prompt,
          previousBody: targetPrev?.bodyMarkdown,
        });
        setAssistantReply(null);
      } else {
        setAssistantReply({ mode, prompt, answer: data.answer });
      }
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Assistant request failed",
      });
    } finally {
      setComposerSending(false);
    }
  }

  const responseTitles = useMemo(() => {
    const titles = new Map<string, string>();
    for (const section of sections) {
      if (section.requirementId && !section.excluded) titles.set(section.requirementId, section.title);
    }
    return titles;
  }, [sections]);

  const fitVerdict = (() => {
    if (rfp.requirementsTotal === 0) return "No requirements to check";
    const ratio = rfp.requirementsCovered / rfp.requirementsTotal;
    const mustMissing = rfp.requirements.some(
      (r) =>
        (r.mandatory || r.kind === "eligibility") &&
        r.matchStatus !== "covered" &&
        r.matchStatus !== "pass",
    );
    if (ratio >= 0.7 && !mustMissing) return "Strong fit";
    if (ratio >= 0.5) return "Good fit";
    const hasPartial = rfp.requirements.some((r) => r.matchStatus === "partial");
    if (ratio >= 0.3 || hasPartial) return "Partial fit";
    return "Long shot";
  })();

  const fitMeta = [
    rfp.region,
    rfp.dueDate ? `Due ${rfp.dueDate}` : null,
    `Created ${new Date(rfp.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const activeSection = sections.find((s) => s.id === activeSectionId) ?? sections[0] ?? null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Dossier single-row top header bar */}
      <header className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-card)]/95 px-5 py-3 backdrop-blur">
        <div className="min-w-0 flex-1">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-[11.5px] text-[var(--muted)]"
          >
            <Link href="/rfps" className="hover:text-[var(--ink)]">
              Opportunities
            </Link>
            <span>/</span>
            <Link
              href={`/rfps?stage=${rfp.stage}`}
              className="hover:text-[var(--ink)]"
            >
              {RFP_STAGE_META[rfp.stage].label}
            </Link>
          </nav>
          <h1 className="truncate font-serif text-[22px] font-medium leading-tight tracking-tight text-[var(--ink)]">
            {rfp.title}
          </h1>
        </div>

        <button type="button" aria-expanded={mobileFit} aria-controls="fit-rail"
          className="rounded-md border border-[var(--line)] px-2 py-1 text-xs sm:hidden"
          onClick={() => {setFitPanelOpen(true); setMobileFit(!mobileFit);}}>
          {mobileFit ? "Close fit" : `Fit ${rfp.requirementsCovered}/${rfp.requirementsTotal}`}
        </button>
        {/* Center segmented tabs */}
        <div
          role="tablist"
          aria-label="Opportunity workspace"
          className="inline-flex shrink-0 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5"
        >
          {(
            [
              ["proposal", "Proposal"],
              ["summary", "Notes"],
              ["source", "Source"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition-colors ${
                tab === key
                  ? "bg-[var(--bg-card)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Right actions */}
        <div className="relative flex shrink-0 items-center gap-2">
          <StagePillSelect
            value={rfp.stage}
            onChange={(stage) => handleStageChange(stage)}
          />

          <button
            type="button"
            disabled={writing || unsaved || closed}
            onClick={() => void handleGenerateDraft()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            {generating
              ? "Drafting…"
              : sections.length > 0
                ? "Regenerate"
                : "Finish draft"}
          </button>

          <button
            type="button"
            aria-label="More actions"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="grid size-9 place-items-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => void handleUploadPdf(e)}
          />
          {menuOpen ? (
            <div
              ref={menuRef}
              className="absolute top-11 right-0 z-30 w-48 rounded-xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-1.5 text-left shadow-xl"
            >
              <button
                type="button"
                disabled={uploadingPdf}
                onClick={() => {
                  setMenuOpen(false);
                  fileInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--ink)] hover:bg-[var(--hover)] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {submittedPdf ? "Replace submitted PDF" : "Upload submitted PDF"}
              </button>
              {submittedPdf ? (
                <a
                  href={`/api/rfps/${rfp.id}/submitted-pdf`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  View original PDF
                </a>
              ) : null}
              {rfp.sourceUrl ? (
                <button
                  type="button"
                  disabled={reextracting}
                  onClick={() => void handleReextract()}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--ink)] hover:bg-[var(--hover)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reextracting ? "animate-spin" : ""}`} />
                  {reextracting ? "Re-extracting…" : "Re-extract from link"}
                </button>
              ) : null}
              <div className="my-1 border-t border-[var(--line)]" />
              <p className="px-2.5 py-1 text-[10.5px] font-medium text-[var(--muted)]">
                Export package
              </p>
              <a
                href={`/api/rfps/${rfp.id}/export?format=md`}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <Download className="h-3.5 w-3.5" />
                Working draft (.md)
              </a>
              <a
                href={`/api/rfps/${rfp.id}/export?format=pdf-html&draft=1&theme=${theme}`}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print review draft
              </a>
              <a
                href={`/api/rfps/${rfp.id}/export?format=matrix-csv`}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Matrix CSV
              </a>
              <a
                href={`/api/rfps/${rfp.id}/export?format=matrix-md`}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <Download className="h-3.5 w-3.5" />
                Matrix MD
              </a>
              {rfp.sourceUrl || rfp.supportingUrl ? (
                <>
                  <div className="my-1 border-t border-[var(--line)]" />
                  {rfp.sourceUrl ? (
                    <a
                      href={rfp.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                    >
                      <span>Open source</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                  {rfp.supportingUrl ? (
                    <a
                      href={rfp.supportingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                    >
                      <span>Open supporting</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      {/* Main body: vertical Fit Rail + calm centered canvas (independently scrollable panes) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left vertical Fit Rail (collapsed strip or expanded Dossier panel) */}
        <aside
          aria-label="Requirement fit rail"
          id="fit-rail"
          className={`${mobileFit ? "fixed inset-0 z-50 flex bg-[var(--bg-surface)]" : "hidden"} h-full shrink-0 overflow-y-auto border-r border-[var(--line)] sm:static sm:z-auto sm:flex sm:bg-[var(--bg-sidebar)]/60`}
        >
          {!fitPanelOpen ? (
            <div className="flex w-[64px] shrink-0 flex-col items-center gap-3 py-5">
              <button
                type="button"
                onClick={() => setFitPanelOpen(true)}
                aria-expanded={false}
                title={`Show how you fit: ${rfp.requirementsCovered} of ${rfp.requirementsTotal} covered`}
                className="flex flex-col items-center gap-1 rounded-lg p-1 transition-colors hover:bg-[var(--hover)]"
              >
                <FitRingLarge
                  covered={rfp.requirementsCovered}
                  total={rfp.requirementsTotal}
                />
                <span className="text-[10px] font-medium text-[var(--muted)]">
                  Fit
                </span>
              </button>

              <div className="flex flex-col items-center gap-2 pt-0.5">
                {rfp.requirements.slice(0, 14).map((req) => (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => setFitPanelOpen(true)}
                    title={`${req.refCode} · ${MATCH_LABELS[req.matchStatus]} · ${req.text.slice(0, 90)}`}
                    className="rounded-full transition-transform hover:scale-110"
                  >
                    <ReqDot status={req.matchStatus} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex w-full flex-col sm:w-[336px] bg-[var(--bg-surface)] px-6 py-6">
              {/* Top summary header matching Dossier */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <FitRingLarge
                    covered={rfp.requirementsCovered}
                    total={rfp.requirementsTotal}
                  />
                  <div>
                    <p className="text-[15.5px] font-semibold leading-tight text-[var(--ink)]">
                      {fitVerdict}
                    </p>
                    <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                      {rfp.requirementsTotal > 0
                        ? `${rfp.requirementsCovered} of ${rfp.requirementsTotal} requirements covered · `
                        : "Not scored yet · "}
                      <button
                        type="button"
                        disabled={rescoring || rfp.requirementsTotal === 0}
                        onClick={() => void handleRescore()}
                        className="underline underline-offset-2 transition-colors hover:text-[var(--ink)] disabled:opacity-50"
                      >
                        {rescoring ? "Checking…" : "Check again"}
                      </button>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {setMobileFit(false); setFitPanelOpen(false);}}
                  className="rounded p-1 text-[var(--muted)] hover:bg-[var(--hover)]"
                  aria-label="Collapse fit panel"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Meta line */}
              <p className="mt-5 border-b border-[var(--line)] pb-5 text-[13px] leading-relaxed text-[var(--muted)]">
                {fitMeta}
              </p>

              {/* Borderless Dossier checklist with inline click-to-edit */}
              <div className="mt-5 flex-1 overflow-y-auto pr-1">
                <p className="mb-4 text-[12.5px] text-[var(--muted)]">
                  What they ask for
                </p>

                {rfp.requirements.length === 0 ? (
                  <p className="text-[13px] leading-relaxed text-[var(--muted)]">
                    {rfp.fetchNote && <span className="mb-2 block">{rfp.fetchNote}</span>}
                    No requirements yet. Upload the solicitation under Source, retry the link or add a requirement below.
                  </p>
                ) : (
                  <ul className="space-y-5">
                    {rfp.requirements.map((req) => {
                      const expanded = expandedReqId === req.id;
                      const title = responseTitles.get(req.id);
                      const shortTitle = title?.startsWith(req.refCode + " · ") && title.length < req.text.length
                        ? title : null;
                      return (
                        <li key={req.id}>
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() =>
                              setExpandedReqId((prev) =>
                                prev === req.id ? null : req.id,
                              )
                            }
                            className="flex w-full items-start gap-3 text-left transition-opacity hover:opacity-80"
                          >
                            <div className="pt-0.5">
                              <ReqDot status={req.matchStatus} />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <p className="text-[13.5px] font-semibold leading-snug text-[var(--ink)]">
                                {shortTitle ?? req.text}
                              </p>
                              {expanded && shortTitle && <p className="text-[13px]">{req.text}</p>}
                              {req.matchNote ? (
                                <p
                                  className={`text-[12.5px] leading-snug text-[var(--muted)] ${
                                    expanded ? "" : "line-clamp-2"
                                  }`}
                                >
                                  {req.matchNote}
                                </p>
                              ) : null}
                            </div>
                          </button>

                          {expanded ? (
                            <div className="mt-2.5 ml-8 space-y-2 border-l border-[var(--line)] pl-3">
                              {req.matchedFactCodes.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {req.matchedFactCodes.map((code) => (
                                    <code
                                      key={code}
                                      className="rounded bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--ink)]"
                                    >
                                      {code}
                                    </code>
                                  ))}
                                </div>
                              ) : null}
                              <select
                                aria-label={`Status for ${req.refCode}`}
                                value={req.matchStatus}
                                onChange={(e) =>
                                  void handleReqStatus(
                                    req.id,
                                    e.target.value as MatchStatus,
                                  )
                                }
                                className="rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--ink)]"
                              >
                                {MATCH_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {MATCH_LABELS[st]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Subtle inline add requirement control */}
                <div className="mt-6 border-t border-[var(--line)] pt-4">
                  {!addingReqOpen ? (
                    <button
                      type="button"
                      onClick={() => setAddingReqOpen(true)}
                      className="text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
                    >
                      + Add requirement
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        void handleAddRequirement(e);
                        setAddingReqOpen(false);
                      }}
                      className="space-y-2"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={newReqText}
                        onChange={(e) => setNewReqText(e.target.value)}
                        placeholder="Add requirement…"
                        className="h-8 w-full rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--ink)] outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={!newReqText.trim()}
                          className="rounded-[6px] bg-[var(--primary)] px-2.5 py-1 text-xs font-medium text-[var(--on-primary)] disabled:opacity-50"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingReqOpen(false);
                            setNewReqText("");
                          }}
                          className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}
        </aside>

        {/* Scrollable document canvas */}
        <div className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
          <div className="mx-auto w-full max-w-4xl flex-1 px-6 py-8 pb-44">
            {banner ? (
              <div
                className={`mb-5 flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-sm ${
                  banner.tone === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : banner.tone === "warn"
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
                      : "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
                }`}
              >
                <span>{banner.text}</span>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="opacity-70 hover:opacity-100"
                  aria-label="Dismiss"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : null}

            {submittedPdf?.volumes?.length ? (
              <div className="mb-4 flex flex-wrap gap-3 text-xs">
                <strong>Other submitted files</strong>
                {submittedPdf.volumes.map(name => (
                  <a key={name} className="underline" href={`/api/rfps/${rfp.id}/submitted-pdf?volume=${encodeURIComponent(name)}`}>{name}</a>
                ))}
              </div>
            ) : null}
            {tab === "proposal" ? (
              submittedPdf && (proposalView === "pdf" || sections.length === 0) ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                    <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
                      <span className="truncate font-semibold text-[var(--ink)]">
                        {submittedPdf.filename}
                      </span>
                      <span className="text-xs text-[var(--muted)]">
                        {Math.max(1, Math.round(submittedPdf.size / 1024))} KB
                      </span>
                      {sections.length > 0 ? (
                        <div
                          role="radiogroup"
                          aria-label="Proposal view"
                          className="inline-flex rounded-[7px] border border-[var(--line)] bg-[var(--bg-card)] p-0.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => setProposalView("preview")}
                            className="rounded-[5px] px-2.5 py-1 font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                          >
                            Proposal
                          </button>
                          <button
                            type="button"
                            onClick={() => setProposalView("pdf")}
                            className="rounded-[5px] bg-[var(--selected)] px-2.5 py-1 font-medium text-[var(--ink)]"
                          >
                            Original PDF
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={uploadingPdf}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Replace
                      </button>
                      <a
                        href={`/api/rfps/${rfp.id}/submitted-pdf?download=1`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        PDF
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeletePdf()}
                        aria-label="Delete uploaded PDF"
                        className="grid size-8 place-items-center rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] text-[var(--muted)] hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-[var(--line)] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05),0_10px_28px_rgba(0,0,0,0.05)]">
                    <iframe
                      title={submittedPdf.filename}
                      src={`/api/rfps/${rfp.id}/submitted-pdf?t=${submittedPdf.uploadedAt}`}
                      className="h-[78vh] w-full border-0"
                    />
                  </div>
                </div>
              ) : sections.length === 0 ? (
                <div className="flex min-h-[46vh] flex-col items-center justify-center gap-4 text-center">
                  <p className="text-sm text-[var(--muted)]">
                    This opportunity has no draft or uploaded PDF yet.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      disabled={writing || unsaved || closed}
                      onClick={() => void handleGenerateDraft()}
                      className="inline-flex h-10 items-center gap-2 rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-5 text-sm font-medium text-[var(--ink)] shadow-xs hover:bg-[var(--hover)] disabled:opacity-60"
                    >
                      {generating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {generating ? "Writing draft…" : "Write the proposal draft"}
                    </button>
                    <button
                      type="button"
                      disabled={uploadingPdf}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-10 items-center gap-2 rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--hover)] disabled:opacity-60"
                    >
                      {uploadingPdf ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      {uploadingPdf ? "Uploading…" : "Upload submitted PDF"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {submittedPdf && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                      Editable copy · Check the submitted PDF for exact wording and layout.
                      <button type="button" className="underline" onClick={() => setProposalView("pdf")}>Original PDF</button>
                    </div>
                  )}
                  {/* Dossier-style slim document toolbar: Tailored proposal · Theme ▾ · Sections ▾ · ↓ PDF */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                    <div className="relative flex flex-wrap items-center gap-3 text-[13px]">
                      <span className="font-semibold text-[var(--ink)]">
                        Tailored proposal
                      </span>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setThemeMenuOpen((prev) => !prev);
                            setSectionsMenuOpen(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                        >
                          {THEME_CONFIG[theme].label}
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        {themeMenuOpen ? (
                          <div className="absolute top-8 left-0 z-30 w-44 rounded-lg border border-[var(--line-strong)] bg-[var(--bg-card)] p-1 shadow-lg">
                            {(Object.keys(THEME_CONFIG) as ProposalTheme[]).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => {
                                  setTheme(t);
                                  setThemeMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                                  theme === t
                                    ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                                    : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                                }`}
                              >
                                {THEME_CONFIG[t].label}
                                {theme === t ? <Check className="h-3 w-3" /> : null}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setSectionsMenuOpen((prev) => !prev);
                            setThemeMenuOpen(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                        >
                          Sections
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        {sectionsMenuOpen ? (
                          <div className="absolute top-8 left-0 z-30 max-h-72 w-64 overflow-y-auto rounded-lg border border-[var(--line-strong)] bg-[var(--bg-card)] p-1.5 shadow-lg">
                            {sections.map((s) => {
                              const hidden = s.excluded;
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() =>
                                    void handleSetSectionExcluded(s.id, !hidden)
                                  }
                                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--hover)]"
                                >
                                  <span
                                    className={`truncate ${
                                      hidden
                                        ? "text-[var(--muted)] line-through"
                                        : "text-[var(--ink)]"
                                    }`}
                                  >
                                    {s.title}
                                  </span>
                                  <span className="shrink-0 text-[10.5px] text-[var(--muted)]">
                                    {hidden ? "Show" : "Hide"}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>

                      <select
                        aria-label="RFP size tier"
                        value={rfp.rfpSize}
                        onChange={(e) => void handleSizeChange(e.target.value as RfpSize)}
                        className="h-7 rounded-md border border-[var(--line)] bg-[var(--bg-card)] px-2 text-xs font-medium text-[var(--ink)] outline-none hover:border-[var(--line-strong)]"
                      >
                        {RFP_SIZES.map((sz) => (
                          <option key={sz} value={sz}>
                            {sz === "small"
                              ? "Small (2–5p)"
                              : sz === "medium"
                                ? "Medium (10–25p)"
                                : "Large (50–100+p)"}
                          </option>
                        ))}
                      </select>

                      <label
                        className="inline-flex items-center gap-1 text-xs text-[var(--muted)]"
                        title="Explicit RFP page cap (leave blank to use tier target)"
                      >
                        <span>{rfp.maxPages ? "Max pp" : "Target pp"}</span>
                        <input
                          type="number"
                          min={1}
                          max={2000}
                          value={maxPagesDraft}
                          onChange={(e) => setMaxPagesDraft(e.target.value)}
                          onBlur={() => void handleMaxPagesBlur()}
                          placeholder={
                            rfp.rfpSize === "small"
                              ? "5"
                              : rfp.rfpSize === "large"
                                ? "80"
                                : "20"
                          }
                          className="h-7 w-14 rounded-md border border-[var(--line)] bg-[var(--bg-card)] px-1.5 text-center text-xs tabular-nums text-[var(--ink)] outline-none placeholder:text-[var(--muted)]/80 focus:border-[var(--line-strong)]"
                        />
                      </label>

                      <button
                        type="button"
                        aria-expanded={reviewOpen}
                        aria-controls="proposal-review"
                        onClick={() => setReviewOpen(!reviewOpen)}
                        className="rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--hover)]"
                      >
                        {draftJob ? `${draftJob.completedSteps}/${draftJob.totalSteps}`
                          : canSubmit ? "Checks passed" : "Review issues"}
                      </button>
                    </div>

                    <div className="relative inline-flex items-center">
                      <button
                        type="button"
                        disabled={downloadingPdf || unsaved || writing}
                        onClick={() => void handleDownloadPdf("all", !canSubmit)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-l-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] shadow-xs transition-colors hover:bg-[var(--hover)] disabled:opacity-60"
                      >
                        {downloadingPdf ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {downloadingPdf ? "Rendering…" : canSubmit ? "Submission PDF" : "Draft PDF"}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingPdf}
                        aria-label="Choose PDF volume"
                        onClick={() => setPdfMenuOpen((prev) => !prev)}
                        className="inline-flex h-8 items-center rounded-r-[7px] border border-l-0 border-[var(--line-strong)] bg-[var(--bg-card)] px-1.5 text-[var(--muted)] shadow-xs transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] disabled:opacity-60"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                      {pdfMenuOpen ? (
                        <div className="absolute top-9 right-0 z-30 w-56 rounded-lg border border-[var(--line-strong)] bg-[var(--bg-card)] p-1 shadow-lg">
                          {(
                            [
                              ["draft", "Review draft"],
                              ["all", "Submission + attachments"],
                              ["technical", "Vol I–II · Technical (no cost)"],
                              ["cost", "Vol III · Cost volume only"],
                              ["attachments", "Attachments PDF bundle"],
                            ] as const
                          ).map(([vol, label]) => (
                            <button
                              key={vol}
                              type="button"
                              disabled={vol === "draft" ? unsaved : vol !== "attachments" && !canSubmit}
                              onClick={() => vol === "draft" ? void handleDownloadPdf("all", true) : void handleDownloadPdf(vol)}
                              className="flex w-full rounded-md px-2.5 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--hover)] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {unsaved && <p className="text-xs" role="status">Save or cancel your edits before regenerating or downloading a PDF.</p>}
                  <aside id="proposal-review" hidden={!reviewOpen} aria-label="Proposal review"
                    className="rounded-lg border border-[var(--line-strong)] bg-[var(--bg-card)] p-4 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-semibold">{canSubmit ? "No open issues" : "Submission PDF locked"}</h3>
                      <button type="button" aria-label="Close review" onClick={() => setReviewOpen(false)}>
                        <X className="size-4" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {canSubmit ? "Check the facts, pricing and attachments before sending."
                        : "Resolve missing details, verify citations and review the requirements. Draft PDFs are for internal review only."}
                    </p>
                    {!readiness.ready && (
                      <p className="mt-2 text-xs font-medium">
                        {readiness.totalGaps} draft markers · {readiness.unverifiedCitations.length} unverified references · {readiness.issues.filter(i => i.requirementId).length} requirements to review
                      </p>
                    )}
                    <div className="mt-3 max-h-80 overflow-y-auto text-xs">
                      {sections.map((section) => {
                        const issues = readiness.issues.filter((issue) => issue.sectionId === section.id);
                        if (!issues.length) return null;
                        return (
                          <details key={section.id} className="border-t border-[var(--line)] py-2">
                            <summary className="cursor-pointer font-medium">{section.title} ({issues.length})</summary>
                            {issues.map((issue, i) => (
                              <button key={i} type="button"
                                onClick={() => editIssue(section.id, issue.marker, issue.offset)}
                                className="mt-1 block w-full rounded px-3 py-2 text-left leading-relaxed hover:bg-[var(--hover)]">
                                {issue.message}
                              </button>
                            ))}
                          </details>
                        );
                      })}
                      {readiness.issues.filter((issue) => !issue.sectionId).map((issue, i) => (
                        <div key={i} className="flex items-center justify-between gap-3 border-t border-[var(--line)] py-2">
                          <span>{issue.message}</span>
                          {issue.requirementId && (
                            <select className="max-w-32 bg-[var(--bg-card)]" aria-label={`Review ${issue.message}`}
                              value={rfp.requirements.find((r) => r.id === issue.requirementId)?.matchStatus}
                              onChange={(event) => void handleReqStatus(issue.requirementId!, event.target.value as MatchStatus)}>
                              {MATCH_STATUSES.map((status) => <option key={status} value={status}>{MATCH_LABELS[status]}</option>)}
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  </aside>

                  {/* Direct-on-paper formal government RFP document editor */}
                  <div
                    className={`mx-auto max-w-[816px] overflow-hidden rounded-md border border-stone-200 bg-white text-stone-900 shadow-[0_1px_3px_rgba(0,0,0,0.05),0_12px_32px_rgba(0,0,0,0.06)] ${THEME_CONFIG[theme].bodyFont}`}
                  >
                    <div className="group relative">
                      <style>{cover.css}</style>
                      <div dangerouslySetInnerHTML={{ __html: cover.html }} />
                      <button
                        type="button"
                        onClick={() => setTab("summary")}
                        className="absolute top-2 right-2 z-10 rounded-md bg-white px-2.5 py-1 text-[11px] font-medium text-stone-900 shadow-sm transition-opacity focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100"
                      >
                        Edit details
                      </button>
                    </div>

                    <div className="px-10 py-11 sm:px-14 sm:py-12">
                      <ProposalContents
                        key={JSON.stringify([theme, rfp.updatedAt, sections.map(s => [s.id, s.updatedAt, s.excluded])])}
                        rfp={rfp} sections={sections} theme={theme}
                      />

                      {/* Sections with non-overlapping floating dark inline toolbar above heading */}
                      <div className="mt-9 space-y-10">
                        {sections
                          .filter((s) => !s.excluded)
                          .map((section, visibleIdx, visibleList) => {
                            const selected = activeSection?.id === section.id;
                            const isEditing = editingSectionId === section.id;
                            const showDetails = detailsSectionId === section.id;
                            const isRegen = regenSectionId === section.id;
                            return (
                              <section
                                key={section.id}
                                id={`section-${section.id}`}
                                onClick={() => setActiveSectionId(section.id)}
                                className="group relative scroll-mt-12 pt-1"
                              >
                                {/* Floating dark pill toolbar positioned cleanly ABOVE the heading */}
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className={`absolute -top-8 right-0 z-10 inline-flex items-center gap-0.5 rounded-lg bg-[#1d1c1a] px-1.5 py-1 text-[11px] font-medium text-[#fbfaf7] shadow-lg transition-opacity ${
                                    selected || isEditing
                                      ? "opacity-100"
                                      : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100"
                                  }`}
                                >
                                <span
                                  className="px-1 text-stone-400"
                                  aria-hidden="true"
                                >
                                  <GripVertical className="h-3 w-3" />
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingSectionId(
                                      isEditing ? null : section.id,
                                    )
                                  }
                                  className="rounded px-2 py-0.5 hover:bg-white/15"
                                >
                                  {isEditing ? "Done" : "Edit"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDetailsSectionId(
                                      showDetails ? null : section.id,
                                    )
                                  }
                                  className="rounded px-2 py-0.5 hover:bg-white/15"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  disabled={writing || unsaved}
                                  onClick={() =>
                                    void handleRegenerateSection(section)
                                  }
                                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-white/15 disabled:opacity-50"
                                >
                                  {isRegen ? (
                                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                  ) : null}
                                  Regenerate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveSectionId(section.id);
                                    setComposerMode("ask");
                                    composerInputRef.current?.focus();
                                  }}
                                  className="rounded px-2 py-0.5 hover:bg-white/15"
                                >
                                  Ask AI
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSetSectionExcluded(
                                      section.id,
                                      true,
                                      `Left out "${section.title.slice(0, 32)}"`,
                                    )
                                  }
                                  className="rounded px-2 py-0.5 hover:bg-white/15"
                                >
                                  Leave out
                                </button>
                                <button
                                  type="button"
                                  disabled={visibleIdx === 0}
                                  onClick={() =>
                                    void handleMoveSection(section.id, -1)
                                  }
                                  aria-label="Move up"
                                  className="rounded p-1 hover:bg-white/15 disabled:opacity-30"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={visibleIdx === visibleList.length - 1}
                                  onClick={() =>
                                    void handleMoveSection(section.id, 1)
                                  }
                                  aria-label="Move down"
                                  className="rounded p-1 hover:bg-white/15 disabled:opacity-30"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                              </div>

                              {/* Heading with crisp government-style bottom rule */}
                              <h3
                                className={`border-b-2 pb-1.5 text-[15px] font-bold tracking-tight ${THEME_CONFIG[theme].ruleColor} ${THEME_CONFIG[theme].headingColor} ${THEME_CONFIG[theme].headingFont}`}
                              >
                                {section.title}
                              </h3>

                              {/* Optional Details strip */}
                              {showDetails ? (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-[11px] text-stone-600"
                                >
                                  <span className="font-medium text-stone-800">
                                    Evidence:
                                  </span>
                                  {section.citedFactCodes.length > 0 ? (
                                    section.citedFactCodes.map((code) => (
                                      <code
                                        key={code}
                                        className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-stone-700 ring-1 ring-stone-200"
                                      >
                                        {code}
                                      </code>
                                    ))
                                  ) : (
                                    <span>none</span>
                                  )}
                                  {section.gapCount > 0 ? (
                                    <span className="ml-2 font-medium text-amber-700">
                                      {section.gapCount} unresolved
                                    </span>
                                  ) : null}
                                  {section.unknownCodes.length > 0 ? (
                                    <span className="ml-2 font-medium text-red-700">
                                      Unknown: {section.unknownCodes.join(", ")}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}

                              {/* Content block with crisp 1.5px dark frame on hover/selection */}
                              <div
                                className={`-mx-3 mt-1.5 rounded-lg border-[1.5px] px-3 py-2 transition-colors ${
                                  selected || isEditing
                                    ? "border-stone-900"
                                    : "border-transparent group-hover:border-stone-900/70"
                                }`}
                              >
                                {isEditing ? (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="space-y-2"
                                  >
                                    <textarea
                                      disabled={writing}
                                      autoFocus
                                      id={`edit-${section.id}`}
                                      rows={7}
                                      value={draftBodies[section.id] ?? ""}
                                      onChange={(e) =>
                                        setDraftBodies((prev) => ({
                                          ...prev,
                                          [section.id]: e.target.value,
                                        }))
                                      }
                                      className="w-full rounded-md border border-stone-200 bg-stone-50 p-3 text-[13px] leading-relaxed text-stone-900 outline-none focus:border-stone-400"
                                    />
                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDraftBodies((prev) => ({
                                            ...prev,
                                            [section.id]: section.bodyMarkdown,
                                          }));
                                          setEditingSectionId(null);
                                        }}
                                        className="rounded-md px-2.5 py-1 text-xs text-stone-500 hover:bg-stone-100"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={savingId === section.id}
                                        onClick={() =>
                                          void handleSaveSection(section.id)
                                        }
                                        className="rounded-md bg-stone-900 px-3 py-1 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                                      >
                                        {savingId === section.id
                                          ? "Saving…"
                                          : "Save"}
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  renderProposalBodyNodes(previewText(section.bodyMarkdown), section.title)
                                )}
                              </div>
                            </section>
                          );
                        })}
                    </div>

                    {/* Requirements Traceability Matrix (RTM) */}
                    {rfp.requirements.length > 0 ? (
                      <section id="matrix" className="mt-12 border-t border-stone-200 pt-7">
                        <p
                          className={`text-[10.5px] font-bold uppercase tracking-[0.12em] ${THEME_CONFIG[theme].eyebrowColor}`}
                        >
                          Attachment A
                        </p>
                        <h3
                          className={`mt-1 border-b-2 pb-1.5 text-[15px] font-bold tracking-tight ${THEME_CONFIG[theme].ruleColor} ${THEME_CONFIG[theme].headingColor} ${THEME_CONFIG[theme].headingFont}`}
                        >
                          Requirements Traceability Matrix
                        </h3>
                        <table className="mt-4 w-full border-collapse text-left text-[12px]">
                          <thead>
                            <tr className="border-b border-stone-300 bg-stone-50 text-[10.5px] font-semibold uppercase tracking-wide text-stone-600">
                              <th className="px-2.5 py-2">Ref</th>
                              <th className="px-2.5 py-2">Req</th>
                              <th className="px-2.5 py-2">Requirement</th>
                              <th className="px-2.5 py-2">Compliance</th>
                              <th className="px-2.5 py-2">Method</th>
                              <th className="px-2.5 py-2">Evidence</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100">
                            {rfp.requirements.map((req) => (
                              <tr key={req.id}>
                                <td className="px-2.5 py-2.5 align-top font-mono text-[10.5px] font-semibold whitespace-nowrap text-stone-600">
                                  {req.refCode}
                                </td>
                                <td className="px-2.5 py-2.5 align-top text-[11px] whitespace-nowrap text-stone-500">
                                  {req.mandatory ? "Mandatory" : "Optional"}
                                </td>
                                <td className="px-2.5 py-2.5 align-top text-stone-800">
                                  <p className="font-medium text-stone-900">
                                    {req.text}
                                  </p>
                                </td>
                                <td className="px-2.5 py-2.5 align-top whitespace-nowrap">
                                  <span
                                    className={`inline-flex rounded px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${RTM_BADGE_STYLES[req.matchStatus]}`}
                                  >
                                    {RTM_COMPLIANCE_LABEL[req.matchStatus]}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2.5 align-top text-[11px] whitespace-nowrap text-stone-600">
                                  {req.matchStatus === "covered" ||
                                  req.matchStatus === "pass"
                                    ? "Core"
                                    : req.matchStatus === "partial"
                                      ? "Custom"
                                      : req.matchStatus === "unverified"
                                        ? "Verify"
                                        : "—"}
                                </td>
                                <td className="px-2.5 py-2.5 align-top font-mono text-[10.5px] text-stone-500">
                                  {req.matchedFactCodes.join(", ") || "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </section>
                    ) : null}
                    </div>
                  </div>
                </div>
              )
            ) : tab === "summary" ? (
              <form
                onSubmit={(e) => void handleSaveSummary(e)}
                className="space-y-5 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-6"
              >
                <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <p className="text-xs text-[var(--muted)]">Issuer</p>
                    <p className="mt-0.5 font-medium">{rfp.issuer || "–"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--muted)]">Region</p>
                    <p className="mt-0.5 font-medium">{rfp.region || "–"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--muted)]">Bid due</p>
                    <p className="mt-0.5 font-medium tabular-nums">
                      {rfp.dueDate || "–"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--muted)]">Q&amp;A deadline</p>
                    <p className="mt-0.5 font-medium tabular-nums">
                      {rfp.qaDeadline || "–"}
                    </p>
                  </div>
                </div>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">Next step note</span>
                  <input
                    type="text"
                    value={nextActionNote}
                    onChange={(e) => setNextActionNote(e.target.value)}
                    placeholder="e.g. Confirm insurance COI before Jan 4 call"
                    className="h-10 w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 text-sm outline-none"
                  />
                </label>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">Brief &amp; notes</span>
                  <textarea
                    rows={10}
                    value={summaryNote}
                    onChange={(e) => setSummaryNote(e.target.value)}
                    className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm leading-relaxed outline-none"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingSummary}
                    className="h-9 rounded-[8px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
                  >
                    {savingSummary ? "Saving…" : "Save notes"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-6 text-sm">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-[var(--muted)]">Source URL</p>
                    {rfp.sourceUrl ? (
                      <a
                        href={rfp.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 break-all text-xs underline underline-offset-2"
                      >
                        {rfp.sourceUrl}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <p className="mt-0.5 text-xs text-[var(--muted)]">–</p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-[var(--muted)]">Supporting URL</p>
                    {rfp.supportingUrl ? (
                      <a
                        href={rfp.supportingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 break-all text-xs underline underline-offset-2"
                      >
                        {rfp.supportingUrl}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <p className="mt-0.5 text-xs text-[var(--muted)]">–</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[var(--selected)] px-2 py-0.5 font-medium text-[var(--ink)]">
                      {rfp.fetchStatus}
                    </span>
                    {rfp.fetchNote ? <span>{rfp.fetchNote}</span> : null}
                  </div>
                  <div>
                    <input
                      ref={sourceDocInputRef}
                      type="file"
                      accept=".pdf,.docx,.xlsx,.csv,.txt,.md,application/pdf"
                      className="hidden"
                      onChange={(e) => void handleUploadSourceDoc(e)}
                    />
                    <button
                      type="button"
                      disabled={uploadingSourceDoc}
                      onClick={() => sourceDocInputRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)] disabled:opacity-60"
                    >
                      {uploadingSourceDoc ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {uploadingSourceDoc
                        ? "Parsing RFP…"
                        : "Upload RFP PDF / DOCX / XLSX"}
                    </button>
                  </div>
                </div>
                {submittedPdf ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)]">
                        Archived submitted PDF
                      </p>
                      <p className="truncate text-xs font-medium text-[var(--ink)]">
                        {submittedPdf.filename}{" "}
                        <span className="font-normal text-[var(--muted)]">
                          · {Math.max(1, Math.round(submittedPdf.size / 1024))} KB
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={`/api/rfps/${rfp.id}/submitted-pdf`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open
                      </a>
                      <a
                        href={`/api/rfps/${rfp.id}/submitted-pdf?download=1`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeletePdf()}
                        aria-label="Delete uploaded PDF"
                        className="grid size-8 place-items-center rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] text-[var(--muted)] hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : null}
                <pre className="max-h-[55vh] overflow-auto rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[var(--ink)]">
                  {rfp.rawText || "No source text cached yet."}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating bottom Ask / Change AI Composer (Dossier signature) */}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-5 z-20 flex flex-col items-center px-4 transition-[padding] duration-200 ${
          fitPanelOpen ? "sm:pl-[336px] md:pl-[400px]" : "md:pl-[64px]"
        }`}
      >
        <div className="pointer-events-auto w-full max-w-3xl space-y-2">
          {assistantReply ? (
            <div className="rounded-2xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-4 text-sm shadow-xl">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                <span className="font-medium text-[var(--ink)]">
                  {assistantReply.mode === "change" ? "Updated draft" : assistantReply.prompt}
                </span>
                <button
                  type="button"
                  onClick={() => setAssistantReply(null)}
                  className="rounded p-0.5 hover:bg-[var(--hover)]"
                  aria-label="Close response"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--ink)]">
                {assistantReply.answer}
              </div>
            </div>
          ) : null}

          {undoState ? (
            <div className="mx-auto flex w-fit items-center gap-3 rounded-xl border border-[var(--line-strong)] bg-[var(--bg-card)] px-3.5 py-2 text-xs shadow-md">
              <span className="inline-flex items-center gap-1.5 text-[var(--ink)]">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Changed: &ldquo;{undoState.label}&rdquo;
              </span>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="font-semibold text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
              >
                Undo
              </button>
              <button
                type="button"
                onClick={() => setUndoState(null)}
                aria-label="Dismiss undo"
                className="text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}

          <div className="rounded-2xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-3 shadow-lg">
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(composerMode === "change"
                  ? CHANGE_QUICK_PROMPTS
                  : ASK_QUICK_PROMPTS
                ).map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={writing}
                    onClick={() => void sendComposer(q, composerMode)}
                    className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--muted)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div
                role="radiogroup"
                aria-label="Composer mode"
                className="inline-flex rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5 text-[11.5px]"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={composerMode === "change"}
                  disabled={sections.length === 0}
                  onClick={() => setComposerMode("change")}
                  className={`rounded-[6px] px-2.5 py-1 font-medium transition-colors disabled:opacity-40 ${
                    composerMode === "change"
                      ? "bg-[var(--bg-card)] text-[var(--ink)] shadow-xs"
                      : "text-[var(--muted)]"
                  }`}
                >
                  Change
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={composerMode === "ask"}
                  onClick={() => setComposerMode("ask")}
                  className={`rounded-[6px] px-2.5 py-1 font-medium transition-colors ${
                    composerMode === "ask"
                      ? "bg-[var(--bg-card)] text-[var(--ink)] shadow-xs"
                      : "text-[var(--muted)]"
                  }`}
                >
                  Ask
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendComposer();
              }}
              className="flex items-center gap-2"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-[var(--muted)]" />
              <input
                ref={composerInputRef}
                type="text"
                value={composerInput}
                onChange={(e) => setComposerInput(e.target.value)}
                placeholder={
                  composerMode === "change" && activeSection
                    ? `Ask for a change to "${activeSection.title.slice(0, 32)}", e.g. "sound more confident"`
                    : "Ask about this RFP, or how you fit it"
                }
                className="h-8 flex-1 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
              />
              <button
                type="submit"
                disabled={writing || !composerInput.trim()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-semibold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-40"
              >
                {composerSending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3 w-3" />
                )}
                Send
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
