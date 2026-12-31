import { describe, expect, it, vi } from "vitest";
import {
  deriveIssuerFromUrl,
  deriveTitleFromUrl,
  extractHtmlMetadata,
  fetchRfpUrl,
  isBlockedHostname,
  isBlockedIp,
} from "./url-fetcher";

describe("url-fetcher", () => {
  it("blocks localhost, tailscale, and private IP ranges", () => {
    expect(isBlockedHostname("localhost")).toBe(true);
    expect(isBlockedHostname("private-host.example.ts.net")).toBe(true);
    expect(isBlockedHostname("printer.local")).toBe(true);
    expect(isBlockedHostname("example.org")).toBe(false);

    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.0.1")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("100.80.1.2")).toBe(true);
    expect(isBlockedIp("192.168.1.10")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("93.184.216.34")).toBe(false);
  });

  it("derives readable titles and issuers from RFP URLs", () => {
    const pdfUrl = new URL(
      "https://ird.global/wp-content/uploads/2026/12/RFP-2612-01-Digital-App-KK.pdf",
    );
    expect(deriveTitleFromUrl(pdfUrl)).toBe("RFP 2612 01 Digital App KK");
    expect(deriveIssuerFromUrl(pdfUrl)).toBe("Ird");

    const govUrl = new URL(
      "https://www.singaporetech.edu.sg/procurement-opportunities/to2026034",
    );
    expect(deriveIssuerFromUrl(govUrl)).toBe("Singaporetech");
    expect(deriveTitleFromUrl(govUrl)).toBe("To2026034");
  });

  it("strips nav, footer, scripts, and cookie consent banners via DOM parsing", () => {
    const meta = extractHtmlMetadata(
      `<html><head><title>Unified Data Dashboard &amp; Analytics RFP</title>
       <meta name="description" content="Extension RFP for 15 campuses."></head>
       <body>
         <nav><a href="/">Home</a><a href="/about">About</a></nav>
         <div id="onetrust-consent-sdk">Accept all cookies before continuing.</div>
         <div role="dialog">Newsletter signup modal text.</div>
         <main>
           <h1>Unified Data Dashboard</h1>
           <p>Proposals due January 13, 2027 for unified analytics across 15 public charter school campuses with FERPA compliance, SOC 2 controls, SSO login support, and ongoing maintenance SLA requirements.</p>
         </main>
         <footer>Copyright 2026</footer>
         <script>ignore()</script>
       </body></html>`,
      new URL("https://example.org/rfp/dashboard"),
    );

    expect(meta.title).toBe("Unified Data Dashboard & Analytics RFP");
    expect(meta.description).toBe("Extension RFP for 15 campuses.");
    expect(meta.source).toBe("page");
    expect(meta.doubtful).toBe(false);
    expect(meta.text).toContain("Proposals due January 13, 2027");
    expect(meta.text).not.toContain("Accept all cookies");
    expect(meta.text).not.toContain("Newsletter signup");
    expect(meta.text).not.toContain("Copyright 2026");
    expect(meta.text).not.toContain("ignore()");
  });

  it("flags link-heavy menu pages as doubtful", () => {
    const links = Array.from(
      { length: 12 },
      (_, i) => `<a href="/p/${i}">Procurement Category Directory Item Number ${i}</a>`,
    ).join(" ");
    const meta = extractHtmlMetadata(
      `<html><body><main>${links}</main></body></html>`,
      new URL("https://example.org/directory"),
    );
    expect(meta.doubtful).toBe(true);
  });

  it("extracts JSON-LD structured notice descriptions before DOM fallback", () => {
    const description =
      "Formal Request for Proposal for unified municipal transit analytics, real-time GTFS feeds, ADA-compliant rider dashboards, cloud hosting, SOC 2 Type II compliance, and 24/7 support across regional partners.";
    const html = `<html><head>
      <script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Article",
        title: "Transit Analytics RFP 2027",
        description,
      })}</script>
    </head><body><main>Short shell</main></body></html>`;

    const meta = extractHtmlMetadata(html, new URL("https://example.org/rfp"));
    expect(meta.source).toBe("structured");
    expect(meta.title).toBe("Transit Analytics RFP 2027");
    expect(meta.text).toContain("GTFS feeds");
    expect(meta.doubtful).toBe(false);
  });

  it("extracts text from PDF links and falls back gracefully on HTTP 403", async () => {
    const lookup = vi.fn();
    const fetchPdf = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("%PDF-1.7 fake", {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );
    const pdfText =
      "Digital Mobile Application RFP\nThe selected vendor must deliver offline Android sync, multilingual UI, role-based access control, end-to-end encryption, automated backups, and staff training with separate technical and USD pricing proposals.";
    const pdf = await fetchRfpUrl("https://example.org/files/City-POS-RFP.pdf", {
      fetchFn: fetchPdf,
      lookup,
      pdfExtractor: vi.fn().mockResolvedValue(pdfText),
    });
    expect(pdf.status).toBe("ok");
    expect(pdf.source).toBe("pdf");
    expect(pdf.title).toBe("Digital Mobile Application RFP");
    expect(pdf.text).toContain("offline Android sync");

    const fetch403 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Forbidden", { status: 403 }));
    const blocked = await fetchRfpUrl("https://example.org/procurement/rfp-42", {
      fetchFn: fetch403,
      lookup,
    });
    expect(blocked.status).toBe("failed");
    expect(blocked.httpStatus).toBe(403);
    expect(blocked.title).toBe("Rfp 42");
    expect(blocked.note).toContain("HTTP 403");
  });

  it("refuses private URLs without hitting the network", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const res = await fetchRfpUrl("http://127.0.0.1:8080/internal", {
      fetchFn,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(res.status).toBe("failed");
    expect(res.note).toContain("private/local address");
  });

  it("falls back to browser sidecar on HTTP 403 and preserves gated honesty", async () => {
    const lookup = vi.fn();
    const fetch403 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Forbidden", { status: 403 }));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          finalUrl: "https://example.org/procurement/rfp-99",
          httpStatus: 200,
          title: "Cloud Platform RFP",
          text: "Request for Proposal for a scalable cloud platform with API integrations and annual maintenance. ".repeat(
            6,
          ),
          gated: false,
          note: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    try {
      const recovered = await fetchRfpUrl("https://example.org/procurement/rfp-99", {
        fetchFn: fetch403,
        lookup,
        browserFetchUrl: "http://browser:3001",
      });
      expect(recovered.status).toBe("ok");
      expect(recovered.title).toBe("Cloud Platform RFP");
      expect(recovered.note).toBe("Fetched via headless browser.");
    } finally {
      globalThis.fetch = originalFetch;
    }

    const originalFetch2 = globalThis.fetch;
    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          finalUrl: "https://example.org/login",
          httpStatus: 200,
          title: "Sign In",
          text: "",
          gated: true,
          note: "Page requires login.",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    try {
      const gated = await fetchRfpUrl("https://example.org/procurement/rfp-100", {
        fetchFn: fetch403,
        lookup,
        browserFetchUrl: "http://browser:3001",
      });
      expect(gated.status).toBe("partial");
      expect(gated.note).toBe("Page requires login.");
    } finally {
      globalThis.fetch = originalFetch2;
    }
  });
});

it("retains late clauses and makes over-limit truncation explicit", async () => {
  const fetchText = (text: string) => fetchRfpUrl("https://example.org/tender", {
    fetchFn: vi.fn().mockResolvedValue(new Response(text, { headers: { "Content-Type": "text/plain" } })),
  });
  const complete = await fetchText("a".repeat(50_000) + "Final deadline");
  expect(complete.text.endsWith("Final deadline")).toBe(true);
  const capped = await fetchText("a".repeat(500_001));
  expect(capped.status).toBe("partial");
  expect(capped.text).toHaveLength(500_000);
  expect(capped.note).toMatch(/truncated/i);
});
