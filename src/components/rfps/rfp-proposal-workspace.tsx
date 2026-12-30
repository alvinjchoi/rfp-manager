"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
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
  RFP_STAGES,
  type MatchStatus,
  type RfpStage,
} from "@/db/schema";
import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { ExportReadiness } from "@/lib/export/proposal";
import type { SubmittedPdfMeta } from "@/lib/rfps/submitted-pdf";
import { RFP_STAGE_META, type RfpDetail } from "@/lib/rfps/types";

interface RfpProposalWorkspaceProps {
  initialRfp: RfpDetail;
  initialSections: ProposalSectionRecord[];
  initialReadiness: ExportReadiness;
  initialSubmittedPdf: SubmittedPdfMeta | null;
}

type WorkspaceTab = "proposal" | "summary" | "source";

const MATCH_LABELS: Record<MatchStatus, string> = {
  unreviewed: "Unreviewed",
  covered: "Covered",
  partial: "Partial",
  gap: "Gap",
  unverified: "Unverified",
  pass: "Pass",
  fail: "Fail",
};

const QUICK_PROMPTS = [
  "What matters most to them?",
  "Which gaps should I address?",
  "What should I ask them?",
];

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
  const regex =
    /(\[GAP(?::\s*[^\]]*)?\]|\[[A-Z][A-Z0-9_-]{1,31}(?:\s*,\s*[A-Z][A-Z0-9_-]{1,31})*\]|\*\*[^*]+\*\*)/gi;
  const parts = text.split(regex);
  return parts.map((part, idx) => {
    if (/^\[GAP(?::[^\]]*)?\]$/i.test(part)) {
      return (
        <span
          key={idx}
          className="rounded bg-red-50 px-1.5 py-0.5 text-[12px] font-medium text-red-700"
        >
          {part}
        </span>
      );
    }
    if (/^\[[A-Z][A-Z0-9_-]{1,31}(?:\s*,\s*[A-Z][A-Z0-9_-]{1,31})*\]$/.test(part)) {
      return (
        <code
          key={idx}
          className="rounded bg-stone-100 px-1 py-0.5 font-mono text-[11px] font-medium text-stone-600"
        >
          {part}
        </code>
      );
    }
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      return (
        <strong key={idx} className="font-semibold text-stone-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderProposalBodyNodes(markdown: string): React.ReactNode {
  const cleaned = markdown
    .split("\n")
    .filter((line) => !/^#{1,4}\s+/.test(line.trim()))
    .join("\n")
    .trim();
  if (!cleaned) return null;

  const blocks = cleaned.split(/\n{2,}/);
  return blocks.map((block, bIdx) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return null;
    if (lines.every((l) => /^[-*]\s+/.test(l))) {
      return (
        <ul key={bIdx} className="my-2 list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-stone-800">
          {lines.map((line, lIdx) => (
            <li key={lIdx}>{renderInlineTokens(line.slice(2))}</li>
          ))}
        </ul>
      );
    }
    return (
      <p key={bIdx} className="my-2 text-[13.5px] leading-[1.65] text-stone-800">
        {lines.map((line, lIdx) => (
          <span key={lIdx}>
            {lIdx > 0 ? <br /> : null}
            {renderInlineTokens(line)}
          </span>
        ))}
      </p>
    );
  });
}

export function RfpProposalWorkspace({
  initialRfp,
  initialSections,
  initialReadiness,
  initialSubmittedPdf,
}: RfpProposalWorkspaceProps) {
  const router = useRouter();
  const [rfp, setRfp] = useState<RfpDetail>(initialRfp);
  const [sections, setSections] = useState<ProposalSectionRecord[]>(initialSections);
  const [readiness, setReadiness] = useState<ExportReadiness>(initialReadiness);
  const [submittedPdf, setSubmittedPdf] = useState<SubmittedPdfMeta | null>(
    initialSubmittedPdf,
  );
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [tab, setTab] = useState<WorkspaceTab>("proposal");
  const [proposalView, setProposalView] = useState<"pdf" | "preview" | "edit">(
    initialSubmittedPdf ? "pdf" : "preview",
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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

  async function handleGenerateDraft() {
    setMenuOpen(false);
    setGenerating(true);
    setBanner(null);
    setTab("proposal");
    setProposalView("preview");
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/draft`, { method: "POST" });
      const data = (await res.json()) as {
        sections?: ProposalSectionRecord[];
        readiness?: ExportReadiness;
        usedLlm?: boolean;
        warning?: string | null;
        error?: string;
      };
      if (!res.ok || !data.sections || !data.readiness) {
        throw new Error(data.error ?? "Draft generation failed");
      }
      setSections(data.sections);
      setReadiness(data.readiness);
      setActiveSectionId(data.sections[0]?.id ?? null);
      setDraftBodies(
        Object.fromEntries(data.sections.map((s) => [s.id, s.bodyMarkdown])),
      );
      setBanner({
        tone: data.warning ? "warn" : "ok",
        text: data.warning
          ? data.warning
          : data.usedLlm
            ? `Drafted ${data.sections.length} fact-guarded section(s).`
            : `Drafted ${data.sections.length} grounded template section(s).`,
      });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Draft generation failed",
      });
    } finally {
      setGenerating(false);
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
        error?: string;
      };
      if (!res.ok || !data.file) {
        throw new Error(data.error ?? "PDF upload failed");
      }
      setSubmittedPdf(data.file);
      setTab("proposal");
      setProposalView("pdf");
      setBanner({ tone: "ok", text: `Uploaded "${data.file.filename}".` });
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
        readiness?: ExportReadiness;
        error?: string;
      };
      if (!res.ok || !data.section || !data.readiness) {
        throw new Error(data.error ?? "Could not save section");
      }
      setSections((prev) =>
        prev.map((s) => (s.id === sectionId ? data.section! : s)),
      );
      setReadiness(data.readiness);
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

  async function handleDeleteSection(sectionId: string) {
    const res = await fetch(`/api/rfps/${rfp.id}/sections/${sectionId}`, {
      method: "DELETE",
    });
    if (!res.ok) return;
    const data = (await res.json()) as { readiness: ExportReadiness };
    setSections((prev) => {
      const next = prev.filter((s) => s.id !== sectionId);
      if (activeSectionId === sectionId) setActiveSectionId(next[0]?.id ?? null);
      return next;
    });
    setReadiness(data.readiness);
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

  async function sendComposer(promptOverride?: string, modeOverride?: "ask" | "change") {
    const prompt = (promptOverride ?? composerInput).trim();
    const mode = modeOverride ?? composerMode;
    if (!prompt || composerSending) return;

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
        readiness?: ExportReadiness;
        error?: string;
      };
      if (!res.ok || !data.answer) {
        throw new Error(data.error ?? "Assistant request failed");
      }
      if (data.mode === "change" && data.section && data.readiness) {
        setSections((prev) =>
          prev.map((s) => (s.id === data.section!.id ? data.section! : s)),
        );
        setDraftBodies((prev) => ({
          ...prev,
          [data.section!.id]: data.section!.bodyMarkdown,
        }));
        setReadiness(data.readiness);
        setTab("proposal");
      }
      setAssistantReply({ mode, prompt, answer: data.answer });
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Assistant request failed",
      });
    } finally {
      setComposerSending(false);
    }
  }

  const fitVerdict = (() => {
    if (rfp.requirementsTotal === 0) return "Not matched";
    const ratio = rfp.requirementsCovered / rfp.requirementsTotal;
    if (ratio >= 0.7) return "Strong fit";
    const hasPartial = rfp.requirements.some((r) => r.matchStatus === "partial");
    if (ratio >= 0.3 || hasPartial) return "Partial fit";
    return "Needs review";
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
    <div className="flex min-h-screen flex-col bg-[var(--bg-surface)]">
      {/* Dossier single-row top header bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-card)]/95 px-5 py-3 backdrop-blur">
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
          <div className="relative inline-flex items-center">
            <span
              className={`pointer-events-none absolute left-2.5 size-1.5 rounded-full ${RFP_STAGE_META[rfp.stage].dotClass}`}
            />
            <select
              aria-label="Stage"
              value={rfp.stage}
              onChange={(e) => void handleStageChange(e.target.value as RfpStage)}
              className="h-9 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] pr-3 pl-5 text-[13px] font-medium text-[var(--ink)] outline-none hover:bg-[var(--hover)]"
            >
              {RFP_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {RFP_STAGE_META[stage].label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={generating}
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
                Markdown (.md)
              </a>
              <a
                href={`/api/rfps/${rfp.id}/export?format=pdf-html`}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / PDF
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

      {/* Main body: vertical Fit Rail + calm centered canvas */}
      <div className="flex min-h-0 flex-1">
        {/* Left vertical Fit Rail (collapsed strip or expanded Dossier panel) */}
        <aside
          aria-label="Requirement fit rail"
          className="hidden shrink-0 border-r border-[var(--line)] bg-[var(--bg-sidebar)]/60 sm:flex"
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
            <div className="flex w-[336px] flex-col bg-[var(--bg-surface)] px-6 py-6">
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
                  onClick={() => setFitPanelOpen(false)}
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
                    No requirements extracted yet. Use ··· → Re-extract from link or add one below.
                  </p>
                ) : (
                  <ul className="space-y-5">
                    {rfp.requirements.map((req) => {
                      const expanded = expandedReqId === req.id;
                      return (
                        <li key={req.id}>
                          <button
                            type="button"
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
                                {req.text}
                              </p>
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
        <div className="flex min-w-0 flex-1 flex-col">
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
                            onClick={() => setProposalView("pdf")}
                            className="rounded-[5px] bg-[var(--selected)] px-2.5 py-1 font-medium text-[var(--ink)]"
                          >
                            Submitted PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => setProposalView("preview")}
                            className="rounded-[5px] px-2.5 py-1 font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                          >
                            AI Draft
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
                      disabled={generating}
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
                  {/* Dossier-style slim document toolbar above the white paper sheet */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                    <div className="flex flex-wrap items-center gap-3 text-[13px]">
                      <span className="font-semibold text-[var(--ink)]">
                        Tailored proposal
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Proposal view"
                        className="inline-flex rounded-[7px] border border-[var(--line)] bg-[var(--bg-card)] p-0.5 text-xs"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={proposalView === "preview"}
                          onClick={() => setProposalView("preview")}
                          className={`rounded-[5px] px-2.5 py-1 font-medium transition-colors ${
                            proposalView === "preview"
                              ? "bg-[var(--selected)] text-[var(--ink)]"
                              : "text-[var(--muted)] hover:text-[var(--ink)]"
                          }`}
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={proposalView === "edit"}
                          onClick={() => setProposalView("edit")}
                          className={`rounded-[5px] px-2.5 py-1 font-medium transition-colors ${
                            proposalView === "edit"
                              ? "bg-[var(--selected)] text-[var(--ink)]"
                              : "text-[var(--muted)] hover:text-[var(--ink)]"
                          }`}
                        >
                          Edit
                        </button>
                      </div>
                      {readiness.ready ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Ready
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {readiness.totalGaps} GAP
                          {readiness.unknownCitations.length > 0
                            ? ` · ${readiness.unknownCitations.length} unknown`
                            : ""}
                        </span>
                      )}
                    </div>

                    <a
                      href={`/api/rfps/${rfp.id}/export?format=pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-xs font-medium text-[var(--ink)] shadow-xs transition-colors hover:bg-[var(--hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </a>
                  </div>

                  {proposalView === "preview" ? (
                    <div className="mx-auto max-w-[780px] rounded-md border border-stone-200/80 bg-white px-10 py-11 text-stone-900 shadow-[0_1px_3px_rgba(0,0,0,0.05),0_10px_28px_rgba(0,0,0,0.05)] sm:px-14 sm:py-12">
                      {/* Crisp cover header */}
                      <header className="border-b-2 border-stone-900 pb-5">
                        <p className="text-[11px] font-semibold tracking-[0.08em] text-teal-700 uppercase">
                          Proposal Draft
                        </p>
                        <h2 className="mt-1.5 font-serif text-[26px] font-semibold leading-tight tracking-tight text-stone-900">
                          {rfp.title}
                        </h2>
                        <p className="mt-2 text-xs text-stone-500">
                          {[
                            rfp.issuer || "Issuer TBD",
                            rfp.region,
                            rfp.dueDate ? `Bid due ${rfp.dueDate}` : null,
                            `Coverage ${rfp.requirementsCovered}/${rfp.requirementsTotal}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </header>

                      {/* Typeset sections */}
                      <div className="mt-7 space-y-6">
                        {sections.map((section) => {
                          const selected = activeSection?.id === section.id;
                          return (
                            <section
                              key={section.id}
                              onClick={() => setActiveSectionId(section.id)}
                              className={`cursor-pointer rounded-md px-2 py-1.5 -mx-2 transition-colors ${
                                selected
                                  ? "bg-stone-50/90 ring-1 ring-stone-200"
                                  : "hover:bg-stone-50/60"
                              }`}
                              title="Click to target this section in Change mode"
                            >
                              <h3 className="border-b border-stone-200 pb-1 text-[13.5px] font-bold tracking-tight text-teal-800">
                                {section.title}
                              </h3>
                              <div className="mt-2">
                                {renderProposalBodyNodes(section.bodyMarkdown)}
                              </div>
                            </section>
                          );
                        })}
                      </div>

                      {/* Requirements Matrix summary inside the live PDF preview */}
                      {rfp.requirements.length > 0 ? (
                        <section className="mt-9 border-t border-stone-200 pt-6">
                          <h3 className="text-[13.5px] font-bold tracking-tight text-teal-800">
                            Requirements Matrix
                          </h3>
                          <table className="mt-3 w-full border-collapse text-left text-[11.5px]">
                            <thead>
                              <tr className="border-b border-stone-300 text-stone-500">
                                <th className="py-1.5 pr-3 font-semibold">Ref</th>
                                <th className="py-1.5 pr-3 font-semibold">Requirement</th>
                                <th className="py-1.5 pr-3 font-semibold">Status</th>
                                <th className="py-1.5 font-semibold">Evidence</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                              {rfp.requirements.map((req) => (
                                <tr key={req.id}>
                                  <td className="py-2 pr-3 font-mono text-[10.5px] text-stone-500">
                                    {req.refCode}
                                  </td>
                                  <td className="py-2 pr-3 text-stone-800">
                                    {req.text}
                                  </td>
                                  <td className="py-2 pr-3 whitespace-nowrap text-stone-600">
                                    {MATCH_LABELS[req.matchStatus]}
                                  </td>
                                  <td className="py-2 font-mono text-[10.5px] text-stone-500">
                                    {req.matchedFactCodes.join(", ") || "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </section>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {sections.map((section) => {
                    const selected = activeSection?.id === section.id;
                    return (
                      <article
                        key={section.id}
                        onClick={() => setActiveSectionId(section.id)}
                        className={`space-y-3 rounded-xl border bg-[var(--bg-card)] p-5 transition-colors ${
                          selected
                            ? "border-[var(--primary)]/40 shadow-xs"
                            : "border-[var(--line)]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1.5">
                            <h2 className="text-[15px] font-semibold text-[var(--ink)]">
                              {section.title}
                            </h2>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {section.citedFactCodes.map((code) => (
                                <code
                                  key={code}
                                  className="rounded bg-[var(--selected)] px-1.5 py-0.5 font-mono font-semibold text-[var(--ink)]"
                                >
                                  {code}
                                </code>
                              ))}
                              {section.gapCount > 0 ? (
                                <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                                  {section.gapCount} GAP
                                </span>
                              ) : null}
                              {section.unknownCodes.length > 0 ? (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  Unknown: {section.unknownCodes.join(", ")}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              disabled={savingId === section.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSaveSection(section.id);
                              }}
                              className="rounded-[7px] border border-[var(--line-strong)] px-3 py-1 text-xs font-medium hover:bg-[var(--hover)] disabled:opacity-60"
                            >
                              {savingId === section.id ? "Saving…" : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteSection(section.id);
                              }}
                              className="rounded p-1 text-[var(--muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                              aria-label={`Delete ${section.title}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <textarea
                          rows={6}
                          value={draftBodies[section.id] ?? ""}
                          onChange={(e) =>
                            setDraftBodies((prev) => ({
                              ...prev,
                              [section.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-3.5 py-3 text-[13.5px] leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
                        />
                      </article>
                    );
                  })}
                    </div>
                  )}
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                  <span className="rounded bg-[var(--selected)] px-2 py-0.5 font-medium text-[var(--ink)]">
                    {rfp.fetchStatus}
                  </span>
                  {rfp.fetchNote ? <span>{rfp.fetchNote}</span> : null}
                </div>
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

          <div className="rounded-2xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-3 shadow-lg">
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={composerSending}
                    onClick={() => void sendComposer(q, "ask")}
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
                type="text"
                value={composerInput}
                onChange={(e) => setComposerInput(e.target.value)}
                placeholder={
                  composerMode === "change" && activeSection
                    ? `Rewrite "${activeSection.title.slice(0, 42)}"…`
                    : "Ask about this RFP, or how you fit it"
                }
                className="h-8 flex-1 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
              />
              <button
                type="submit"
                disabled={composerSending || !composerInput.trim()}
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
