import { NextRequest, NextResponse } from "next/server";
import {
  listLibraryAttachments,
  mergeProposalPdfWithAttachments,
} from "@/lib/attachments/repository";
import { requireApiAuth } from "@/lib/auth/server";
import { listProposalSections } from "@/lib/drafting/repository";
import { loadBrandConfig } from "@/lib/export/brand";
import {
  buildPrintableProposalHtml,
  buildProposalMarkdown,
  buildRequirementsMatrixCsv,
  buildRequirementsMatrixMarkdown,
  getExportReadiness,
  proposalContents,
  type ProposalTheme,
} from "@/lib/export/proposal";
import { readContentsPages, renderPdf } from "@/lib/export/paginate";
import { getRfpById } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "rfp-proposal"
  );
}

export async function GET(request: NextRequest, context: RouteContext) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  const { id } = await context.params;
  const rfp = getRfpById(id);
  if (!rfp) {
    return NextResponse.json({ error: "RFP not found" }, { status: 404 });
  }

  const format = request.nextUrl.searchParams.get("format") ?? "md";
  const sections = listProposalSections(id);
  const slug = safeSlug(rfp.title);

  switch (format) {
    case "md": {
      const content = buildProposalMarkdown(rfp, sections);
      return new NextResponse(content, {
        status: 200,
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          "content-disposition": `attachment; filename="${slug}-proposal.md"`,
        },
      });
    }
    case "matrix-csv": {
      const content = buildRequirementsMatrixCsv(rfp);
      return new NextResponse(content, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${slug}-matrix.csv"`,
        },
      });
    }
    case "matrix-md": {
      const content = buildRequirementsMatrixMarkdown(rfp);
      return new NextResponse(content, {
        status: 200,
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          "content-disposition": `attachment; filename="${slug}-matrix.md"`,
        },
      });
    }
    case "toc":
    case "pdf-html":
    case "pdf": {
      const rawTheme = request.nextUrl.searchParams.get("theme");
      const download = request.nextUrl.searchParams.get("download") === "1";
      const clean = format !== "toc" && (
        request.nextUrl.searchParams.get("draft") !== "1" ||
        request.nextUrl.searchParams.get("clean") === "1"
      );
      const volume = request.nextUrl.searchParams.get("volume") ?? "all";
      const theme: ProposalTheme =
        rawTheme === "technical" || rawTheme === "classic" ? rawTheme : "executive";

      if (volume === "attachments" && format === "pdf") {
        const selected = listLibraryAttachments().filter((att) => att.includeByDefault);
        if (selected.length === 0) {
          return NextResponse.json(
            { error: "No default library attachments selected. Enable them in Master Profile." },
            { status: 400 },
          );
        }
        const { PDFDocument } = await import("pdf-lib");
        const empty = await PDFDocument.create();
        const merged = await mergeProposalPdfWithAttachments(
          await empty.save({ addDefaultPage: false }),
          selected,
        );
        if (merged.mergedCount !== selected.length) {
          return NextResponse.json({ error: "A selected attachment is missing or unreadable." }, { status: 422 });
        }
        return new NextResponse(new Uint8Array(merged.bytes), {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": `${download ? "attachment" : "inline"}; filename="${slug}-attachments.pdf"`,
          },
        });
      }

      // Validate the whole bid before filtering a submission into volumes.
      const readiness = getExportReadiness(sections, rfp);
      if (clean && !readiness.ready) {
        return NextResponse.json({
          error: "Submission blocked. Resolve the open issues in the proposal review panel.",
          issues: readiness.issues.length,
        }, { status: 422 });
      }
      const isCostSection = (title: string) =>
        /commercial|cost volume|pricing/i.test(title);
      const filteredSections =
        volume === "technical"
          ? sections.filter((s) => !isCostSection(s.title))
          : volume === "cost"
            ? sections.filter((s) => isCostSection(s.title))
            : sections;
      const rfpForVolume =
        volume === "cost" ? { ...rfp, requirements: [] } : rfp;
      const volumeTitle =
        volume === "technical"
          ? "TECHNICAL PROPOSAL"
          : volume === "cost"
            ? "COST PROPOSAL"
            : "PROPOSAL RESPONSE";
      const count = proposalContents(rfpForVolume, filteredSections).length;
      if (!filteredSections.some((s) => !s.excluded)) {
        return NextResponse.json({ error: "This volume has no included sections." }, { status: 422 });
      }

      const brand = loadBrandConfig();
      const build = (pages?: number[]) => buildPrintableProposalHtml(
        rfpForVolume, filteredSections, false, theme, { clean, brand, volumeTitle, pages },
      );
      const renderer = process.env.BROWSER_FETCH_URL?.trim();
      const printView = (html: string) => new NextResponse(html, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
          "cache-control": "no-store",
        },
      });
      if (!renderer && !clean && format === "pdf-html") return printView(build());
      if (!renderer) {
        return NextResponse.json({ error: "PDF pagination needs the browser service." }, { status: 503 });
      }
      try {
        const first = await renderPdf(renderer, build());
        const pages = await readContentsPages(first, count);
        if (format === "toc") {
          return NextResponse.json({ pages }, { headers: { "cache-control": "no-store" } });
        }
        const html = build(pages);
        if (format === "pdf-html" && (!clean || !rfp.maxPages)) return printView(html);
        let bytes = await renderPdf(renderer, html);
        const verified = await readContentsPages(bytes, count);
        if (pages.some((page, i) => page !== verified[i])) {
          throw new Error("Proposal pagination changed between passes");
        }
        if (volume === "all" && request.nextUrl.searchParams.get("includeAttachments") === "1") {
          const selected = listLibraryAttachments().filter((att) => att.includeByDefault);
          if (selected.length) {
            const merged = await mergeProposalPdfWithAttachments(bytes, selected);
            if (merged.mergedCount !== selected.length) throw new Error("Missing selected attachments");
            bytes = new Uint8Array(merged.bytes);
          }
        }
        if (clean && rfp.maxPages) {
          const { PDFDocument } = await import("pdf-lib");
          const actual = (await PDFDocument.load(bytes)).getPageCount();
          if (actual > rfp.maxPages) {
            return NextResponse.json({
              error: `This file has ${actual} pages. The recorded limit is ${rfp.maxPages}. Check the scope of the limit and revise the draft before exporting.`,
            }, { status: 422 });
          }
        }
        if (format === "pdf-html") return printView(html);
        const suffix = volume === "technical" || volume === "cost" ? volume : "proposal";
        return new NextResponse(bytes, {
          headers: {
            "content-type": "application/pdf",
            "cache-control": "no-store",
            "content-disposition": `${download ? "attachment" : "inline"}; filename="${slug}-${suffix}${clean ? "" : "-draft"}.pdf"`,
          },
        });
      } catch (error) {
        console.error("Proposal PDF export failed", error);
        return NextResponse.json({ error: "Could not verify the PDF pages or attachments. Check the renderer and retry." }, { status: 503 });
      }
    }
    default:
      return NextResponse.json(
        { error: `Unsupported format: ${format}` },
        { status: 400 },
      );
  }
}
