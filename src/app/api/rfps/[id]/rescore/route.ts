import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/server";
import { getRfpById } from "@/lib/rfps/repository";
import { scoreRfpRequirements } from "@/lib/scoring/match";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const existing = getRfpById(id);
  if (!existing) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  try {
    const summary = await scoreRfpRequirements(id);
    const rfp = getRfpById(id);
    return NextResponse.json({ rfp, summary });
  } catch (error) {
    console.error("Failed to rescore RFP requirements:", error);
    return NextResponse.json(
      { error: "Failed to check requirements against Master Profile" },
      { status: 500 },
    );
  }
}
