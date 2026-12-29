import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  resolveAuthSession,
  verifyPassword,
  verifySessionToken,
} from "./index";

const emptyCookies = { get: () => undefined };

describe("auth helpers", () => {
  it("allows requests in none mode", () => {
    const session = resolveAuthSession(new Headers(), emptyCookies, {
      mode: "none",
      adminPassword: "",
      sessionSecret: "",
      proxyUserHeader: "Remote-User",
    });
    expect(session).toEqual({ authenticated: true, mode: "none", user: "local" });
  });

  it("validates reverse-proxy user header in proxy mode", () => {
    const config = {
      mode: "proxy" as const,
      adminPassword: "",
      sessionSecret: "",
      proxyUserHeader: "Remote-User",
    };

    expect(resolveAuthSession(new Headers(), emptyCookies, config)).toEqual({
      authenticated: false,
      mode: "proxy",
      user: null,
    });

    const headers = new Headers({ "Remote-User": "alvin" });
    expect(resolveAuthSession(headers, emptyCookies, config)).toEqual({
      authenticated: true,
      mode: "proxy",
      user: "alvin",
    });
  });

  it("verifies passwords and signed session tokens in local mode", () => {
    expect(verifyPassword("secret", "secret")).toBe(true);
    expect(verifyPassword("wrong", "secret")).toBe(false);
    expect(verifyPassword("", "")).toBe(false);

    const token = createSessionToken("session-secret", 2_000);
    expect(verifySessionToken(token, "session-secret", 1_000)).toBe(true);
    expect(verifySessionToken(token, "session-secret", 2_000)).toBe(false);
    expect(verifySessionToken(token, "other-secret", 1_000)).toBe(false);
    expect(verifySessionToken(`${token}x`, "session-secret", 1_000)).toBe(false);
  });
});
