import crypto from "node:crypto";
import { z } from "zod";

export const AUTH_MODES = ["none", "local", "proxy"] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

const authModeSchema = z.enum(AUTH_MODES).catch("none");

export interface AuthConfig {
  mode: AuthMode;
  adminPassword: string;
  sessionSecret: string;
  proxyUserHeader: string;
}

export interface AuthSession {
  authenticated: boolean;
  mode: AuthMode;
  user: string | null;
}

export function getAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  return {
    mode: authModeSchema.parse(env.AUTH_MODE),
    adminPassword: env.AUTH_ADMIN_PASSWORD ?? "",
    sessionSecret: env.AUTH_SESSION_SECRET ?? "",
    proxyUserHeader: env.AUTH_PROXY_USER_HEADER ?? "Remote-User",
  };
}

export function verifyPassword(candidate: string, expected: string): boolean {
  if (!expected) return false;
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(secret: string, expiresAtMs: number): string {
  const payload = String(expiresAtMs);
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!token || !secret) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;

  const expiresAtMs = Number(payload);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return false;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveAuthSession(
  headers: Headers,
  cookies: { get(name: string): { value: string } | undefined },
  config: AuthConfig = getAuthConfig(),
): AuthSession {
  if (config.mode === "none") {
    return { authenticated: true, mode: "none", user: "local" };
  }

  if (config.mode === "proxy") {
    const proxyUser = headers.get(config.proxyUserHeader)?.trim() || null;
    return {
      authenticated: Boolean(proxyUser),
      mode: "proxy",
      user: proxyUser,
    };
  }

  const token = cookies.get("rfp_session")?.value;
  const ok = verifySessionToken(token, config.sessionSecret);
  return {
    authenticated: ok,
    mode: "local",
    user: ok ? "admin" : null,
  };
}
