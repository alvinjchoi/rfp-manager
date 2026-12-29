"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { FACT_CATEGORIES, type FactCategory } from "@/db/schema";
import {
  FACT_CATEGORY_LABELS,
  getExpirationState,
  type FactListStats,
  type FactRecord,
} from "@/lib/facts/types";

interface FactsWorkspaceProps {
  initialFacts: FactRecord[];
  initialStats: FactListStats;
  initialCategory?: FactCategory | "all";
}

interface FactFormState {
  code: string;
  category: FactCategory;
  title: string;
  content: string;
  tagsText: string;
  sourceNote: string;
  validUntil: string;
  verified: boolean;
}

const EMPTY_FORM: FactFormState = {
  code: "",
  category: "capability",
  title: "",
  content: "",
  tagsText: "",
  sourceNote: "",
  validUntil: "",
  verified: true,
};

function factToForm(fact: FactRecord): FactFormState {
  return {
    code: fact.code,
    category: fact.category,
    title: fact.title,
    content: fact.content,
    tagsText: fact.tags.join(", "),
    sourceNote: fact.sourceNote ?? "",
    validUntil: fact.validUntil ?? "",
    verified: fact.verified,
  };
}

export function FactsWorkspace({
  initialFacts,
  initialStats,
  initialCategory = "all",
}: FactsWorkspaceProps) {
  const [facts, setFacts] = useState<FactRecord[]>(initialFacts);
  const [stats, setStats] = useState<FactListStats>(initialStats);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FactCategory | "all">(initialCategory);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingFact, setEditingFact] = useState<FactRecord | null>(null);
  const [form, setForm] = useState<FactFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const firstLoadRef = useRef(true);

  const fetchFacts = useCallback(
    async (
      nextQuery: string,
      nextCategory: FactCategory | "all",
      nextVerifiedOnly: boolean,
    ) => {
      setLoading(true);
      setListError(null);
      try {
        const params = new URLSearchParams();
        if (nextQuery.trim()) params.set("q", nextQuery.trim());
        if (nextCategory !== "all") params.set("category", nextCategory);
        if (nextVerifiedOnly) params.set("verified", "true");

        const res = await fetch(`/api/facts?${params.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          facts?: FactRecord[];
          stats?: FactListStats;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "Failed to load facts");
        }
        setFacts(data.facts ?? []);
        if (data.stats) setStats(data.stats);
      } catch (error) {
        setListError(
          error instanceof Error ? error.message : "Failed to load facts",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchFacts(query, category, verifiedOnly);
    }, 180);
    return () => clearTimeout(timer);
  }, [query, category, verifiedOnly, fetchFacts]);

  function openCreate() {
    setEditingFact(null);
    setForm({
      ...EMPTY_FORM,
      category: category === "all" ? "capability" : category,
    });
    setFormError(null);
    setEditorOpen(true);
  }

  function openEdit(fact: FactRecord) {
    setEditingFact(fact);
    setForm(factToForm(fact));
    setFormError(null);
    setEditorOpen(true);
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);

    const tags = form.tagsText
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const payload = {
      ...(form.code.trim() ? { code: form.code.trim() } : {}),
      category: form.category,
      title: form.title,
      content: form.content,
      tags,
      sourceNote: form.sourceNote.trim() || null,
      validUntil: form.validUntil.trim() || null,
      verified: form.verified,
    };

    try {
      const url = editingFact ? `/api/facts/${editingFact.id}` : "/api/facts";
      const method = editingFact ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        issues?: Array<{ message: string; path: Array<string | number> }>;
      };
      if (!res.ok) {
        const detail = data.issues?.[0]?.message;
        throw new Error(detail ? `${data.error}: ${detail}` : data.error ?? "Save failed");
      }

      setEditorOpen(false);
      await fetchFacts(query, category, verifiedOnly);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setListError(null);
    try {
      const res = await fetch(`/api/facts/${id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to delete fact");
      }
      setConfirmDeleteId(null);
      await fetchFacts(query, category, verifiedOnly);
    } catch (error) {
      setListError(
        error instanceof Error ? error.message : "Failed to delete fact",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Master Profile
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Verified, citable facts used for RFP scoring and fact-guarded
            drafting. Every generated claim references a fact code.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <Plus className="h-4 w-4" />
          Add Fact
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard label="Total Facts" value={stats.total} />
        <StatCard label="Verified" value={stats.verified} />
        <StatCard
          label="Expiring ≤ 30d"
          value={stats.expiringSoon}
          tone={stats.expiringSoon > 0 ? "amber" : "default"}
        />
        <StatCard
          label="Expired"
          value={stats.expired}
          tone={stats.expired > 0 ? "red" : "default"}
        />
      </div>

      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search facts, codes, tags, or sources (FTS5)..."
              className="w-full rounded-lg border border-zinc-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:focus:border-zinc-600"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(event) => setVerifiedOnly(event.target.checked)}
              className="rounded border-zinc-300"
            />
            Verified only
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <FilterPill
            active={category === "all"}
            label={`All (${stats.total})`}
            onClick={() => setCategory("all")}
          />
          {FACT_CATEGORIES.map((cat) => (
            <FilterPill
              key={cat}
              active={category === cat}
              label={`${FACT_CATEGORY_LABELS[cat]} (${stats.byCategory[cat]})`}
              onClick={() => setCategory(cat)}
            />
          ))}
        </div>
      </div>

      {listError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {listError}
        </div>
      ) : null}

      {loading && facts.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
          Loading facts...
        </div>
      ) : facts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            {query.trim() || category !== "all" || verifiedOnly
              ? "No matching facts found."
              : "Your Master Profile is empty."}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {query.trim() || category !== "all" || verifiedOnly
              ? "Try adjusting your search or category filter."
              : "Add verified company capabilities, certifications, case studies, and security posture to ground RFP drafts."}
          </p>
          {!query.trim() && category === "all" && !verifiedOnly ? (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Add your first fact
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3">
          {facts.map((fact) => {
            const expiration = getExpirationState(fact.validUntil);
            return (
              <article
                key={fact.id}
                className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs font-semibold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                        {fact.code}
                      </code>
                      <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                        {FACT_CATEGORY_LABELS[fact.category]}
                      </span>
                      {fact.verified ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <BadgeCheck className="h-3 w-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                          Unverified
                        </span>
                      )}
                      {expiration === "expired" ? (
                        <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                          <AlertTriangle className="h-3 w-3" />
                          Expired {fact.validUntil}
                        </span>
                      ) : expiration === "expiring_soon" ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3" />
                          Expires {fact.validUntil}
                        </span>
                      ) : fact.validUntil ? (
                        <span className="text-xs text-zinc-500 dark:text-zinc-400">
                          Valid until {fact.validUntil}
                        </span>
                      ) : null}
                    </div>
                    <h2 className="text-base font-medium">{fact.title}</h2>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(fact)}
                      className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      aria-label={`Edit ${fact.code}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    {confirmDeleteId === fact.id ? (
                      <div className="flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs dark:border-red-900 dark:bg-red-950/60">
                        <button
                          type="button"
                          disabled={deletingId === fact.id}
                          onClick={() => void handleDelete(fact.id)}
                          className="font-medium text-red-700 hover:underline dark:text-red-300"
                        >
                          {deletingId === fact.id ? "Deleting..." : "Confirm"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(fact.id)}
                        className="rounded-md p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        aria-label={`Delete ${fact.code}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="mt-3 text-sm whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
                  {fact.content}
                </p>

                {fact.tags.length > 0 || fact.sourceNote ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                    <div className="flex flex-wrap gap-1.5">
                      {fact.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                    {fact.sourceNote ? (
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        Source: {fact.sourceNote}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {editorOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingFact ? "Edit Fact" : "Add Fact"}
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {editingFact ? `Edit ${editingFact.code}` : "Add Fact"}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(event) => void handleSave(event)} className="space-y-4">
              {formError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                  {formError}
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Category</span>
                  <select
                    value={form.category}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        category: event.target.value as FactCategory,
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    {FACT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {FACT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-sm">
                  <span className="font-medium">
                    Citation Code{" "}
                    <span className="font-normal text-zinc-400">
                      (optional, auto-generated)
                    </span>
                  </span>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, code: event.target.value }))
                    }
                    placeholder="e.g. SEC-001"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm uppercase dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-sm">
                <span className="font-medium">Title</span>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, title: event.target.value }))
                  }
                  placeholder="e.g. SOC 2 Type II Certification"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>

              <label className="block space-y-1 text-sm">
                <span className="font-medium">Verified Fact Content</span>
                <textarea
                  required
                  rows={6}
                  value={form.content}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, content: event.target.value }))
                  }
                  placeholder="Enter concrete, verifiable details that may be cited directly in proposals."
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Tags (comma-separated)</span>
                  <input
                    type="text"
                    value={form.tagsText}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        tagsText: event.target.value,
                      }))
                    }
                    placeholder="soc2, compliance, cloud"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="block space-y-1 text-sm">
                  <span className="font-medium">
                    Valid Until{" "}
                    <span className="font-normal text-zinc-400">(optional)</span>
                  </span>
                  <input
                    type="date"
                    value={form.validUntil}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        validUntil: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-sm">
                <span className="font-medium">
                  Source Note{" "}
                  <span className="font-normal text-zinc-400">(optional)</span>
                </span>
                <input
                  type="text"
                  value={form.sourceNote}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      sourceNote: event.target.value,
                    }))
                  }
                  placeholder="e.g. 2026 Audit Report PDF, p. 4"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.verified}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      verified: event.target.checked,
                    }))
                  }
                  className="rounded border-zinc-300"
                />
                <span>
                  Verified fact (eligible to be cited without human review flag)
                </span>
              </label>

              <div className="flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {saving
                    ? "Saving..."
                    : editingFact
                      ? "Save Changes"
                      : "Create Fact"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "amber" | "red";
}) {
  const valueClass =
    tone === "red"
      ? "text-red-600 dark:text-red-400"
      : tone === "amber"
        ? "text-amber-600 dark:text-amber-400"
        : "text-zinc-950 dark:text-zinc-50";

  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${valueClass}`}>{value}</p>
    </div>
  );
}

function FilterPill({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
        active
          ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
          : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
      }`}
    >
      {label}
    </button>
  );
}
