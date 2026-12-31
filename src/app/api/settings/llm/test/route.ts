import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireApiAuth } from "@/lib/auth/server";
import { createLlmClient, LlmError } from "@/lib/llm";
import { loadLlmSettingsRecord, resolveLlmTestConfig } from "@/lib/llm/settings";

export const dynamic = "force-dynamic";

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
      : loadLlmSettingsRecord().config;
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", issues: error.issues },
        { status: 400 },
      );
    }
    throw error;
  }

  const startedAt = Date.now();
  try {
    const client = createLlmClient(config);
    const reply = await client.generateText({
      messages: [
        { role: "system", content: "Reply briefly." },
        { role: "user", content: "Reply with the exact word: READY" },
      ],
      temperature: 0,
      maxTokens: 128,
    });
    if (!reply.trim()) {
      throw new LlmError(client.provider, "The provider returned an empty reply.", {
        hint: "Check the model's chat support and output limit, then retry.",
      });
    }
    const latencyMs = Date.now() - startedAt;

    return NextResponse.json({
      ok: true,
      provider: client.provider,
      model: client.model,
      latencyMs,
      reply: (config.apiKey ? reply.replaceAll(config.apiKey, "[redacted]") : reply).trim().slice(0, 120),
    });
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    if (error instanceof LlmError) {
      return NextResponse.json(
        {
          ok: false,
          provider: error.provider,
          status: error.status,
          code: error.code,
          hint: error.hint,
          latencyMs,
          error: error.message,
        },
        { status: 502 },
      );
    }
    console.error("LLM connection test failed:", error);
    return NextResponse.json(
      {
        ok: false,
        latencyMs,
        error: "Unexpected error during LLM connection test.",
      },
      { status: 500 },
    );
  }
}
