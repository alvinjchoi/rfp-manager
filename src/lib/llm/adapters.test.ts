import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLlmClient, LlmError, parseJsonWithSchema } from "./index";

describe("LLM adapters", () => {
  it("calls OpenAI-compatible chat completions without requiring an API key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "READY" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const client = createLlmClient(
      {
        provider: "openai_compatible",
        baseUrl: "http://localhost:11434/v1/",
        model: "llama3.1:8b",
      },
      fetchMock,
    );

    const text = await client.generateText({
      messages: [{ role: "user", content: "hi" }],
      temperature: 0,
    });

    expect(text).toBe("READY");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBeUndefined();
  });

  it("calls Anthropic Messages API with system separation and x-api-key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [{ type: "text", text: '```json\n{"score": 92}\n```' }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const client = createLlmClient(
      {
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        apiKey: "sk-ant-test",
      },
      fetchMock,
    );

    const parsed = await client.generateJson(
      {
        messages: [
          { role: "system", content: "Be strict." },
          { role: "user", content: "Score this." },
        ],
      },
      z.object({ score: z.number() }),
    );

    expect(parsed).toEqual({ score: 92 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-test");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(String(init?.body)) as {
      system: string;
      messages: Array<{ role: string }>;
    };
    expect(body.system).toContain("Be strict.");
    expect(body.messages.every((m) => m.role !== "system")).toBe(true);
  });

  it("calls Gemini API using x-goog-api-key header instead of query params", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: "READY" }] } },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const client = createLlmClient(
      {
        provider: "gemini",
        model: "gemini-2.5-flash",
        apiKey: "gm-secret-key",
      },
      fetchMock,
    );

    const text = await client.generateText({
      messages: [
        { role: "system", content: "System rule." },
        { role: "assistant", content: "Prev." },
        { role: "user", content: "Next." },
      ],
    });

    expect(text).toBe("READY");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    expect(String(url)).not.toContain("gm-secret-key");
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("gm-secret-key");
    const body = JSON.parse(String(init?.body)) as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string }>;
    };
    expect(body.systemInstruction.parts[0]?.text).toBe("System rule.");
    expect(body.contents.map((c) => c.role)).toEqual(["model", "user"]);
  });

  it("raises LlmError on HTTP failures and invalid JSON", async () => {
    const failingFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Unauthorized", { status: 401 }),
    );
    const client = createLlmClient(
      { provider: "anthropic", model: "claude", apiKey: "bad" },
      failingFetch,
    );

    await expect(
      client.generateText({ messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toThrow(LlmError);

    expect(() =>
      parseJsonWithSchema("gemini", "not json", z.object({ ok: z.boolean() })),
    ).toThrow(LlmError);
  });
});
