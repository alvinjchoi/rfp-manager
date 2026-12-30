"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  MATCH_STATUSES,
  RFP_PRIORITIES,
  RFP_STAGES,
  type MatchStatus,
  type RfpPriority,
  type RfpStage,
} from "@/db/schema";
import {
  RFP_STAGE_META,
  type RfpDetail,
  type RfpListItem,
  type RfpStageCounts,
} from "@/lib/rfps/types";

interface RfpsWorkspaceProps {
  initialRfps: RfpListItem[];
  initialCounts: RfpStageCounts;
  initialStage: RfpStage | null;
  openNewModal?: boolean;
}

function getHostname(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function getShortNextStepLabel(item: RfpListItem): string {
  const custom = item.nextAction?.trim();
  if (custom && custom.length <= 16 && custom.split(/\s+/).length <= 3) {
    return custom;
  }
  switch (item.stage) {
    case "drafting":
      return "Finish draft";
    case "review":
      return item.docsReady ? "Mark as sent" : "Review draft";
    case "submitted":
      return "Track status";
    case "won":
      return "Kick off";
    case "lost":
      return "View notes";
    case "go_no_go":
      return item.requirementsTotal > 0 ? "Make call" : "Check link";
    case "intake":
    default:
      return item.requirementsTotal > 0 ? "Review fit" : "Check link";
  }
}

function MatchRing({ covered, total }: { covered: number; total: number }) {
  if (total === 0) {
    return (
      <span className="inline-block max-w-[4.5rem] text-xs leading-tight text-[var(--muted)]">
        Not matched
      </span>
    );
  }
  const ratio = Math.min(1, Math.max(0, covered / total));
  const r = 6;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - ratio);

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--ink)]">
      <svg className="size-3.5 -rotate-90" viewBox="0 0 16 16" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="opacity-15"
        />
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span>
        {covered}/{total}
      </span>
    </span>
  );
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

