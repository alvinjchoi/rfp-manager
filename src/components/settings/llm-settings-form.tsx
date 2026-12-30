"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, PlugZap, XCircle } from "lucide-react";
import type { PublicLlmSettings } from "@/lib/llm/settings";
import type { LlmProviderId } from "@/lib/llm/types";

interface LlmSettingsFormProps {
  initialSettings: PublicLlmSettings;
}

const PROVIDER_META: Record<
  LlmProviderId,
  {
    title: string;
    subtitle: string;
    defaultBaseUrl: string;
    modelPlaceholder: string;
    requiresApiKey: boolean;
  }
> = {
  openai_compatible: {
    title: "OpenAI-Compatible",
    subtitle: "Ollama, LM Studio, vLLM, OpenRouter, or OpenAI",
    defaultBaseUrl: "http://localhost:11434/v1",
    modelPlaceholder: "llama3.1:8b or gpt-4.1-mini",
    requiresApiKey: false,
  },
  anthropic: {
    title: "Anthropic Claude",
    subtitle: "Native Messages API",
    defaultBaseUrl: "https://api.anthropic.com",
    modelPlaceholder: "claude-sonnet-4-20250514",
    requiresApiKey: true,
  },
  gemini: {
    title: "Google Gemini",
    subtitle: "Native Gemini API",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    modelPlaceholder: "gemini-3.8-flash or gemini-4-neon",
    requiresApiKey: true,
  },
};

const GEMINI_MODEL_PRESETS = [
  "gemini-3.8-flash",
  "gemini-helium",
  "gemini-4-neon",
  "gemini-4-carbon",
  "gemini-flash-latest",
] as const;

const OPENAI_PRESETS = [
  { label: "Ollama", baseUrl: "http://localhost:11434/v1" },
  { label: "LM Studio", baseUrl: "http://localhost:1234/v1" },
  { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1" },
] as const;

interface TestResult {
  ok: boolean;
  status?: number;
  code?: string;
  hint?: string;
  latencyMs?: number;
  reply?: string;
  model?: string;
  error?: string;
}

export function LlmSettingsForm({ initialSettings }: LlmSettingsFormProps) {
  const [saved, setSaved] = useState<PublicLlmSettings>(initialSettings);
  const [provider, setProvider] = useState<LlmProviderId>(
    initialSettings.provider,
  );
  const [baseUrl, setBaseUrl] = useState(
    initialSettings.baseUrl || PROVIDER_META[initialSettings.provider].defaultBaseUrl,
  );
  const [model, setModel] = useState(initialSettings.model);
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const meta = PROVIDER_META[provider];
  const keepsSavedKey =
    saved.provider === provider && saved.hasApiKey && !clearApiKey && !apiKey;

  function selectProvider(nextProvider: LlmProviderId) {
    setProvider(nextProvider);
    setBaseUrl(
      saved.provider === nextProvider && saved.baseUrl
        ? saved.baseUrl
        : PROVIDER_META[nextProvider].defaultBaseUrl,
    );
    setApiKey("");
    setClearApiKey(false);
    setSaveMessage(null);
    setFormError(null);
    setTestResult(null);
  }

  function buildPayload() {
    return {
      provider,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      clearApiKey,
    };
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setFormError(null);

    try {
      const res = await fetch("/api/settings/llm", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });
      const data = (await res.json()) as {
        settings?: PublicLlmSettings;
        error?: string;
        issues?: Array<{ message: string }>;
      };
      if (!res.ok || !data.settings) {
        const detail = data.issues?.[0]?.message;
        throw new Error(
          detail ? `${data.error}: ${detail}` : (data.error ?? "Save failed"),
        );
      }

      setSaved(data.settings);
      setApiKey("");
      setClearApiKey(false);
      setSaveMessage("Settings saved to SQLite.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    setFormError(null);

    try {
      const res = await fetch("/api/settings/llm/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });
      const data = (await res.json()) as TestResult;
      setTestResult(data);
    } catch (error) {
      setTestResult({
        ok: false,
        error:
          error instanceof Error ? error.message : "Connection test failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSave(event)}
      className="space-y-6 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">LLM Provider</h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Active source:{" "}
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              {saved.source === "database" ? "Saved in SQLite" : "Environment defaults"}
            </span>
          </p>
        </div>
        {saved.hasApiKey ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            Key stored: {saved.apiKeyHint}
          </span>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {(Object.keys(PROVIDER_META) as LlmProviderId[]).map((id) => {
          const item = PROVIDER_META[id];
          const active = provider === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => selectProvider(id)}
              className={`rounded-xl border p-4 text-left transition-colors ${
                active
                  ? "border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-800/80"
                  : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700"
              }`}
            >
              <p className="text-sm font-medium">{item.title}</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {item.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="llm-base-url" className="text-sm font-medium">
              Base URL
            </label>
            {provider === "openai_compatible" ? (
              <div className="flex flex-wrap gap-1.5">
                {OPENAI_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setBaseUrl(preset.baseUrl)}
                    className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <input
            id="llm-base-url"
            type="url"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={meta.defaultBaseUrl}
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="llm-model-name" className="text-sm font-medium">
              Model Name
            </label>
            {provider === "gemini" ? (
              <div className="flex flex-wrap gap-1.5">
                {GEMINI_MODEL_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModel(preset)}
                    className="rounded border border-zinc-200 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <input
            id="llm-model-name"
            type="text"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder={meta.modelPlaceholder}
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="llm-api-key" className="text-sm font-medium">
            API Key{" "}
            <span className="font-normal text-zinc-400">
              {meta.requiresApiKey ? "(required)" : "(optional for local models)"}
            </span>
          </label>
          <input
            id="llm-api-key"
            type="password"
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value);
              if (event.target.value) setClearApiKey(false);
            }}
            placeholder={
              keepsSavedKey
                ? `Leave blank to keep stored key (${saved.apiKeyHint})`
                : "Enter API key"
            }
            autoComplete="off"
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
          {saved.provider === provider && saved.hasApiKey ? (
            <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs text-zinc-500 dark:text-zinc-400">
              <input
                type="checkbox"
                checked={clearApiKey}
                onChange={(event) => {
                  setClearApiKey(event.target.checked);
                  if (event.target.checked) setApiKey("");
                }}
              />
              Remove stored API key on save
            </label>
          ) : null}
        </div>
      </div>

      {formError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {formError}
        </div>
      ) : null}

      {saveMessage ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {saveMessage}
        </div>
      ) : null}

      {testResult ? (
        <div
          className={`rounded-lg border px-3 py-2.5 text-sm ${
            testResult.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
              : "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {testResult.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>
              {testResult.ok
                ? `Connected (${testResult.latencyMs} ms)`
                : `Connection failed${
                    testResult.status
                      ? ` (HTTP ${testResult.status}${testResult.code ? ` · ${testResult.code}` : ""})`
                      : ""
                  }`}
            </span>
          </div>
          {testResult.ok && testResult.reply ? (
            <p className="mt-1 font-mono text-xs opacity-90">
              Response: {testResult.reply}
            </p>
          ) : null}
          {!testResult.ok && testResult.hint ? (
            <p className="mt-1 text-xs font-medium">{testResult.hint}</p>
          ) : null}
          {!testResult.ok && testResult.error ? (
            <p className="mt-1 font-mono text-[11px] opacity-80">
              {testResult.error}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => void handleTest()}
          disabled={testing || !model.trim()}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {testing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <PlugZap className="h-4 w-4" />
          )}
          {testing ? "Testing..." : "Test Connection"}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {saving ? "Saving..." : "Save Settings"}
        </button>
      </div>
    </form>
  );
}
