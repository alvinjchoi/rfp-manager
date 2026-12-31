import { importSubmittedCopy } from "@/lib/rfps/submitted-copy";
import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/server";
import { getRfpById, updateRfp } from "@/lib/rfps/repository";
import {
  deleteSubmittedPdf,
  getSubmittedPdfBuffer,
  getSubmittedPdfMeta,
  saveSubmittedPdf,
  readSubmittedVolume,
} from "@/lib/rfps/submitted-pdf";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  if (request.nextUrl.searchParams.get("meta") === "1") {
    return NextResponse.json({ file: getSubmittedPdfMeta(id) });
  }

  const volume = request.nextUrl.searchParams.get("volume");
  if (volume) {
    const bytes = readSubmittedVolume(id, volume);
    if (!bytes) return NextResponse.json({error:"Unknown volume"}, {status:404});
    return new NextResponse(new Uint8Array(bytes), {headers:{
      "content-type":"application/pdf", "content-disposition":`attachment; filename="${volume}"`,
      "cache-control":"no-store", "x-content-type-options":"nosniff",
    }});
  }
  const stored = getSubmittedPdfBuffer(id);
  if (!stored) {
    return NextResponse.json({ error: "No submitted PDF uploaded" }, { status: 404 });
  }

  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(stored.bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${stored.meta.filename}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let filename = "submitted-proposal.pdf";
    let bytes: Buffer;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing PDF file" }, { status: 400 });
      }
      filename = file.name || filename;
      bytes = Buffer.from(await file.arrayBuffer());
    } else {
      filename =
        request.nextUrl.searchParams.get("filename") || filename;
      bytes = Buffer.from(await request.arrayBuffer());
    }

    const meta = saveSubmittedPdf(id, filename, bytes);
    updateRfp(id, { docsReady: true });
    const imported = await importSubmittedCopy(id, bytes).catch(() => false);
    return NextResponse.json({ file: meta, imported }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  deleteSubmittedPdf(id);
  return NextResponse.json({ ok: true });
}
