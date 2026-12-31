import { PDFArray, PDFDict, PDFDocument, PDFName } from "pdf-lib";

// Chromium writes internal HTML links as named PDF destinations. Resolve the
// heading's actual page after pagination, including any split tables or lists.
export async function readContentsPages(bytes: Uint8Array, count: number) {
  const pdf = await PDFDocument.load(bytes);
  const destinations = pdf.catalog.lookup(PDFName.of("Dests"), PDFDict);
  const numbers = new Map(pdf.getPages().map((page, i) => [page.ref.toString(), i + 1]));
  return Array.from({ length: count }, (_, i) => {
    const target = destinations.lookup(PDFName.of(`entry-${i}`), PDFArray);
    const page = numbers.get(target.get(0).toString());
    if (!page) throw new Error("Missing proposal heading destination");
    return page;
  });
}

export async function renderPdf(baseUrl: string, html: string) {
  const response = await fetch(new URL("/pdf", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ html }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`PDF renderer returned ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
