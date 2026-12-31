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
  type ProposalTheme,
} from "@/lib/export/proposal";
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
    case "pdf-html": {
      const autoPrint = request.nextUrl.searchParams.get("print") === "1";
      const rawTheme = request.nextUrl.searchParams.get("theme");
      const clean = request.nextUrl.searchParams.get("clean") === "1";
      const theme: ProposalTheme =
        rawTheme === "technical" || rawTheme === "classic" ? rawTheme : "executive";
      const brand = loadBrandConfig();
      const html = buildPrintableProposalHtml(rfp, sections, autoPrint, theme, {
        clean,
        brand,
      });
      return new NextResponse(html, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
        },
      });
    }
    case "pdf": {
      const rawTheme = request.nextUrl.searchParams.get("theme");
      const download = request.nextUrl.searchParams.get("download") === "1";
      const clean = request.nextUrl.searchParams.get("clean") === "1";
      const volume = request.nextUrl.searchParams.get("volume") ?? "all";
      const theme: ProposalTheme =
        rawTheme === "technical" || rawTheme === "classic" ? rawTheme : "executive";

      if (volume === "attachments") {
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
          await empty.save(),
          selected,
        );
        return new NextResponse(new Uint8Array(merged.bytes), {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": `${download ? "attachment" : "inline"}; filename="${slug}-attachments.pdf"`,
          },
        });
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
      const brand = loadBrandConfig();

      const html = buildPrintableProposalHtml(
        rfpForVolume,
        filteredSections,
        false,
        theme,
        { clean, brand, volumeTitle },
      ).replace(/<div class="no-print">[\s\S]*?<\/div>/, "");
      const browserBaseUrl = process.env.BROWSER_FETCH_URL?.trim();
      if (browserBaseUrl) {
        try {
          const pdfRes = await fetch(new URL("/pdf", browserBaseUrl).toString(), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ html }),
            signal: AbortSignal.timeout(25_000),
          });
          if (pdfRes.ok) {
            let outputBytes = new Uint8Array(await pdfRes.arrayBuffer());
            const includeAttachments =
              volume === "all" &&
              request.nextUrl.searchParams.get("includeAttachments") === "1";
            if (includeAttachments) {
              const selected = listLibraryAttachments().filter(
                (att) => att.includeByDefault,
              );
              if (selected.length > 0) {
                const merged = await mergeProposalPdfWithAttachments(
                  outputBytes,
                  selected,
                );
                outputBytes = new Uint8Array(merged.bytes);
              }
            }
            const suffix = volume === "all" ? "proposal" : volume;
            return new NextResponse(outputBytes, {
              status: 200,
              headers: {
                "content-type": "application/pdf",
                "content-disposition": `${download ? "attachment" : "inline"}; filename="${slug}-${suffix}.pdf"`,
              },
            });
          }
        } catch (err) {
          console.error("Headless PDF render failed, falling back to print HTML:", err);
        }
      }
      const fallbackHtml = buildPrintableProposalHtml(
        rfpForVolume,
        filteredSections,
        true,
        theme,
        { clean, brand, volumeTitle },
      );
      return new NextResponse(fallbackHtml, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
        },
      });
    }
    default:
      return NextResponse.json(
        { error: `Unsupported format: ${format}` },
        { status: 400 },
      );
  }
}
