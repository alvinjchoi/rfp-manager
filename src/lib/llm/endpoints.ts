import type { LlmProviderId } from "./types";

export const DEFAULT_BASE_URLS = {
  openai_compatible: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com",
} as const;

type Endpoint = { provider: LlmProviderId; baseUrl?: string };

export function llmBaseUrl({ provider, baseUrl }: Endpoint) {
  return (baseUrl?.trim() || DEFAULT_BASE_URLS[provider]).replace(/\/+$/, "");
}

export function sameEndpoint(a: Endpoint, b: Endpoint) {
  return a.provider === b.provider && llmBaseUrl(a) === llmBaseUrl(b);
}
