import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/auth/server", () => ({ requireApiAuth: async () => null }));
vi.mock("@/lib/llm/settings", () => ({ resolveLlmTestConfig: (input: unknown) => input }));

afterEach(() => vi.unstubAllGlobals());

function models(provider: string) {
  return POST(new NextRequest("http://localhost/api/settings/llm/models", {
    method: "POST",
    body: JSON.stringify({ provider, apiKey: "fixture" }),
  }));
}

describe("model listing", () => {
  it("uses opaque Gemini page tokens on the original endpoint only", async () => {
    const model = (name: string) => ({ name, supportedGenerationMethods: ["generateContent"] });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ models: [model("models/b")], nextPageToken: "next&more" }))
      .mockResolvedValueOnce(Response.json({ models: [model("models/b"), model("models/a")] }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await (await models("gemini")).json();
    expect(result.models).toEqual([{ id: "a", label: "a" }, { id: "b", label: "b" }]);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&pageToken=next%26more",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("uses the Anthropic cursor and rejects repeated pages", async () => {
    const page = { data: [{ id: "one" }], has_more: true, last_id: "one" };
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(page));
    vi.stubGlobal("fetch", fetchMock);
    expect((await models("anthropic")).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://api.anthropic.com/v1/models?after_id=one",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("preserves provider error details without echoing key material", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ error: { message: "Invalid key fixture", code: "invalid_api_key" } }, { status: 401 }),
    ));
    const body = await (await models("openai_compatible")).json();
    expect(body.code).toBe("invalid_api_key");
    expect(body.error).not.toContain("fixture");
  });
});
