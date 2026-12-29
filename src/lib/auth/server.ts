import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { resolveAuthSession } from "./index";

export async function requireApiAuth(): Promise<NextResponse | null> {
  const [reqHeaders, reqCookies] = await Promise.all([headers(), cookies()]);
  const session = resolveAuthSession(reqHeaders, reqCookies);
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
