import {
  createAnthropicClient,
  createGeminiClient,
  createOpenAiCompatibleClient,
  type FetchLike,
} from "./adapters";
import type { LlmClient, LlmConfig } from "./types";

export { LlmError } from "./errors";
export { extractJsonString, parseJsonWithSchema } from "./json";
export {
  getDefaultLlmConfig,
  LLM_PROVIDERS,
  llmConfigSchema,
  type LlmClient,
  type LlmConfig,
  type LlmGenerateOptions,
  type LlmMessage,
  type LlmProviderId,
} from "./types";

export function createLlmClient(
  config: LlmConfig,
  fetchFn: FetchLike = fetch,
): LlmClient {
  switch (config.provider) {
    case "openai_compatible":
      return createOpenAiCompatibleClient(config, fetchFn);
    case "anthropic":
      return createAnthropicClient(config, fetchFn);
    case "gemini":
      return createGeminiClient(config, fetchFn);
  }
}