export function RfpsWorkspace({
  initialRfps,
  initialCounts,
  initialStage,
  openNewModal = false,
}: RfpsWorkspaceProps) {
  const router = useRouter();
  const [rfps, setRfps] = useState<RfpListItem[]>(initialRfps);
  const [counts, setCounts] = useState<RfpStageCounts>(initialCounts);
  const [view, setView] = useState<"list" | "board">("list");
  const [search, setSearch] = useState("");

  const [quickUrl, setQuickUrl] = useState("");
  const [addingQuick, setAddingQuick] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const [newModalOpen, setNewModalOpen] = useState(openNewModal);
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [newStage, setNewStage] = useState<RfpStage>(initialStage ?? "drafting");
  const [newTitle, setNewTitle] = useState("");
  const [newRegion, setNewRegion] = useState("");
  const [newSupportingUrl, setNewSupportingUrl] = useState("");
  const [newPriority, setNewPriority] = useState<RfpPriority | "">("");
  const [submittingModal, setSubmittingModal] = useState(false);

  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<RfpDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSaving, setDetailSaving] = useState(false);
  const [detailForm, setDetailForm] = useState<{
    title: string;
    issuer: string;
    region: string;
    stage: RfpStage;
    priority: RfpPriority | "";
    dueDate: string;
    qaDeadline: string;
    sourceUrl: string;
    supportingUrl: string;
    summary: string;
    nextAction: string;
    docsReady: boolean;
  } | null>(null);
  const [newReqText, setNewReqText] = useState("");
  const [addingReq, setAddingReq] = useState(false);
  const [rescoring, setRescoring] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpenId) return;
    function onDocClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpenId(null);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpenId]);

  const reloadList = useCallback(async () => {
    const params = new URLSearchParams();
    if (initialStage) params.set("stage", initialStage);
    const res = await fetch(`/api/rfps?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      rfps: RfpListItem[];
      counts: RfpStageCounts;
    };
    setRfps(data.rfps);
    setCounts(data.counts);
    router.refresh();
  }, [initialStage, router]);

  const filteredRfps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rfps;
    return rfps.filter((item) =>
      [item.title, item.issuer, item.region, item.sourceUrl, item.summary]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [rfps, search]);

  async function handleQuickAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = quickUrl.trim();
    if (!url) return;

    setAddingQuick(true);
    setBanner(null);
    try {
      const res = await fetch("/api/rfps/from-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url,
          stage: initialStage ?? "drafting",
        }),
      });
      const data = (await res.json()) as {
        rfp?: RfpDetail;
        usedLlm?: boolean;
        error?: string;
        issues?: Array<{ message: string }>;
      };
      if (!res.ok || !data.rfp) {
        throw new Error(
          data.issues?.[0]?.message ?? data.error ?? "Could not add link",
        );
      }

      setQuickUrl("");
      const statusSuffix =
        data.rfp.fetchStatus === "ok"
          ? data.usedLlm
            ? "Extracted with LLM."
            : "Metadata fetched from page."
          : "Saved as draft for tracking.";
      setBanner({
        tone: "ok",
        text: `Added "${data.rfp.title}". ${statusSuffix}`,
      });
      await reloadList();
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not add link",
      });
    } finally {
      setAddingQuick(false);
    }
  }

  async function handleModalSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const urls = bulkUrlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (urls.length === 0) return;

    setSubmittingModal(true);
    setBanner(null);
    try {
      if (urls.length === 1) {
        const res = await fetch("/api/rfps/from-url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            url: urls[0],
            stage: newStage,
            ...(newTitle.trim() ? { title: newTitle.trim() } : {}),
            ...(newRegion.trim() ? { region: newRegion.trim() } : {}),
            ...(newSupportingUrl.trim()
              ? { supportingUrl: newSupportingUrl.trim() }
              : {}),
            ...(newPriority ? { priority: newPriority } : {}),
          }),
        });
        const data = (await res.json()) as {
          rfp?: RfpDetail;
          error?: string;
          issues?: Array<{ message: string }>;
        };
        if (!res.ok || !data.rfp) {
          throw new Error(
            data.issues?.[0]?.message ?? data.error ?? "Could not add link",
          );
        }
        setBanner({
          tone: "ok",
          text: `Added "${data.rfp.title}" to ${RFP_STAGE_META[data.rfp.stage].label}.`,
        });
      } else {
        const res = await fetch("/api/rfps/from-url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ urls, stage: newStage }),
        });
        const data = (await res.json()) as {
          results?: Array<{ ok: boolean }>;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? "Bulk import failed");
        const okCount = (data.results ?? []).filter((r) => r.ok).length;
        const failCount = (data.results ?? []).length - okCount;
        setBanner({
          tone: okCount > 0 ? "ok" : "error",
          text: `Imported ${okCount} link(s)${failCount > 0 ? ` (${failCount} failed)` : ""}.`,
        });
      }

      setBulkUrlsText("");
      setNewTitle("");
      setNewRegion("");
      setNewSupportingUrl("");
      setNewPriority("");
      setNewModalOpen(false);
      await reloadList();
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not add link(s)",
      });
    } finally {
      setSubmittingModal(false);
    }
  }

  async function openDetail(id: string) {
    setMenuOpenId(null);
    setDetailLoading(true);
    setConfirmDeleteId(null);
    try {
      const res = await fetch(`/api/rfps/${id}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { rfp: RfpDetail };
      setSelectedDetail(data.rfp);
      setDetailForm({
        title: data.rfp.title,
        issuer: data.rfp.issuer ?? "",
        region: data.rfp.region ?? "",
        stage: data.rfp.stage,
        priority: data.rfp.priority ?? "",
        dueDate: data.rfp.dueDate ?? "",
        qaDeadline: data.rfp.qaDeadline ?? "",
        sourceUrl: data.rfp.sourceUrl ?? "",
        supportingUrl: data.rfp.supportingUrl ?? "",
        summary: data.rfp.summary ?? "",
        nextAction: data.rfp.nextAction ?? "",
        docsReady: data.rfp.docsReady,
      });
    } finally {
      setDetailLoading(false);
    }
  }

  async function saveDetail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDetail || !detailForm) return;
    setDetailSaving(true);
    try {
      const res = await fetch(`/api/rfps/${selectedDetail.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: detailForm.title,
          issuer: detailForm.issuer.trim() || null,
          region: detailForm.region.trim() || null,
          stage: detailForm.stage,
          priority: detailForm.priority || null,
          dueDate: detailForm.dueDate.trim() || null,
          qaDeadline: detailForm.qaDeadline.trim() || null,
          sourceUrl: detailForm.sourceUrl.trim() || null,
          supportingUrl: detailForm.supportingUrl.trim() || null,
          summary: detailForm.summary.trim() || null,
          nextAction: detailForm.nextAction.trim() || null,
          docsReady: detailForm.docsReady,
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Save failed");
      }
      const data = (await res.json()) as { rfp: RfpDetail };
      setSelectedDetail(data.rfp);
      setBanner({ tone: "ok", text: `Saved "${data.rfp.title}".` });
      await reloadList();
    } catch (error) {
      setBanner({
        tone: "error",
        text: error instanceof Error ? error.message : "Save failed",
      });
    } finally {
      setDetailSaving(false);
    }
  }

  async function handleAddRequirement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDetail || !newReqText.trim()) return;
    setAddingReq(true);
    try {
      const res = await fetch(`/api/rfps/${selectedDetail.id}/requirements`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: newReqText.trim() }),
      });
      if (!res.ok) return;
      setNewReqText("");
      await openDetail(selectedDetail.id);
      await reloadList();
    } finally {
      setAddingReq(false);
    }
  }

  async function handleRequirementStatus(reqId: string, matchStatus: MatchStatus) {
    if (!selectedDetail) return;
    const res = await fetch(
      `/api/rfps/${selectedDetail.id}/requirements/${reqId}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ matchStatus }),
      },
    );
    if (!res.ok) return;
    await openDetail(selectedDetail.id);
    await reloadList();
  }

  async function handleRescore() {
    if (!selectedDetail) return;
    setRescoring(true);
    try {
      const res = await fetch(`/api/rfps/${selectedDetail.id}/rescore`, {
        method: "POST",
      });
      if (!res.ok) return;
      await openDetail(selectedDetail.id);
      await reloadList();
    } finally {
      setRescoring(false);
    }
  }

  async function moveStage(id: string, stage: RfpStage) {
    setMenuOpenId(null);
    const res = await fetch(`/api/rfps/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        stage,
        nextAction: RFP_STAGE_META[stage].defaultAction,
      }),
    });
    if (res.ok) {
      await reloadList();
    }
  }

  async function handleDelete(id: string) {
    setMenuOpenId(null);
    const res = await fetch(`/api/rfps/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (selectedDetail?.id === id) {
        setSelectedDetail(null);
        setDetailForm(null);
      }
      setConfirmDeleteId(null);
      await reloadList();
    }
  }

  const heading = initialStage
    ? RFP_STAGE_META[initialStage].label
    : "Opportunities";
  const activeCount = initialStage
    ? counts.byStage[initialStage]
    : counts.total;

  return (
    <div className="max-w-6xl space-y-5">
      {/* Header matching Dossier screenshot */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <Briefcase className="h-5 w-5 text-[var(--muted)]" />
            {initialStage ? (
              <span
                className={`size-2 rounded-full ${RFP_STAGE_META[initialStage].dotClass}`}
              />
            ) : null}
            <h1 className="font-serif text-[32px] font-medium leading-tight tracking-tight">
              {heading}
            </h1>
          </div>
          <p className="text-sm text-[var(--muted)]">
            {activeCount} {activeCount === 1 ? "opportunity" : "opportunities"}.
          </p>
        </div>

        {/* Board | List segmented toggle */}
        <div
          role="radiogroup"
          aria-label="View"
          className="inline-flex rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] p-0.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={view === "board"}
            onClick={() => setView("board")}
            className={`rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors ${
              view === "board"
                ? "bg-[var(--selected)] text-[var(--ink)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            Board
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={view === "list"}
            onClick={() => setView("list")}
            className={`rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors ${
              view === "list"
                ? "bg-[var(--selected)] text-[var(--ink)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            List
          </button>
        </div>
      </div>

      {/* Inline Paste-Link-to-Draft bar */}
      <form
        onSubmit={(event) => void handleQuickAdd(event)}
        className="flex flex-col gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-2.5 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="url"
            value={quickUrl}
            onChange={(event) => setQuickUrl(event.target.value)}
            placeholder="Paste an RFP link to add straight to Draft (e.g. https://...)"
            className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] pr-3 pl-9 text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--line-strong)]"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={addingQuick || !quickUrl.trim()}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-60"
          >
            {addingQuick ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {addingQuick ? "Adding…" : "Add draft"}
          </button>
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="inline-flex h-9 shrink-0 items-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
          >
            Bulk / details
          </button>
        </div>
      </form>

      {banner ? (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-sm ${
            banner.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
              : "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.tone === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : null}
            {banner.text}
          </span>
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

      {/* Dossier filter row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search issuer or title"
              className="h-9 w-56 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] pr-3 pl-8 text-[13.5px] text-[var(--ink)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--primary)]"
            />
          </div>

          <nav aria-label="Stages" className="flex flex-wrap gap-1.5">
            <Link
              href="/rfps"
              className={`flex h-9 items-center gap-1.5 rounded-[8px] border px-3 text-[13.5px] transition-colors ${
                !initialStage
                  ? "border-[var(--primary)] bg-[var(--selected)] font-medium text-[var(--ink)]"
                  : "border-[var(--line-strong)] bg-[var(--bg-card)] text-[var(--ink)] hover:bg-[var(--hover)]"
              }`}
            >
              <span>All</span>
              <span className="text-xs tabular-nums text-[var(--muted)]">
                {counts.total}
              </span>
            </Link>
            {RFP_STAGES.map((stage) => {
              const active = initialStage === stage;
              return (
                <Link
                  key={stage}
                  href={`/rfps?stage=${stage}`}
                  className={`flex h-9 items-center gap-1.5 rounded-[8px] border px-3 text-[13.5px] transition-colors ${
                    active
                      ? "border-[var(--primary)] bg-[var(--selected)] font-medium text-[var(--ink)]"
                      : "border-[var(--line-strong)] bg-[var(--bg-card)] text-[var(--ink)] hover:bg-[var(--hover)]"
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${RFP_STAGE_META[stage].dotClass}`}
                  />
                  <span>{RFP_STAGE_META[stage].label}</span>
                  <span className="text-xs tabular-nums text-[var(--muted)]">
                    {counts.byStage[stage]}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>

        <span className="hidden text-xs text-[var(--muted)] lg:inline">
          Click a row to open it
        </span>
      </div>

      {/* Main Content: List or Board */}
      {filteredRfps.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--bg-card)] p-12 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">
            {search.trim()
              ? "No matching opportunities."
              : `No opportunities in ${heading.toLowerCase()} yet.`}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Paste any RFP link above to create a draft row right away.
          </p>
        </div>
      ) : view === "list" ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--bg-card)]">
          <table className="w-full min-w-[760px] table-fixed border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--line)] text-xs font-medium text-[var(--muted)]">
                <th className="px-5 py-3 font-medium">Opportunity</th>
                <th className="w-28 px-3 py-3 font-medium whitespace-nowrap">Bid due</th>
                <th className="w-28 px-3 py-3 font-medium">Match</th>
                <th className="w-36 px-3 py-3 font-medium">Docs ready</th>
                <th className="w-36 px-3 py-3 font-medium">Next step</th>
                <th className="w-11 px-2 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filteredRfps.map((item) => {
                const host = getHostname(item.sourceUrl);
                const subtitleParts = [item.issuer, item.region].filter(Boolean);
                const subtitle =
                  subtitleParts.length > 0
                    ? subtitleParts.join(" · ")
                    : host || "No source metadata";
                const docsText = item.docsReady
                  ? "Ready"
                  : item.requirementsTotal === 0
                    ? "None, tracking only"
                    : "Not yet";
                const actionLabel = getShortNextStepLabel(item);

                return (
                  <tr
                    key={item.id}
                    onClick={() => router.push(`/rfps/${item.id}`)}
                    className="cursor-pointer transition-colors hover:bg-[var(--hover)]"
                  >
                    <td className="px-5 py-4">
                      <div className="min-w-0">
                        <p className="truncate text-[14.5px] font-semibold text-[var(--ink)]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                          {subtitle}
                        </p>
                      </div>
                    </td>
                    <td className="px-3 py-4 text-sm whitespace-nowrap tabular-nums text-[var(--muted)]">
                      {item.dueDate || "–"}
                    </td>
                    <td className="px-3 py-4">
                      <MatchRing
                        covered={item.requirementsCovered}
                        total={item.requirementsTotal}
                      />
                    </td>
                    <td className="px-3 py-4 text-xs text-[var(--muted)]">
                      {docsText}
                    </td>
                    <td className="px-3 py-4">
                      <Link
                        href={`/rfps/${item.id}`}
                        title={item.nextAction ?? undefined}
                        onClick={(event) => event.stopPropagation()}
                        className="inline-block whitespace-nowrap rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        {actionLabel}
                      </Link>
                    </td>
                    <td
                      className="relative px-3 py-4 text-right"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setMenuOpenId((prev) =>
                            prev === item.id ? null : item.id,
                          )
                        }
                        className="grid size-7 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                        aria-label={`Actions for ${item.title}`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>

                      {menuOpenId === item.id ? (
                        <div
                          ref={menuRef}
                          className="absolute top-12 right-3 z-20 w-44 rounded-lg border border-[var(--line-strong)] bg-[var(--bg-card)] p-1 text-left shadow-lg"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              router.push(`/rfps/${item.id}`);
                            }}
                            className="flex w-full items-center rounded px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                          >
                            Open workspace
                          </button>
                          <button
                            type="button"
                            onClick={() => void openDetail(item.id)}
                            className="flex w-full items-center rounded px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                          >
                            Quick edit details
                          </button>
                          {item.sourceUrl ? (
                            <a
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                            >
                              <span>Open source link</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null}
                          {item.supportingUrl ? (
                            <a
                              href={item.supportingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                            >
                              <span>Open supporting link</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null}
                          <div className="my-1 border-t border-[var(--line)]" />
                          <p className="px-2.5 py-1 text-[10.5px] font-medium text-[var(--muted)]">
                            Move to stage
                          </p>
                          {RFP_STAGES.filter((s) => s !== item.stage).map(
                            (stage) => (
                              <button
                                key={stage}
                                type="button"
                                onClick={() => void moveStage(item.id, stage)}
                                className="flex w-full items-center gap-2 rounded px-2.5 py-1 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                              >
                                <span
                                  className={`size-1.5 rounded-full ${RFP_STAGE_META[stage].dotClass}`}
                                />
                                <span>{RFP_STAGE_META[stage].label}</span>
                              </button>
                            ),
                          )}
                          <div className="my-1 border-t border-[var(--line)]" />
                          <button
                            type="button"
                            onClick={() => void handleDelete(item.id)}
                            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {RFP_STAGES.filter((s) => !initialStage || s === initialStage).map(
            (stage) => {
              const stageItems = filteredRfps.filter((r) => r.stage === stage);
              return (
                <div
                  key={stage}
                  className="flex flex-col rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-3"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <span className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                      <span
                        className={`size-2 rounded-full ${RFP_STAGE_META[stage].dotClass}`}
                      />
                      {RFP_STAGE_META[stage].label}
                    </span>
                    <span className="text-xs tabular-nums text-[var(--muted)]">
                      {stageItems.length}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {stageItems.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-[var(--line)] px-3 py-4 text-center text-xs text-[var(--muted)]">
                        Empty
                      </p>
                    ) : (
                      stageItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => router.push(`/rfps/${item.id}`)}
                          className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg-surface)] p-3 text-left transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--hover)]"
                        >
                          <p className="text-sm font-semibold leading-snug text-[var(--ink)]">
                            {item.title}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {[item.issuer, item.region]
                              .filter(Boolean)
                              .join(" · ") || getHostname(item.sourceUrl)}
                          </p>
                          <div className="mt-2.5 flex items-center justify-between">
                            <MatchRing
                              covered={item.requirementsCovered}
                              total={item.requirementsTotal}
                            />
                            <span className="text-xs tabular-nums text-[var(--muted)]">
                              {item.dueDate || "–"}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            },
          )}
        </div>
      )}

      {/* New / Bulk Link Modal */}
      {newModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add RFP from link"
          onClick={() => setNewModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium">
                Add RFP from link
              </h2>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--hover)]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(event) => void handleModalSubmit(event)}
              className="space-y-4"
            >
              <label className="block space-y-1 text-sm">
                <span className="font-medium">
                  RFP URL(s){" "}
                  <span className="font-normal text-[var(--muted)]">
                    (one per line for bulk import)
                  </span>
                </span>
                <textarea
                  required
                  rows={4}
                  value={bulkUrlsText}
                  onChange={(event) => setBulkUrlsText(event.target.value)}
                  placeholder={"https://example.org/rfp-2026\nhttps://other.gov/tender.pdf"}
                  className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Stage</span>
                  <select
                    value={newStage}
                    onChange={(event) =>
                      setNewStage(event.target.value as RfpStage)
                    }
                    className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink)]"
                  >
                    {RFP_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {RFP_STAGE_META[stage].label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Priority (optional)</span>
                  <select
                    value={newPriority}
                    onChange={(event) =>
                      setNewPriority(event.target.value as RfpPriority | "")
                    }
                    className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink)]"
                  >
                    <option value="">None</option>
                    {RFP_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p.charAt(0).toUpperCase() + p.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Title override (single URL)</span>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(event) => setNewTitle(event.target.value)}
                    placeholder="Auto-detected from page"
                    className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink)]"
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Region (optional)</span>
                  <input
                    type="text"
                    value={newRegion}
                    onChange={(event) => setNewRegion(event.target.value)}
                    placeholder="e.g. US · DC"
                    className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink)]"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-sm">
                <span className="font-medium">Supporting PDF/doc URL (optional)</span>
                <input
                  type="url"
                  value={newSupportingUrl}
                  onChange={(event) => setNewSupportingUrl(event.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </label>

              <div className="flex justify-end gap-2 border-t border-[var(--line)] pt-4">
                <button
                  type="button"
                  onClick={() => setNewModalOpen(false)}
                  className="rounded-[8px] border border-[var(--line-strong)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingModal}
                  className="inline-flex items-center gap-2 rounded-[8px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
                >
                  {submittingModal ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  {submittingModal ? "Importing…" : "Create draft(s)"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Row Detail Slide-Over Drawer */}
      {selectedDetail || detailLoading ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          role="dialog"
          aria-modal="true"
          aria-label="RFP details"
          onClick={() => {
            setSelectedDetail(null);
            setDetailForm(null);
          }}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-[var(--line-strong)] bg-[var(--bg-card)] p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            {detailLoading && !detailForm ? (
              <div className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
                Loading draft…
              </div>
            ) : selectedDetail && detailForm ? (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`size-2 rounded-full ${RFP_STAGE_META[selectedDetail.stage].dotClass}`}
                      />
                      <span className="text-xs font-medium text-[var(--muted)]">
                        {RFP_STAGE_META[selectedDetail.stage].label}
                      </span>
                      <MatchRing
                        covered={selectedDetail.requirementsCovered}
                        total={selectedDetail.requirementsTotal}
                      />
                    </div>
                    <h2 className="font-serif text-2xl font-medium leading-tight">
                      {selectedDetail.title}
                    </h2>
                    <Link
                      href={`/rfps/${selectedDetail.id}`}
                      className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-[var(--ink)] underline underline-offset-4 hover:opacity-80"
                    >
                      Open proposal draft &amp; export workspace →
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDetail(null);
                      setDetailForm(null);
                    }}
                    className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--hover)]"
                    aria-label="Close drawer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {selectedDetail.fetchNote ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                    {selectedDetail.fetchNote}
                  </div>
                ) : null}

                <form
                  onSubmit={(event) => void saveDetail(event)}
                  className="space-y-4"
                >
                  <label className="block space-y-1 text-sm">
                    <span className="font-medium">Title</span>
                    <input
                      type="text"
                      required
                      value={detailForm.title}
                      onChange={(e) =>
                        setDetailForm({ ...detailForm, title: e.target.value })
                      }
                      className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                    />
                  </label>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">Issuer / buyer</span>
                      <input
                        type="text"
                        value={detailForm.issuer}
                        onChange={(e) =>
                          setDetailForm({ ...detailForm, issuer: e.target.value })
                        }
                        className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">Region</span>
                      <input
                        type="text"
                        value={detailForm.region}
                        onChange={(e) =>
                          setDetailForm({ ...detailForm, region: e.target.value })
                        }
                        placeholder="e.g. US · CA"
                        className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                      />
                    </label>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">Stage</span>
                      <select
                        value={detailForm.stage}
                        onChange={(e) =>
                          setDetailForm({
                            ...detailForm,
                            stage: e.target.value as RfpStage,
                          })
                        }
                        className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-2 text-sm"
                      >
                        {RFP_STAGES.map((stage) => (
                          <option key={stage} value={stage}>
                            {RFP_STAGE_META[stage].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">Bid due</span>
                      <input
                        type="text"
                        value={detailForm.dueDate}
                        onChange={(e) =>
                          setDetailForm({
                            ...detailForm,
                            dueDate: e.target.value,
                          })
                        }
                        placeholder="YYYY-MM-DD"
                        className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-2 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">Q&amp;A due</span>
                      <input
                        type="text"
                        value={detailForm.qaDeadline}
                        onChange={(e) =>
                          setDetailForm({
                            ...detailForm,
                            qaDeadline: e.target.value,
                          })
                        }
                        placeholder="YYYY-MM-DD"
                        className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-2 text-sm"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1 text-sm">
                    <span className="font-medium">Source URL</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={detailForm.sourceUrl}
                        onChange={(e) =>
                          setDetailForm({
                            ...detailForm,
                            sourceUrl: e.target.value,
                          })
                        }
                        className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                      />
                      {detailForm.sourceUrl ? (
                        <a
                          href={detailForm.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-[var(--line-strong)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                          aria-label="Open source URL"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      ) : null}
                    </div>
                  </label>

                  <label className="block space-y-1 text-sm">
                    <span className="font-medium">Supporting URL</span>
                    <input
                      type="url"
                      value={detailForm.supportingUrl}
                      onChange={(e) =>
                        setDetailForm({
                          ...detailForm,
                          supportingUrl: e.target.value,
                        })
                      }
                      placeholder="https://..."
                      className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </label>

                  <label className="block space-y-1 text-sm">
                    <span className="font-medium">Next step</span>
                    <input
                      type="text"
                      value={detailForm.nextAction}
                      onChange={(e) =>
                        setDetailForm({
                          ...detailForm,
                          nextAction: e.target.value,
                        })
                      }
                      className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                    />
                  </label>

                  <label className="block space-y-1 text-sm">
                    <span className="font-medium">Summary / notes</span>
                    <textarea
                      rows={3}
                      value={detailForm.summary}
                      onChange={(e) =>
                        setDetailForm({ ...detailForm, summary: e.target.value })
                      }
                      className="w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                    />
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={detailForm.docsReady}
                      onChange={(e) =>
                        setDetailForm({
                          ...detailForm,
                          docsReady: e.target.checked,
                        })
                      }
                    />
                    <span>Docs ready for submission</span>
                  </label>

                  <div className="flex items-center justify-between border-t border-[var(--line)] pt-4">
                    {confirmDeleteId === selectedDetail.id ? (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => void handleDelete(selectedDetail.id)}
                          className="font-medium text-red-600 hover:underline dark:text-red-400"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[var(--muted)]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedDetail.id)}
                        className="inline-flex items-center gap-1.5 text-xs text-red-600 hover:underline dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}

                    <button
                      type="submit"
                      disabled={detailSaving}
                      className="rounded-[8px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
                    >
                      {detailSaving ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </form>

                {/* Requirements list */}
                <section className="space-y-3 border-t border-[var(--line)] pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      Requirements ({selectedDetail.requirements.length})
                    </h3>
                    {selectedDetail.requirements.length > 0 ? (
                      <button
                        type="button"
                        disabled={rescoring}
                        onClick={() => void handleRescore()}
                        className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--line-strong)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)] disabled:opacity-60"
                      >
                        {rescoring ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : null}
                        {rescoring ? "Checking…" : "Check again"}
                      </button>
                    ) : null}
                  </div>

                  {selectedDetail.requirements.length === 0 ? (
                    <p className="text-xs text-[var(--muted)]">
                      No requirements extracted yet. Add one below (or configure
                      an LLM in Settings to auto-extract when adding links).
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {selectedDetail.requirements.map((req) => (
                        <li
                          key={req.id}
                          className="rounded-lg border border-[var(--line)] bg-[var(--bg-surface)] p-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-mono font-semibold text-[var(--muted)]">
                                {req.refCode}
                              </span>
                              <p className="mt-1 text-sm text-[var(--ink)]">
                                {req.text}
                              </p>
                              {req.matchedFactCodes.length > 0 || req.matchNote ? (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                                  {req.matchedFactCodes.map((code) => (
                                    <code
                                      key={code}
                                      className="rounded bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--ink)]"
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
                                void handleRequirementStatus(
                                  req.id,
                                  e.target.value as MatchStatus,
                                )
                              }
                              className="shrink-0 rounded border border-[var(--line-strong)] bg-[var(--bg-card)] px-2 py-1 text-xs"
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
                  )}

                  <form
                    onSubmit={(event) => void handleAddRequirement(event)}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={newReqText}
                      onChange={(e) => setNewReqText(e.target.value)}
                      placeholder="Add requirement or eligibility gate…"
                      className="h-9 flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={addingReq || !newReqText.trim()}
                      className="h-9 rounded-[8px] border border-[var(--line-strong)] px-3 text-xs font-medium hover:bg-[var(--hover)] disabled:opacity-60"
                    >
                      Add
                    </button>
                  </form>
                </section>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
