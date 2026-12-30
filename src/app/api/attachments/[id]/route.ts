import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ATTACHMENT_CATEGORIES } from "@/db/schema";
import {
  deleteLibraryAttachment,
  getLibraryAttachmentById,
  readLibraryAttachmentBytes,
  updateLibraryAttachment,
} from "@/lib/attachments/repository";
import { requireApiAuth } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  category: z.enum(ATTACHMENT_CATEGORIES).optional(),
  verified: z.boolean().optional(),
  includeByDefault: z.boolean().optional(),
});

export async function GET(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const meta = getLibraryAttachmentById(id);
  const bytes = meta ? readLibraryAttachmentBytes(id) : null;
  if (!meta || !bytes) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }

  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${meta.filename}"`,
      "x-content-type-options": "nosniff",
    },
  });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const attachment = updateLibraryAttachment(id, parsed.data);
  if (!attachment) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }
  return NextResponse.json({ attachment });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const deleted = deleteLibraryAttachment(id);
  if (!deleted) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
