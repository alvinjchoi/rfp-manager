import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, openDatabase, type DatabaseHandle } from "@/db";
import {
  getPublicLlmSettings,
  loadLlmSettingsRecord,
  saveLlmSettings,
  resolveLlmTestConfig,
} from "./settings";

const tempDirs: string[] = [];
const handles: DatabaseHandle[] = [];

function createTestDb(): DatabaseHandle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rfp-llm-settings-"));
  tempDirs.push(dir);
  const handle = openDatabase(path.join(dir, "test.db"));
  handles.push(handle);
  applyMigrations(handle);
  return handle;
}

afterEach(() => {
  while (handles.length > 0) {
    handles.pop()?.sqlite.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("LLM settings store", () => {
  it("falls back to env defaults and masks API keys", () => {
    const db = createTestDb();
    const pub = getPublicLlmSettings(db, {
      LLM_PROVIDER: "anthropic",
      LLM_MODEL: "claude-sonnet-4-20250514",
      LLM_API_KEY: "sk-ant-1234567890",
    });

    expect(pub.source).toBe("env");
    expect(pub.provider).toBe("anthropic");
    expect(pub.hasApiKey).toBe(true);
    expect(pub.apiKeyHint).toBe("sk-••••7890");
    expect(JSON.stringify(pub)).not.toContain("1234567890");
  });

  it("preserves stored API key on partial update and clears it explicitly", () => {
    const db = createTestDb();
    saveLlmSettings(
      {
        provider: "gemini",
        model: "gemini-2.5-flash",
        apiKey: "gm-abcdefgh1234",
      },
      db,
      {},
    );

    const updated = saveLlmSettings(
      {
        provider: "gemini",
        model: "gemini-2.5-pro",
      },
      db,
      {},
    );
    expect(updated.source).toBe("database");
    expect(updated.model).toBe("gemini-2.5-pro");
    expect(updated.hasApiKey).toBe(true);
    expect(loadLlmSettingsRecord(db, {}).config.apiKey).toBe("gm-abcdefgh1234");

    const cleared = saveLlmSettings(
      {
        provider: "gemini",
        model: "gemini-2.5-pro",
        clearApiKey: true,
      },
      db,
      {},
    );
    expect(cleared.hasApiKey).toBe(false);
    expect(loadLlmSettingsRecord(db, {}).config.apiKey).toBeUndefined();
  });

  it.each([
    "https://other.example/v1",
    "https://one.example/other",
    "https://one.example:444/v1",
    "http://one.example/v1",
    undefined,
  ])("never reuses an existing key for %s", (baseUrl) => {
    const db = createTestDb();
    const provider = "openai_compatible";
    const env = { LLM_API_KEY: "fixture", LLM_BASE_URL: "https://one.example/v1" };
    expect(resolveLlmTestConfig({ provider, baseUrl }, db, env).apiKey).toBeUndefined();
    saveLlmSettings({ provider, baseUrl: env.LLM_BASE_URL }, db, env);
    expect(resolveLlmTestConfig({ provider, baseUrl }, db, env).apiKey).toBeUndefined();
    expect(saveLlmSettings({ provider, baseUrl }, db, env).hasApiKey).toBe(false);
  });

  it("keeps a key on the same endpoint and honors replacement or removal", () => {
    const db = createTestDb();
    const env = { LLM_API_KEY: "fixture" };
    const input = { provider: "openai_compatible" as const, baseUrl: "https://api.openai.com/v1/" };
    expect(resolveLlmTestConfig(input, db, env).apiKey).toBe("fixture");
    expect(resolveLlmTestConfig({ ...input, provider: "gemini" }, db, env).apiKey).toBeUndefined();
    expect(resolveLlmTestConfig({ ...input, clearApiKey: true }, db, env).apiKey).toBeUndefined();
    expect(resolveLlmTestConfig({ ...input, baseUrl: "https://other.example", apiKey: "new" }, db, env).apiKey).toBe("new");
  });

  it.each(["https://user:secret@example.com", "https://example.com/?key=secret", "https://example.com/#fragment"])(
    "rejects credentials and request parameters in base URLs",
    (baseUrl) => {
      const db = createTestDb();
      expect(() => saveLlmSettings({ provider: "anthropic", baseUrl }, db, {})).toThrow();
    },
  );
});
