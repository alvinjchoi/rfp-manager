"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Printer,
  Sparkles,
  Trash2,
} from "lucide-react";
import { MATCH_STATUSES, RFP_STAGES, type MatchStatus, type RfpStage } from "@/db/schema";
import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { ExportReadiness } from "@/lib/export/proposal";
import { RFP_STAGE_META, type RfpDetail } from "@/lib/rfps/types";

interface RfpProposalWorkspaceProps {
  initialRfp: RfpDetail;
  initialSections: ProposalSectionRecord[];
  initialReadiness: ExportReadiness;
}

const MATCH_LABELS: Record<MatchStatus, string> = {
  unreviewed: "Unreviewed",
  covered: "Covered",
  partial: "Partial",
  gap: "Gap",
  unverified: "Unverified",
  pass: "Pass",
  fail: "Fail",
};

export function RfpProposalWorkspace({
  initialRfp,
  initialSections,
  initialReadiness,
}: RfpProposalWorkspaceProps) {
  const router = useRouter();
  const [rfp, setRfp] = useState<RfpDetail>(initialRfp);
  const [sections, setSections] = useState<ProposalSectionRecord[]>(initialSections);
  const [readiness, setReadiness] = useState<ExportReadiness>(initialReadiness);
  const [tab, setTab] = useState<"draft" | "requirements">("draft");

  const [generating, setGenerating] = useState(false);
  const [reextracting, setReextracting] = useState(false);
  const [rescoring, setRescoring] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [draftBodies, setDraftBodies] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialSections.map((s) => [s.id, s.bodyMarkdown])),
  );
  const [newReqText, setNewReqText] = useState("");

  async function refreshRfp() {
    const res = await fetch(`/api/rfps/${rfp.id}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { rfp: RfpDetail };
      setRfp(data.rfp);
      router.refresh();
    }
  }

  async function handleGenerateDraft() {
    setGenerating(true);
    setBanner(null);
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
      setDraftBodies(
        Object.fromEntries(data.sections.map((s) => [s.id, s.bodyMarkdown])),
      );
      setBanner({
        tone: data.warning ? "warn" : "ok",
        text: data.warning
          ? data.warning
          : data.usedLlm
            ? `Drafted ${data.sections.length} fact-guarded section(s) with LLM.`
            : `Drafted ${data.sections.length} grounded template section(s) from Master Profile facts.`,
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
    setSections((prev) => prev.filter((s) => s.id !== sectionId));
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

  async function handleReextract() {
    setReextracting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/rfps/${rfp.id}/reextract?refetch=1`, {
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
            : `Re-extracted metadata${data.rfp.dueDate ? ` (due ${data.rfp.dueDate})` : ""}.`,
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

  return (
    <div className="max-w-5xl space-y-6">
      <div className="space-y-3">
        <Link
          href={`/rfps?stage=${rfp.stage}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {RFP_STAGE_META[rfp.stage].label}
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={rfp.stage}
                onChange={(e) => void handleStageChange(e.target.value as RfpStage)}
                className="rounded-full border border-[var(--line-strong)] bg-[var(--bg-card)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)]"
              >
                {RFP_STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    {RFP_STAGE_META[stage].label}
                  </option>
                ))}
              </select>
              <span className="text-xs text-[var(--muted)]">
                {[rfp.issuer, rfp.region, rfp.dueDate ? `Due ${rfp.dueDate}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {rfp.sourceUrl ? (
                <a
                  href={rfp.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  Source <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
            <h1 className="font-serif text-[28px] font-medium leading-tight tracking-tight">
              {rfp.title}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {rfp.sourceUrl ? (
              <button
                type="button"
                disabled={reextracting}
                onClick={() => void handleReextract()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--hover)] disabled:opacity-60"
              >
                {reextracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {reextracting ? "Extracting…" : "Re-extract"}
              </button>
            ) : null}
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateDraft()}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-[8px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {generating
                ? "Drafting…"
                : sections.length > 0
                  ? "Regenerate Draft"
                  : "Generate Draft"}
            </button>
          </div>
        </div>
      </div>

      {/* Export bar + pre-export readiness gate */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] px-4 py-3">
        <div className="flex items-center gap-2 text-xs">
          {sections.length === 0 ? (
            <span className="text-[var(--muted)]">
              Generate a fact-guarded draft to check export readiness.
            </span>
          ) : readiness.ready ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              Ready to export (0 gaps, 0 unknown citations)
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {readiness.totalGaps} [GAP] marker(s)
              {readiness.unknownCitations.length > 0
                ? ` · Unknown citations: ${readiness.unknownCitations.join(", ")}`
                : ""}
              {readiness.unverifiedCitations.length > 0
                ? ` · Unverified: ${readiness.unverifiedCitations.join(", ")}`
                : ""}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/rfps/${rfp.id}/export?format=md`}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            Markdown
          </a>
          <a
            href={`/api/rfps/${rfp.id}/export?format=pdf-html`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </a>
          <a
            href={`/api/rfps/${rfp.id}/export?format=matrix-csv`}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Matrix CSV
          </a>
          <a
            href={`/api/rfps/${rfp.id}/export?format=matrix-md`}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            Matrix MD
          </a>
        </div>
      </div>

      {banner ? (
        <div
          className={`rounded-lg border px-3.5 py-2 text-sm ${
            banner.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
              : banner.tone === "warn"
                ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
                : "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-[var(--line)] pb-2">
        <button
          type="button"
          onClick={() => setTab("draft")}
          className={`rounded-[7px] px-3 py-1.5 text-sm font-medium ${
            tab === "draft"
              ? "bg-[var(--selected)] text-[var(--ink)]"
              : "text-[var(--muted)] hover:text-[var(--ink)]"
          }`}
        >
          Draft sections ({sections.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("requirements")}
          className={`rounded-[7px] px-3 py-1.5 text-sm font-medium ${
            tab === "requirements"
              ? "bg-[var(--selected)] text-[var(--ink)]"
              : "text-[var(--muted)] hover:text-[var(--ink)]"
          }`}
        >
          Requirements ({rfp.requirementsCovered}/{rfp.requirementsTotal})
        </button>
      </div>

      {tab === "draft" ? (
        sections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--bg-card)] p-10 text-center">
            <p className="text-sm font-medium">No draft sections yet.</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Click <strong>Generate Draft</strong> to produce an executive summary
              and requirement responses grounded strictly in your Master Profile.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {sections.map((section) => (
              <article
                key={section.id}
                className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold">{section.title}</h2>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {section.citedFactCodes.map((code) => (
                        <code
                          key={code}
                          className="rounded bg-[var(--selected)] px-1.5 py-0.5 font-mono font-semibold text-[var(--ink)]"
                        >
                          [{code}]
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
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingId === section.id}
                      onClick={() => void handleSaveSection(section.id)}
                      className="rounded-[7px] border border-[var(--line-strong)] px-3 py-1 text-xs font-medium hover:bg-[var(--hover)] disabled:opacity-60"
                    >
                      {savingId === section.id ? "Saving…" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSection(section.id)}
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
                  className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2.5 font-mono text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
                />
              </article>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              disabled={rescoring || rfp.requirements.length === 0}
              onClick={() => void handleRescore()}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--hover)] disabled:opacity-60"
            >
              {rescoring ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Check again
            </button>
          </div>

          <ul className="space-y-2">
            {rfp.requirements.map((req) => (
              <li
                key={req.id}
                className="rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-4 text-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <span className="font-mono text-xs font-semibold text-[var(--muted)]">
                      {req.refCode}
                    </span>
                    <p>{req.text}</p>
                    {req.matchedFactCodes.length > 0 || req.matchNote ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-[var(--muted)]">
                        {req.matchedFactCodes.map((code) => (
                          <code
                            key={code}
                            className="rounded bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink)]"
                          >
                            {code}
                          </code>
                        ))}
                        {req.matchNote ? <span>{req.matchNote}</span> : null}
                      </div>
                    ) : null}
                  </div>
                  <select
                    value={req.matchStatus}
                    onChange={(e) =>
                      void handleReqStatus(req.id, e.target.value as MatchStatus)
                    }
                    className="shrink-0 rounded border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
                  >
                    {MATCH_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {MATCH_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            ))}
          </ul>

          <form
            onSubmit={(e) => void handleAddRequirement(e)}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newReqText}
              onChange={(e) => setNewReqText(e.target.value)}
              placeholder="Add requirement or eligibility gate…"
              className="h-9 flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-sm"
            />
            <button
              type="submit"
              disabled={!newReqText.trim()}
              className="h-9 rounded-[8px] bg-[var(--primary)] px-4 text-sm font-medium text-[var(--on-primary)] disabled:opacity-60"
            >
              Add
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
