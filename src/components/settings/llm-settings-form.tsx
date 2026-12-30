"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, PlugZap, RefreshCw, XCircle } from "lucide-react";
import type { PublicLlmSettings } from "@/lib/llm/settings";
import type { LlmProviderId } from "@/lib/llm/types";
import { ModelSelect, type ModelOption } from "./model-select";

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
  { label: "Ollama", baseUrl: "http://localhost:11434/v1", defaultModel: "llama3.1:8b" },
  { label: "LM Studio", baseUrl: "http://localhost:1234/v1", defaultModel: "" },
  {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4.1-mini",
  },
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4.1-mini" },
] as const;

const OPENAI_MODEL_PRESETS = [
  "gpt-4.1-mini",
  "gpt-4.1",
  "gpt-5.4-mini",
  "gpt-5.4",
] as const;

const ANTHROPIC_MODEL_PRESETS = [
  "claude-sonnet-4-20250514",
  "claude-3-5-sonnet-latest",
] as const;

function isModelMismatchedForPreset(model: string, presetLabel: string): boolean {
  const trimmed = model.trim().toLowerCase();
  if (!trimmed) return true;
  if (presetLabel === "OpenAI") {
    return trimmed.startsWith("gemini-") || trimmed.startsWith("claude-") || trimmed.includes(":");
  }
  if (presetLabel === "Ollama") {
    return trimmed.startsWith("gemini-") || trimmed.startsWith("claude-") || trimmed.startsWith("gpt-");
  }
  if (presetLabel === "OpenRouter") {
    return !trimmed.includes("/");
  }
  return false;
}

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
  const [editingApiKey, setEditingApiKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<ModelOption[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const meta = PROVIDER_META[provider];
  const hasSavedKey = saved.provider === provider && saved.hasApiKey;
  const showConnectedKey = hasSavedKey && !editingApiKey && !clearApiKey;

  function selectProvider(nextProvider: LlmProviderId) {
    setProvider(nextProvider);
    setBaseUrl(
      saved.provider === nextProvider && saved.baseUrl
        ? saved.baseUrl
        : PROVIDER_META[nextProvider].defaultBaseUrl,
    );
    setModel(saved.provider === nextProvider ? saved.model : "");
    setFetchedModels([]);
    setModelsError(null);
    setApiKey("");
    setEditingApiKey(false);
    setClearApiKey(false);
    setSaveMessage(null);
    setFormError(null);
    setTestResult(null);
  }

  async function handleFetchModels() {
    setLoadingModels(true);
    setModelsError(null);
    try {
      const res = await fetch("/api/settings/llm/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        models?: ModelOption[];
        hint?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.models) {
        throw new Error(
          [data.hint, data.error].filter(Boolean).join(" — ") ||
            "Failed to fetch models.",
        );
      }
      setFetchedModels(data.models);
      if (
        data.models.length > 0 &&
        !data.models.some((m) => m.id === model.trim())
      ) {
        setModel(data.models[0]!.id);
      }
    } catch (error) {
      setModelsError(
        error instanceof Error ? error.message : "Failed to fetch models.",
      );
    } finally {
      setLoadingModels(false);
    }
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
      setEditingApiKey(false);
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
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            {testResult?.ok ? "Connected" : "Key stored"}: {saved.apiKeyHint}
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
                    onClick={() => {
                      setBaseUrl(preset.baseUrl);
                      setFetchedModels([]);
                      setModelsError(null);
                      if (
                        preset.defaultModel &&
                        isModelMismatchedForPreset(model, preset.label)
                      ) {
                        setModel(preset.defaultModel);
                      }
                      setTestResult(null);
                    }}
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
            <div className="flex flex-wrap items-center gap-1.5">
              {provider === "gemini" ? (
                GEMINI_MODEL_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModel(preset)}
                    className="rounded border border-zinc-200 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    {preset}
                  </button>
                ))
              ) : provider === "openai_compatible" &&
                baseUrl.includes("api.openai.com") ? (
                OPENAI_MODEL_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModel(preset)}
                    className="rounded border border-zinc-200 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    {preset}
                  </button>
                ))
              ) : provider === "anthropic" ? (
                ANTHROPIC_MODEL_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModel(preset)}
                    className="rounded border border-zinc-200 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    {preset}
                  </button>
                ))
              ) : null}
              <button
                type="button"
                onClick={() => void handleFetchModels()}
                disabled={loadingModels || !baseUrl.trim()}
                className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-zinc-50 px-2 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loadingModels ? "animate-spin" : ""}`}
                />
                {loadingModels ? "Fetching..." : "Fetch Models"}
              </button>
            </div>
          </div>
          {modelsError ? (
            <p className="text-xs text-red-600 dark:text-red-400">{modelsError}</p>
          ) : null}
          <ModelSelect
            id="llm-model-name"
            value={model}
            onChange={(nextModel) => {
              setModel(nextModel);
              setTestResult(null);
            }}
            options={
              fetchedModels.length > 0
                ? fetchedModels
                : (provider === "gemini"
                    ? GEMINI_MODEL_PRESETS
                    : provider === "openai_compatible" &&
                        baseUrl.includes("api.openai.com")
                      ? OPENAI_MODEL_PRESETS
                      : provider === "anthropic"
                        ? ANTHROPIC_MODEL_PRESETS
                        : []
                  ).map((preset) => ({ id: preset, label: preset }))
            }
            placeholder={meta.modelPlaceholder}
            groupLabel={
              fetchedModels.length > 0 ? "Fetched models" : "Suggested models"
            }
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="llm-api-key" className="text-sm font-medium">
            API Key{" "}
            <span className="font-normal text-zinc-400">
              {meta.requiresApiKey ? "(required)" : "(optional for local models)"}
            </span>
          </label>
          {showConnectedKey ? (
            <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 dark:border-emerald-900/70 dark:bg-emerald-950/30">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-emerald-500"
                />
                <span className="text-sm font-medium text-emerald-800 dark:text-emerald-200">
                  {testResult?.ok ? "Connected" : "Key saved"}
                </span>
                <span className="truncate font-mono text-xs text-emerald-700/90 dark:text-emerald-300/90">
                  {saved.apiKeyHint}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingApiKey(true);
                    setApiKey("");
                  }}
                  className="rounded-md border border-[var(--line-strong)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                >
                  Replace
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClearApiKey(true);
                    setApiKey("");
                    setTestResult(null);
                  }}
                  className="rounded-md px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : clearApiKey && hasSavedKey ? (
            <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 dark:border-amber-900/70 dark:bg-amber-950/30">
              <span className="text-xs font-medium text-amber-800 dark:text-amber-200">
                Stored key ({saved.apiKeyHint}) will be removed when you click Save Settings.
              </span>
              <button
                type="button"
                onClick={() => setClearApiKey(false)}
                className="shrink-0 rounded-md border border-amber-300 bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100/70 dark:border-amber-800 dark:text-amber-200"
              >
                Undo
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <input
                id="llm-api-key"
                type="password"
                autoFocus={editingApiKey}
                value={apiKey}
                onChange={(event) => {
                  setApiKey(event.target.value);
                  if (event.target.value) setClearApiKey(false);
                }}
                placeholder={
                  hasSavedKey
                    ? `Enter a new API key to replace ${saved.apiKeyHint}`
                    : "Enter API key"
                }
                autoComplete="off"
                className="w-full rounded-lg border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 py-2 font-mono text-sm text-[var(--ink)] focus:border-[var(--primary)] focus:outline-none"
              />
              {editingApiKey && hasSavedKey ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingApiKey(false);
                    setApiKey("");
                  }}
                  className="text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  Cancel replacement and keep {saved.apiKeyHint}
                </button>
              ) : null}
            </div>
          )}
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
