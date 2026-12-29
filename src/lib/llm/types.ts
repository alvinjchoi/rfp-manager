import { z } from "zod";

export const LLM_PROVIDERS = [
  "openai_compatible",
  "anthropic",
  "gemini",
] as const;

export type LlmProviderId = (typeof LLM_PROVIDERS)[number];

export const llmConfigSchema = z.object({
  provider: z.enum(LLM_PROVIDERS).default("openai_compatible"),
  baseUrl: z.string().url().optional(),
  model: z.string().default(""),
  apiKey: z.string().optional(),
});

export type LlmConfig = z.infer<typeof llmConfigSchema>;

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmGenerateOptions {
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
}

export interface LlmClient {
  readonly provider: LlmProviderId;
  readonly model: string;
  generateText(options: LlmGenerateOptions): Promise<string>;
  generateJson<T>(
    options: LlmGenerateOptions,
    schema: z.ZodType<T>,
  ): Promise<T>;
}

export function getDefaultLlmConfig(
  env: Record<string, string | undefined> = process.env,
): LlmConfig {
  const provider = z
    .enum(LLM_PROVIDERS)
    .catch("openai_compatible")
    .parse(env.LLM_PROVIDER);

  return {
    provider,
    baseUrl: env.LLM_BASE_URL || undefined,
    model: env.LLM_MODEL ?? "",
    apiKey: env.LLM_API_KEY || undefined,
  };
}
