import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/db";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    const db = checkDatabaseHealth();
    return NextResponse.json(
      {
        status: db.ok ? "ok" : "degraded",
        db,
      },
      { status: db.ok ? 200 : 503 },
    );
  } catch (error) {
    console.error("Health check failed:", error);
    return NextResponse.json(
      {
        status: "error",
        message: error instanceof Error ? error.message : "Database check failed",
      },
      { status: 500 },
    );
  }
}
