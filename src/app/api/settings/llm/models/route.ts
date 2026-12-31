import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { buildLlmErrorHint, parseProviderErrorBody } from "@/lib/llm/errors";
import { llmBaseUrl } from "@/lib/llm/endpoints";
import { resolveLlmTestConfig } from "@/lib/llm/settings";

export const dynamic = "force-dynamic";

const OPENAI_NON_CHAT_RE =
  /(embedding|whisper|tts|transcribe|dall-e|gpt-image|sora|moderation|omni-moderation|realtime|audio|babbage|davinci|ada|curie)/i;

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  let body: unknown = null;
  const rawText = await request.text();
  if (rawText.trim()) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  }

  let config;
  try {
    config = body
      ? resolveLlmTestConfig(body as Parameters<typeof resolveLlmTestConfig>[0])
      : null;
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    throw error;
  }

  if (!config) {
    return NextResponse.json(
      { ok: false, error: "Request body is required." },
      { status: 400 },
    );
  }

  const baseUrl = llmBaseUrl(config);
  const apiKey = config.apiKey?.trim();
  let endpoint: string;
  const headers: Record<string, string> = {};

  if (config.provider === "anthropic") {
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "Anthropic API key is required to list models." },
        { status: 400 },
      );
    }
    endpoint = baseUrl.endsWith("/v1")
      ? `${baseUrl}/models`
      : `${baseUrl}/v1/models`;
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (config.provider === "gemini") {
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "Gemini API key is required to list models." },
        { status: 400 },
      );
    }
    const versionPrefix =
      baseUrl.endsWith("/v1beta") || baseUrl.endsWith("/v1")
        ? baseUrl
        : `${baseUrl}/v1beta`;
    endpoint = `${versionPrefix}/models?pageSize=200`;
    headers["x-goog-api-key"] = apiKey;
  } else {
    endpoint = `${baseUrl}/models`;
    if (apiKey) {
      headers.authorization = `Bearer ${apiKey}`;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const page = new URL(endpoint);
    const cursors = new Set<string>();
    const byId = new Map<string, { id: string; label: string }>();
    while (true) {
      const res = await fetch(page.toString(), {
        redirect: "error",
        method: "GET",
        headers,
        signal: controller.signal,
      });
      if (!res.ok) {
        const parsed = parseProviderErrorBody(await res.text(), apiKey);
        const code = parsed.code ?? parsed.type;
        const hint = buildLlmErrorHint(
          res.status,
          parsed.code,
          parsed.type,
          parsed.message,
          endpoint,
        );
        return NextResponse.json(
          {
            ok: false,
            status: res.status,
            code,
            hint,
            error: `HTTP ${res.status}${code ? ` (${code})` : ""}${parsed.message ? `: ${parsed.message}` : ""}`,
          },
          { status: 502 },
        );
      }

      const payload = (await res.json()) as {
        has_more?: boolean;
        last_id?: string;
        nextPageToken?: string;
        data?: Array<{ id?: string; display_name?: string }>;
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
      };

      let models: Array<{ id: string; label: string }>;
      if (config.provider === "gemini") {
        models = (payload.models ?? [])
          .filter((m) =>
            (m.supportedGenerationMethods ?? []).includes("generateContent"),
          )
          .map((m) => {
            const id = (m.name ?? "").replace(/^models\//, "").trim();
            return { id, label: m.displayName?.trim() ? `${id} — ${m.displayName.trim()}` : id };
          })
          .filter((m) => Boolean(m.id));
      } else {
        const isOfficialOpenAi = page.hostname === "api.openai.com";
        models = (payload.data ?? [])
          .map((m) => ({
            id: (m.id ?? "").trim(),
            label: m.display_name?.trim()
              ? `${m.id?.trim()} — ${m.display_name.trim()}`
              : (m.id ?? "").trim(),
          }))
          .filter((m) => Boolean(m.id))
          .filter((m) => !isOfficialOpenAi || !OPENAI_NON_CHAT_RE.test(m.id));
      }
      for (const model of models) byId.set(model.id, model);

      const gemini = config.provider === "gemini";
      const cursor = gemini ? payload.nextPageToken : payload.last_id;
      if (gemini ? !cursor : !payload.has_more) break;
      if (!cursor || cursors.has(cursor) || cursors.size >= 99) {
        return NextResponse.json(
          { ok: false, error: "Incomplete model list. Provider pagination did not finish." },
          { status: 502 },
        );
      }
      cursors.add(cursor);
      page.searchParams.set(gemini ? "pageToken" : "after_id", cursor);
    }
    const models = Array.from(byId.values());
    models.sort((a, b) => a.id.localeCompare(b.id));
    return NextResponse.json({ ok: true, models });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Request timed out after 15000ms."
        : `Network request failed: ${error instanceof Error ? error.message : String(error)}`;
    const hint = buildLlmErrorHint(undefined, undefined, undefined, message, endpoint);
    return NextResponse.json({ ok: false, hint, error: message }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
