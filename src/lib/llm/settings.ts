import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDatabase, type DatabaseHandle } from "@/db";
import { appSettings } from "@/db/schema";
import {
  getDefaultLlmConfig,
  LLM_PROVIDERS,
  llmConfigSchema,
  type LlmConfig,
} from "./types";

const LLM_SETTINGS_KEY = "llm_config";

export const updateLlmSettingsSchema = z.object({
  provider: z.enum(LLM_PROVIDERS),
  baseUrl: z
    .union([
      z
        .string()
        .trim()
        .url("Enter a valid http(s) URL")
        .refine(
          (val) => val.startsWith("http://") || val.startsWith("https://"),
          "URL must start with http:// or https://",
        ),
      z.literal(""),
      z.null(),
    ])
    .optional()
    .transform((val) => (val ? val : undefined)),
  model: z.string().trim().max(200).default(""),
  apiKey: z.string().trim().max(500).optional(),
  clearApiKey: z.boolean().optional().default(false),
});

export type UpdateLlmSettingsInput = z.input<typeof updateLlmSettingsSchema>;

export interface PublicLlmSettings {
  provider: LlmConfig["provider"];
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  source: "database" | "env";
  updatedAt: number | null;
}

function buildApiKeyHint(apiKey: string | undefined): string | null {
  if (!apiKey) return null;
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return "••••••";
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

export function loadLlmSettingsRecord(
  handle: DatabaseHandle = getDatabase(),
  env: Record<string, string | undefined> = process.env,
): { config: LlmConfig; source: "database" | "env"; updatedAt: number | null } {
  const row = handle.db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, LLM_SETTINGS_KEY))
    .get();

  if (row) {
    try {
      const parsed = llmConfigSchema.parse(JSON.parse(row.valueJson));
      return { config: parsed, source: "database", updatedAt: row.updatedAt };
    } catch {
      // Fall back to environment defaults if stored JSON is corrupted.
    }
  }

  return { config: getDefaultLlmConfig(env), source: "env", updatedAt: null };
}

export function toPublicLlmSettings(record: {
  config: LlmConfig;
  source: "database" | "env";
  updatedAt: number | null;
}): PublicLlmSettings {
  return {
    provider: record.config.provider,
    baseUrl: record.config.baseUrl ?? "",
    model: record.config.model,
    hasApiKey: Boolean(record.config.apiKey?.trim()),
    apiKeyHint: buildApiKeyHint(record.config.apiKey),
    source: record.source,
    updatedAt: record.updatedAt,
  };
}

export function getPublicLlmSettings(
  handle: DatabaseHandle = getDatabase(),
  env: Record<string, string | undefined> = process.env,
): PublicLlmSettings {
  return toPublicLlmSettings(loadLlmSettingsRecord(handle, env));
}

export function saveLlmSettings(
  rawInput: UpdateLlmSettingsInput,
  handle: DatabaseHandle = getDatabase(),
  env: Record<string, string | undefined> = process.env,
): PublicLlmSettings {
  const parsed = updateLlmSettingsSchema.parse(rawInput);
  const existing = loadLlmSettingsRecord(handle, env);

  let apiKey: string | undefined;
  if (parsed.clearApiKey) {
    apiKey = undefined;
  } else if (parsed.apiKey && parsed.apiKey.length > 0) {
    apiKey = parsed.apiKey;
  } else if (existing.config.provider === parsed.provider) {
    // Preserve saved key when user updates model/base URL without re-entering the secret.
    apiKey = existing.config.apiKey;
  } else {
    apiKey = undefined;
  }

  const nextConfig: LlmConfig = {
    provider: parsed.provider,
    baseUrl: parsed.baseUrl,
    model: parsed.model,
    apiKey,
  };
  const updatedAt = Date.now();

  handle.db
    .insert(appSettings)
    .values({
      key: LLM_SETTINGS_KEY,
      valueJson: JSON.stringify(nextConfig),
      updatedAt,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        valueJson: JSON.stringify(nextConfig),
        updatedAt,
      },
    })
    .run();

  return toPublicLlmSettings({
    config: nextConfig,
    source: "database",
    updatedAt,
  });
}

export function resolveLlmTestConfig(
  rawInput: UpdateLlmSettingsInput,
  handle: DatabaseHandle = getDatabase(),
  env: Record<string, string | undefined> = process.env,
): LlmConfig {
  const parsed = updateLlmSettingsSchema.parse(rawInput);
  const existing = loadLlmSettingsRecord(handle, env);

  let apiKey: string | undefined;
  if (parsed.clearApiKey) {
    apiKey = undefined;
  } else if (parsed.apiKey && parsed.apiKey.length > 0) {
    apiKey = parsed.apiKey;
  } else if (existing.config.provider === parsed.provider) {
    apiKey = existing.config.apiKey;
  }

  return {
    provider: parsed.provider,
    baseUrl: parsed.baseUrl,
    model: parsed.model,
    apiKey,
  };
}
