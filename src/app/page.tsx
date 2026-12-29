import Link from "next/link";
import { ArrowRight, CheckCircle2, Database, KeyRound } from "lucide-react";

const MILESTONES = [
  {
    title: "Master Profile",
    description:
      "Store verified facts, certifications, case studies, team bios, and reusable boilerplate with stable citation IDs.",
    href: "/profile",
    status: "Ready",
  },
  {
    title: "RFP Pipeline & Scoring",
    description:
      "Ingest PDF, DOCX, Markdown, or pasted RFPs, extract requirements, and run Go/No-Go gap analysis.",
    href: "/rfps",
    status: "Step 3 next",
  },
  {
    title: "LLM & Auth Settings",
    description:
      "Connect OpenAI-compatible (Ollama/LM Studio/vLLM/OpenRouter/OpenAI), Anthropic Claude, or Google Gemini.",
    href: "/settings",
    status: "Ready",
  },
] as const;

export default function HomePage() {
  return (
    <div className="max-w-4xl space-y-8">
      <header className="space-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          v0.1 Scaffold Ready
        </span>
        <h1 className="font-serif text-3xl font-medium tracking-tight">
          Dashboard
        </h1>
        <p className="text-sm text-[var(--muted)]">
          A self-hosted workspace for tracking, evaluating, and drafting
          fact-guarded RFP responses from a single verified knowledge profile.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-5">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Database className="h-4 w-4 text-[var(--muted)]" />
            Storage
          </div>
          <p className="mt-2 text-sm text-[var(--muted)]">
            SQLite (<code className="font-mono text-xs">WAL</code> +{" "}
            <code className="font-mono text-xs">FTS5</code>) with uploaded files
            on a local data volume.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-5">
          <div className="flex items-center gap-2 text-sm font-medium">
            <KeyRound className="h-4 w-4 text-[var(--muted)]" />
            Auth &amp; Export
          </div>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Single workspace with optional local/proxy auth. MVP exports:
            Markdown, PDF, and CSV/MD requirement matrix.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
          Workspace Modules
        </h2>
        <div className="grid gap-3">
          {MILESTONES.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group flex items-center justify-between rounded-xl border border-[var(--line)] bg-[var(--bg-card)] p-5 transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--hover)]"
            >
              <div className="space-y-1 pr-4">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{item.title}</span>
                  <span className="rounded bg-[var(--selected)] px-1.5 py-0.5 text-xs text-[var(--muted)]">
                    {item.status}
                  </span>
                </div>
                <p className="text-sm text-[var(--muted)]">
                  {item.description}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
