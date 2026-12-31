import type { LlmProviderId } from "./types";

export class LlmError extends Error {
  readonly provider: LlmProviderId;
  readonly status?: number;
  readonly code?: string;
  readonly hint?: string;

  constructor(
    provider: LlmProviderId,
    message: string,
    options?: { status?: number; code?: string; hint?: string; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "LlmError";
    this.provider = provider;
    this.status = options?.status;
    this.code = options?.code;
    this.hint = options?.hint;
  }
}

export interface ParsedProviderError {
  message: string;
  code?: string;
  type?: string;
}

export function parseProviderErrorBody(raw: string, key?: string): ParsedProviderError {
  const trimmed = (key ? raw.replaceAll(key, "[redacted]") : raw).trim();
  if (!trimmed) return { message: "" };

  try {
    const parsed = JSON.parse(trimmed) as {
      error?:
        | { message?: unknown; code?: unknown; type?: unknown; status?: unknown }
        | string;
      message?: unknown;
    };
    if (typeof parsed.error === "string") {
      return { message: parsed.error.trim().slice(0, 400) };
    }
    const err = parsed.error;
    if (err && typeof err === "object") {
      const message =
        typeof err.message === "string"
          ? err.message.trim().slice(0, 400)
          : trimmed.slice(0, 400);
      const code =
        typeof err.code === "string"
          ? err.code
          : typeof err.status === "string"
            ? err.status
            : undefined;
      const type = typeof err.type === "string" ? err.type : undefined;
      return { message, code, type };
    }
    if (typeof parsed.message === "string") {
      return { message: parsed.message.trim().slice(0, 400) };
    }
  } catch {
    // Non-JSON error body; fall through to raw snippet.
  }

  return { message: trimmed.slice(0, 400) };
}

export function buildLlmErrorHint(
  status: number | undefined,
  code: string | undefined,
  type: string | undefined,
  message: string,
  baseUrl?: string,
): string | undefined {
  const codeLower = (code ?? "").toLowerCase();
  const typeLower = (type ?? "").toLowerCase();
  const msgLower = message.toLowerCase();

  if (status === 429) {
    if (codeLower === "organization_spend_limit_exceeded" || msgLower.includes("enforced spend limit")) {
      return "Your organization's enforced monthly spend limit was reached. Even if you have unused prepaid or promo credits, requests stay blocked until you raise the limit in your provider's Limits settings.";
    }
    if (
      codeLower === "insufficient_quota" ||
      typeLower === "insufficient_quota" ||
      codeLower === "billing_hard_limit_reached" ||
      codeLower === "credit_balance_exhausted" ||
      msgLower.includes("quota") ||
      msgLower.includes("credit balance")
    ) {
      return "Quota or billing credits are exhausted (this is not a temporary rate limit). Check your billing balance, credit expiration, and monthly spend cap.";
    }
    return "Rate limit hit (too many requests or tokens per minute). Wait a minute and retry, or reduce request concurrency.";
  }

  if (status === 401) {
    return "Authentication failed. Verify that the API key is valid, not revoked, and matches the selected provider.";
  }
  if (status === 403) {
    return "Access denied. Check project permissions, allowed models, or regional restrictions for this API key.";
  }
  if (status === 404) {
    return "Endpoint or model not found. Verify the Base URL and make sure the Model Name belongs to the selected provider.";
  }
  if (status === undefined && msgLower.includes("network request failed")) {
    if (baseUrl && /localhost|127\.0\.0\.1/.test(baseUrl)) {
      return `Could not reach local server (${baseUrl}) from this environment. For hosted APIs like OpenAI, select the OpenAI Base URL preset (https://api.openai.com/v1).`;
    }
    return "Network connection failed. Verify the Base URL and outbound internet access.";
  }

  return undefined;
}
