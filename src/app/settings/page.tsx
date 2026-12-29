import { KeyRound } from "lucide-react";
import { LlmSettingsForm } from "@/components/settings/llm-settings-form";
import { getAuthConfig } from "@/lib/auth";
import { getPublicLlmSettings } from "@/lib/llm/settings";

export const dynamic = "force-dynamic";

export default function SettingsPage() {
  const settings = getPublicLlmSettings();
  const auth = getAuthConfig();

  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Configure model providers, API keys, and inspect the active
          authentication mode.
        </p>
      </div>

      <LlmSettingsForm initialSettings={settings} />

      <section className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-zinc-500" />
          Authentication Mode
        </div>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Current <code className="font-mono text-xs">AUTH_MODE</code>:{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
            {auth.mode}
          </code>
        </p>
        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          Configured via environment variables (<code className="font-mono">none</code>,{" "}
          <code className="font-mono">local</code>, or{" "}
          <code className="font-mono">proxy</code> with{" "}
          <code className="font-mono">{auth.proxyUserHeader}</code>).
        </p>
      </section>
    </div>
  );
}
