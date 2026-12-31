import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/auth/server", () => ({ requireApiAuth: async () => null }));
vi.mock("@/lib/llm/settings", () => ({
  loadLlmSettingsRecord: () => ({
    config: { provider: "openai_compatible", model: "gpt-5.4", apiKey: "fixture" },
  }),
}));

afterEach(() => vi.unstubAllGlobals());

function testConnection() {
  return POST(new NextRequest("http://localhost/api/settings/llm/test", { method: "POST" }));
}

describe("connection test", () => {
  it("checks the active model and does not expose a provider's echoed key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      error: { code: "insufficient_quota", message: "Quota error for fixture" },
    }, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await (await testConnection()).json();
    expect(result).toMatchObject({ ok: false, status: 429, code: "insufficient_quota" });
    expect(result.hint).toMatch(/billing credits/i);
    expect(JSON.stringify(result)).not.toContain("fixture");
  });

  it("reports success only for a nonempty reply", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: " " } }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: "READY" } }] }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await testConnection()).status).toBe(502);
    expect(await (await testConnection()).json()).toMatchObject({
      ok: true, model: "gpt-5.4", reply: "READY",
    });
  });
});
