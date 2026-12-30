import type { z } from "zod";
import {
  buildLlmErrorHint,
  LlmError,
  parseProviderErrorBody,
} from "./errors";
import { parseJsonWithSchema } from "./json";
import type {
  LlmClient,
  LlmConfig,
  LlmGenerateOptions,
  LlmMessage,
  LlmProviderId,
} from "./types";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com";
const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";

export type FetchLike = typeof fetch;

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function splitSystemMessages(messages: LlmMessage[]): {
  system: string;
  conversation: LlmMessage[];
} {
  const systemParts: string[] = [];
  const conversation: LlmMessage[] = [];
  for (const message of messages) {
    if (message.role === "system") {
      systemParts.push(message.content);
    } else {
      conversation.push(message);
    }
  }
  return { system: systemParts.join("\n\n").trim(), conversation };
}

function withJsonInstruction(options: LlmGenerateOptions): LlmGenerateOptions {
  return {
    ...options,
    messages: [
      {
        role: "system",
        content:
          "Return only valid JSON matching the requested schema. Do not wrap in commentary.",
      },
      ...options.messages,
    ],
  };
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    return (await response.text()).trim();
  } catch {
    return "";
  }
}

async function postJson(
  provider: LlmProviderId,
  fetchFn: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? `Request timed out after ${timeoutMs}ms.`
        : `Network request failed: ${error instanceof Error ? error.message : String(error)}`;
    const hint = buildLlmErrorHint(undefined, undefined, undefined, message, url);
    throw new LlmError(provider, message, { hint, cause: error });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const rawDetail = await readErrorBody(response);
    const parsed = parseProviderErrorBody(rawDetail);
    const errorCode = parsed.code ?? parsed.type;
    const hint = buildLlmErrorHint(
      response.status,
      parsed.code,
      parsed.type,
      parsed.message,
      url,
    );
    const label = errorCode ? ` (${errorCode})` : "";
    throw new LlmError(
      provider,
      `HTTP ${response.status}${label} from ${provider}${parsed.message ? `: ${parsed.message}` : ""}`,
      { status: response.status, code: errorCode, hint },
    );
  }

  try {
    return await response.json();
  } catch (error) {
    throw new LlmError(provider, "Provider returned non-JSON HTTP response.", {
      cause: error,
    });
  }
}

function makeClient(
  provider: LlmProviderId,
  model: string,
  generateText: (options: LlmGenerateOptions) => Promise<string>,
): LlmClient {
  return {
    provider,
    model,
    generateText,
    async generateJson<T>(
      options: LlmGenerateOptions,
      schema: z.ZodType<T>,
    ): Promise<T> {
      const raw = await generateText(withJsonInstruction(options));
      return parseJsonWithSchema(provider, raw, schema);
    },
  };
}

export function createOpenAiCompatibleClient(
  config: LlmConfig,
  fetchFn: FetchLike = fetch,
): LlmClient {
  const provider: LlmProviderId = "openai_compatible";
  const model = config.model.trim();
  if (!model) {
    throw new LlmError(provider, "Model name is required.");
  }

  const baseUrl = stripTrailingSlash(config.baseUrl ?? DEFAULT_OPENAI_BASE_URL);
  const endpoint = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {};
  if (config.apiKey?.trim()) {
    headers.authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const usesCompletionTokens =
    baseUrl.includes("api.openai.com") && /^(gpt-5|o1|o3|o4)/i.test(model);

  return makeClient(provider, model, async (options) => {
    const data = (await postJson(provider, fetchFn, endpoint, headers, {
      model,
      messages: options.messages,
      ...(!usesCompletionTokens && options.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
      ...(options.maxTokens !== undefined
        ? usesCompletionTokens
          ? { max_completion_tokens: options.maxTokens }
          : { max_tokens: options.maxTokens }
        : {}),
    })) as {
      choices?: Array<{
        message?: { content?: string | Array<{ text?: string }> };
      }>;
    };

    const content = data.choices?.[0]?.message?.content;
    if (typeof content === "string") {
      return content;
    }
    if (Array.isArray(content)) {
      return content
        .map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("");
    }
    throw new LlmError(provider, "Response did not include message content.");
  });
}

export function createAnthropicClient(
  config: LlmConfig,
  fetchFn: FetchLike = fetch,
): LlmClient {
  const provider: LlmProviderId = "anthropic";
  const model = config.model.trim();
  if (!model) {
    throw new LlmError(provider, "Model name is required.");
  }
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new LlmError(provider, "Anthropic API key is required.");
  }

  const baseUrl = stripTrailingSlash(
    config.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL,
  );
  const endpoint = baseUrl.endsWith("/v1")
    ? `${baseUrl}/messages`
    : `${baseUrl}/v1/messages`;

  return makeClient(provider, model, async (options) => {
    const { system, conversation } = splitSystemMessages(options.messages);
    const data = (await postJson(
      provider,
      fetchFn,
      endpoint,
      {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      {
        model,
        max_tokens: options.maxTokens ?? 4096,
        ...(system ? { system } : {}),
        ...(options.temperature !== undefined
          ? { temperature: options.temperature }
          : {}),
        messages: conversation.map((msg) => ({
          role: msg.role === "assistant" ? "assistant" : "user",
          content: msg.content,
        })),
      },
    )) as {
      content?: Array<{ type?: string; text?: string }>;
    };

    const text = (data.content ?? [])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("");

    if (!text) {
      throw new LlmError(provider, "Anthropic response contained no text blocks.");
    }
    return text;
  });
}

export function createGeminiClient(
  config: LlmConfig,
  fetchFn: FetchLike = fetch,
): LlmClient {
  const provider: LlmProviderId = "gemini";
  const model = config.model.trim();
  if (!model) {
    throw new LlmError(provider, "Model name is required.");
  }
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new LlmError(provider, "Gemini API key is required.");
  }

  const baseUrl = stripTrailingSlash(config.baseUrl ?? DEFAULT_GEMINI_BASE_URL);
  const modelPath = model.startsWith("models/") ? model : `models/${model}`;
  const versionPrefix = baseUrl.endsWith("/v1beta") || baseUrl.endsWith("/v1")
    ? baseUrl
    : `${baseUrl}/v1beta`;
  const endpoint = `${versionPrefix}/${modelPath}:generateContent`;

  return makeClient(provider, model, async (options) => {
    const { system, conversation } = splitSystemMessages(options.messages);
    const generationConfig: Record<string, number> = {};
    if (options.temperature !== undefined) {
      generationConfig.temperature = options.temperature;
    }
    if (options.maxTokens !== undefined) {
      generationConfig.maxOutputTokens = options.maxTokens;
    }

    const data = (await postJson(
      provider,
      fetchFn,
      endpoint,
      {
        "x-goog-api-key": apiKey,
      },
      {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: conversation.map((msg) => ({
          role: msg.role === "assistant" ? "model" : "user",
          parts: [{ text: msg.content }],
        })),
        ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
      },
    )) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .join("");

    if (!text) {
      throw new LlmError(provider, "Gemini response contained no text output.");
    }
    return text;
  });
}
