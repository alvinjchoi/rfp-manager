"use client";

import { useRef, useState } from "react";
import { Download, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { ATTACHMENT_CATEGORIES, type AttachmentCategory } from "@/db/schema";
import type { LibraryAttachmentRecord } from "@/lib/attachments/repository";

const CATEGORY_LABELS: Record<AttachmentCategory, string> = {
  security_plan: "Security Plan",
  audit_report: "SOC / ISO / Audit",
  accessibility: "Accessibility / VPAT",
  dr_bc: "DR / BC Plan",
  insurance: "Insurance COI",
  references: "References",
  resumes: "Key Resumes",
  case_study: "Case Study",
  other: "Other",
};

export function AttachmentsLibrary({
  initialAttachments,
}: {
  initialAttachments: LibraryAttachmentRecord[];
}) {
  const [attachments, setAttachments] = useState(initialAttachments);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<AttachmentCategory>("security_plan");
  const [includeByDefault, setIncludeByDefault] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const totalPages = attachments
    .filter((a) => a.includeByDefault)
    .reduce((sum, a) => sum + a.pageCount, 0);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("title", title.trim() || file.name.replace(/\.pdf$/i, ""));
      form.append("category", category);
      form.append("includeByDefault", String(includeByDefault));
      const res = await fetch("/api/attachments", { method: "POST", body: form });
      const data = (await res.json()) as {
        attachment?: LibraryAttachmentRecord;
        error?: string;
      };
      if (!res.ok || !data.attachment) {
        throw new Error(data.error ?? "Upload failed");
      }
      setAttachments((prev) => [data.attachment!, ...prev]);
      setTitle("");
      setMessage(`Added "${data.attachment.title}" (${data.attachment.pageCount} pages).`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function toggleDefault(att: LibraryAttachmentRecord) {
    const next = !att.includeByDefault;
    const res = await fetch(`/api/attachments/${att.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ includeByDefault: next }),
    });
    if (res.ok) {
      setAttachments((prev) =>
        prev.map((a) => (a.id === att.id ? { ...a, includeByDefault: next } : a)),
      );
    }
  }

  async function handleDelete(att: LibraryAttachmentRecord) {
    const res = await fetch(`/api/attachments/${att.id}`, { method: "DELETE" });
    if (res.ok) {
      setAttachments((prev) => prev.filter((a) => a.id !== att.id));
    }
  }

  return (
    <section className="mt-10 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--ink)]">
            Evidence &amp; Attachments Library
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Upload real signed PDFs (Security Plan, SOC 2, VPAT, DR/BC, COI, Resumes).
            Checked documents automatically merge into exported proposal PDFs.
          </p>
        </div>
        <span className="rounded-md bg-[var(--selected)] px-2.5 py-1 text-xs font-medium tabular-nums text-[var(--ink)]">
          {totalPages} auto-attached pages
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Document title (e.g. 2026 SOC 2 Type II)"
          className="h-9 min-w-[220px] flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink)] outline-none"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as AttachmentCategory)}
          aria-label="Attachment category"
          className="h-9 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)]"
        >
          {ATTACHMENT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)]">
          <input
            type="checkbox"
            checked={includeByDefault}
            onChange={(e) => setIncludeByDefault(e.target.checked)}
          />
          Auto-merge
        </label>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => void handleUpload(e)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
          className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          Upload PDF
        </button>
      </div>

      {message ? (
        <p className="mt-2.5 text-xs text-[var(--muted)]">{message}</p>
      ) : null}

      {attachments.length === 0 ? (
        <p className="mt-5 rounded-lg border border-dashed border-[var(--line-strong)] py-6 text-center text-xs text-[var(--muted)]">
          No attachments uploaded yet.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-[var(--line)]">
          {attachments.map((att) => (
            <li key={att.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <FileText className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--ink)]">
                    {att.title}
                  </p>
                  <p className="text-[11.5px] text-[var(--muted)]">
                    {CATEGORY_LABELS[att.category]} · {att.pageCount} page
                    {att.pageCount === 1 ? "" : "s"} ·{" "}
                    {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)]">
                  <input
                    type="checkbox"
                    checked={att.includeByDefault}
                    onChange={() => void toggleDefault(att)}
                  />
                  Merge on export
                </label>
                <a
                  href={`/api/attachments/${att.id}?download=1`}
                  className="grid size-8 place-items-center rounded-[7px] border border-[var(--line-strong)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                  aria-label={`Download ${att.title}`}
                >
                  <Download className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleDelete(att)}
                  className="grid size-8 place-items-center rounded-[7px] border border-[var(--line-strong)] text-[var(--muted)] hover:bg-red-50 hover:text-red-600"
                  aria-label={`Delete ${att.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
