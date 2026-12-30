import { NextRequest, NextResponse } from "next/server";
import { ATTACHMENT_CATEGORIES, type AttachmentCategory } from "@/db/schema";
import {
  listLibraryAttachments,
  saveLibraryAttachment,
} from "@/lib/attachments/repository";
import { requireApiAuth } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;

  return NextResponse.json({ attachments: listLibraryAttachments() });
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file field" }, { status: 400 });
  }

  const rawTitle = String(formData.get("title") ?? "").trim();
  const rawCategory = String(formData.get("category") ?? "other").trim();
  const category: AttachmentCategory = (
    ATTACHMENT_CATEGORIES as readonly string[]
  ).includes(rawCategory)
    ? (rawCategory as AttachmentCategory)
    : "other";
  const includeByDefault = formData.get("includeByDefault") === "true" || formData.get("includeByDefault") === "1";

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const attachment = await saveLibraryAttachment({
      title: rawTitle || file.name.replace(/\.pdf$/i, ""),
      category,
      filename: file.name,
      bytes,
      includeByDefault,
    });
    return NextResponse.json({ attachment }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload failed" },
      { status: 400 },
    );
  }
}
