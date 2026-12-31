import { MAX_SOURCE_CHARS } from "./status";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import zlib from "node:zlib";
import { parse, type HTMLElement, type Node } from "node-html-parser";
import type { RfpFetchStatus } from "@/db/schema";

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 6 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 12_000;
const MIN_READABLE_CHARS = 200;
/** If more than 50% of extracted text sits inside <a> tags, it is likely a menu/index page. */
const MAX_LINK_SHARE = 0.5;
const USER_AGENT =
  "Mozilla/5.0 (compatible; RFPManager/0.1; +https://github.com/alvinjchoi/rfp-manager)";

const CONSENT_PATTERN = /cookie|consent|onetrust|cookiebot|didomi|usercentrics|gdpr/i;
const BLOCK_TAGS = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "tr",
  "table",
  "br",
  "hr",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "pre",
]);

const blockedAddresses = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT & Tailscale
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedAddresses.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blockedAddresses.addSubnet(network, prefix, "ipv6");
}

export interface FetchedPageResult {
  finalUrl: string;
  status: RfpFetchStatus;
  httpStatus: number | null;
  contentType: string | null;
  title: string;
  issuer: string;
  description: string | null;
  text: string;
  source: "structured" | "page" | "pdf" | "none";
  doubtful: boolean;
  note: string | null;
}

export interface FetchUrlOptions {
  /** Override HTTP transport in unit tests. */
  fetchFn?: typeof fetch;
  /** Override DNS lookup (defaults to SSRF-guarded lookup). */
  lookup?: LookupFunction;
  /** Override PDF text extraction in unit tests. */
  pdfExtractor?: (bytes: Uint8Array) => Promise<string>;
  /** Override headless browser sidecar URL (defaults to BROWSER_FETCH_URL env). */
  browserFetchUrl?: string | null;
  timeoutMs?: number;
}

interface BrowserSidecarResponse {
  finalUrl?: string;
  httpStatus?: number | null;
  title?: string;
  text?: string;
  gated?: boolean;
  note?: string | null;
}

async function tryBrowserFallback(
  rawUrl: string,
  baseResult: FetchedPageResult,
  browserBaseUrl: string,
  timeoutMs: number,
): Promise<FetchedPageResult> {
  try {
    const endpoint = new URL("/fetch", browserBaseUrl).toString();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: rawUrl, timeoutMs: Math.max(timeoutMs, 20_000) }),
      signal: AbortSignal.timeout(Math.max(timeoutMs, 25_000) + 5_000),
    });
    if (!res.ok) return baseResult;
    const data = (await res.json()) as BrowserSidecarResponse;
    if (data.gated) {
      return {
        ...baseResult,
        finalUrl: data.finalUrl || baseResult.finalUrl,
        httpStatus: data.httpStatus ?? baseResult.httpStatus,
        status: "partial",
        note: data.note || "Page requires login or human verification.",
      };
    }
    const text = (data.text ?? "").trim().slice(0, MAX_SOURCE_CHARS + 1);
    if (text.length < MIN_READABLE_CHARS) return baseResult;

    const finalParsed = new URL(data.finalUrl || rawUrl);
    return {
      finalUrl: finalParsed.toString(),
      status: "ok",
      httpStatus: data.httpStatus ?? baseResult.httpStatus,
      contentType: "text/html",
      title: (data.title?.trim() || baseResult.title || deriveTitleFromUrl(finalParsed)).slice(0, 200),
      issuer: baseResult.issuer || deriveIssuerFromUrl(finalParsed),
      description: baseResult.description,
      text,
      source: "page",
      doubtful: false,
      note: "Fetched via headless browser.",
    };
  } catch {
    return baseResult;
  }
}

export function isBlockedIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blockedAddresses.check(address, "ipv4");
  if (family !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return isBlockedIp(mapped[1]);
  return blockedAddresses.check(address, "ipv6");
}

export function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower.endsWith(".ts.net") ||
    lower === "metadata.google.internal"
  );
}

/**
 * DNS lookup passed directly to Node http/https so the resolved IP is checked
 * at socket-connect time, closing DNS-rebinding TOCTOU windows.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  if (isBlockedHostname(hostname)) {
    callback(
      Object.assign(new Error(`Refusing to fetch private/local host: ${hostname}`), {
        code: "EPRIVATE",
      }),
      "",
      0,
    );
    return;
  }

  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, "", 0);
      return;
    }
    const list = addresses as dns.LookupAddress[];
    const blocked = list.find((entry) => isBlockedIp(entry.address));
    if (blocked || list.length === 0) {
      callback(
        Object.assign(
          new Error(
            blocked
              ? `Refusing to fetch ${hostname} (resolves to private IP ${blocked.address}).`
              : `Could not resolve hostname: ${hostname}`,
          ),
          { code: "EPRIVATE" },
        ),
        "",
        0,
      );
      return;
    }

    if (options.all) {
      (callback as unknown as (err: null, addrs: dns.LookupAddress[]) => void)(
        null,
        list,
      );
      return;
    }
    const first = list[0]!;
    callback(null, first.address, first.family);
  });
};

export function normalizeHttpUrl(raw: string): URL {
  const parsed = new URL(raw.trim());
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error("Only plain http:// and https:// URLs are supported.");
  }
  return parsed;
}

export function deriveIssuerFromUrl(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = host.split(".");
  if (parts.length === 0) return host;
  const label =
    parts.length >= 3 &&
    ["gov", "edu", "org", "co", "ac"].includes(parts[parts.length - 2] ?? "")
      ? parts[parts.length - 3]
      : parts[parts.length - 2] ?? parts[0];
  if (!label) return host;
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function deriveTitleFromUrl(url: URL): string {
  const segments = url.pathname
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .filter(Boolean);

  let candidate = "";
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = (segments[i] ?? "").replace(
      /\.(html?|php|aspx?|xhtml|pdf|docx?)$/i,
      "",
    );
    if (
      !seg ||
      /^(index|view|search|details|default|documentcenter|opportunities|rfp)$/i.test(
        seg,
      )
    ) {
      continue;
    }
    if (/^\d+$/.test(seg) && i > 0) continue;
    candidate = seg;
    break;
  }

  if (!candidate) {
    const codeParam =
      url.searchParams.get("code") ??
      url.searchParams.get("id") ??
      url.searchParams.get("ID");
    if (codeParam) return `RFP ${codeParam}`;
    return `RFP from ${url.hostname.replace(/^www\./, "")}`;
  }

  const cleaned = candidate.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return `RFP from ${url.hostname.replace(/^www\./, "")}`;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function isConsentBanner(element: HTMLElement): boolean {
  const role = element.getAttribute("role") ?? "";
  if (role === "dialog" || role === "alertdialog") return true;
  if (element.getAttribute("aria-modal") === "true") return true;
  return (
    CONSENT_PATTERN.test(element.getAttribute("id") ?? "") ||
    CONSENT_PATTERN.test(element.getAttribute("class") ?? "")
  );
}

function textOfNode(node: Node): string {
  const lines: string[] = [];
  let line = "";
  const flush = () => {
    const tidy = line.replace(/\s+/g, " ").trim();
    if (tidy) lines.push(tidy);
    line = "";
  };
  const walk = (current: Node) => {
    if (current.nodeType === 3) {
      line += current.text;
      return;
    }
    const element = current as HTMLElement;
    const tag = element.rawTagName?.toLowerCase() ?? "";
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();
    if (tag === "li") line += "- ";
    for (const child of element.childNodes) walk(child);
    if (isBlock) flush();
  };
  walk(node);
  flush();
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function findStructuredNotice(data: unknown): Record<string, unknown> | null {
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findStructuredNotice(item);
      if (found) return found;
    }
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const type = record["@type"];
  const types = Array.isArray(type) ? type : [type];
  if (
    types.some(
      (t) =>
        typeof t === "string" &&
        /^(JobPosting|GovernmentService|Article|NewsArticle|WebPage)$/i.test(t) &&
        typeof record.description === "string" &&
        record.description.trim().length >= MIN_READABLE_CHARS,
    )
  ) {
    return record;
  }
  return findStructuredNotice(record["@graph"]);
}

export function extractHtmlMetadata(
  html: string,
  url: URL,
): {
  title: string;
  description: string | null;
  text: string;
  source: "structured" | "page";
  doubtful: boolean;
} {
  const root = parse(html, {
    blockTextElements: { script: true, style: false, noscript: false, pre: true },
  });

  const ogTitle = root
    .querySelector('meta[property="og:title"]')
    ?.getAttribute("content")
    ?.trim();
  const titleTag = root.querySelector("title")?.text.replace(/\s+/g, " ").trim();
  const description =
    root
      .querySelector('meta[name="description"]')
      ?.getAttribute("content")
      ?.trim() ||
    root
      .querySelector('meta[property="og:description"]')
      ?.getAttribute("content")
      ?.trim() ||
    null;

  // Prefer structured JSON-LD description when present and substantive.
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    const structured = findStructuredNotice(safeJsonParse(script.rawText));
    if (!structured) continue;
    const rawDesc = String(structured.description ?? "");
    let descText = textOfNode(parse(rawDesc));
    if (/<\/?(p|li|ul|br|div|strong)\b/i.test(descText)) {
      descText = textOfNode(parse(descText));
    }
    if (descText.length >= MIN_READABLE_CHARS) {
      const ldTitle =
        typeof structured.title === "string"
          ? structured.title.trim()
          : typeof structured.name === "string"
            ? structured.name.trim()
            : null;
      return {
        title: (ldTitle || ogTitle || titleTag || deriveTitleFromUrl(url)).slice(0, 200),
        description: description ? description.slice(0, 500) : null,
        text: descText.slice(0, MAX_SOURCE_CHARS + 1),
        source: "structured",
        doubtful: false,
      };
    }
  }

  for (const noise of root.querySelectorAll(
    "script, style, noscript, template, svg, nav, header, footer, aside, form, iframe, button",
  )) {
    noise.remove();
  }
  for (const el of root.querySelectorAll("*")) {
    if (isConsentBanner(el)) el.remove();
  }

  const main =
    root.querySelector("main") ??
    root.querySelector("article") ??
    root.querySelector('[role="main"]') ??
    root.querySelector("body") ??
    root;

  const text = textOfNode(main).slice(0, MAX_SOURCE_CHARS + 1);
  const linkChars = main
    .querySelectorAll("a")
    .reduce(
      (sum, anchor) => sum + anchor.text.replace(/\s+/g, " ").trim().length,
      0,
    );
  const doubtful =
    text.length >= MIN_READABLE_CHARS && linkChars / text.length > MAX_LINK_SHARE;

  return {
    title: (ogTitle || titleTag || deriveTitleFromUrl(url)).slice(0, 200),
    description: description ? description.slice(0, 500) : null,
    text,
    source: "page",
    doubtful,
  };
}

function decodeBuffer(body: Buffer, contentType: string | null): string {
  const match = /charset=["']?([\w-]+)/i.exec(contentType ?? "");
  const charset = match?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

async function defaultPdfExtractor(bytes: Uint8Array): Promise<string> {
  const { extractText } = await import("unpdf");
  const result = await extractText(bytes, { mergePages: true });
  return Array.isArray(result.text) ? result.text.join("\n\n") : result.text;
}

interface RawHttpResponse {
  status: number;
  headers: Record<string, string | undefined>;
  body: Buffer;
}

function nodeGet(
  url: URL,
  lookup: LookupFunction,
  timeoutMs: number,
): Promise<RawHttpResponse> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.get(
      url,
      {
        lookup,
        headers: {
          "user-agent": USER_AGENT,
          accept:
            "text/html,application/xhtml+xml,text/plain,application/pdf;q=0.9,*/*;q=0.5",
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "en;q=0.9, *;q=0.5",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        const stream =
          encoding === "gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "deflate"
              ? res.pipe(zlib.createInflate())
              : encoding === "br"
                ? res.pipe(zlib.createBrotliDecompress())
                : res;

        const maxBytes = String(res.headers["content-type"] ?? "").includes(
          "application/pdf",
        )
          ? MAX_PDF_BYTES
          : MAX_HTML_BYTES;

        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy(Object.assign(new Error("Response too large"), { code: "ETOOBIG" }));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => {
          const flatHeaders: Record<string, string | undefined> = {};
          for (const [key, val] of Object.entries(res.headers)) {
            flatHeaders[key.toLowerCase()] = Array.isArray(val) ? val[0] : val;
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: flatHeaders,
            body: Buffer.concat(chunks),
          });
        });
        stream.on("error", reject);
      },
    );
    req.on("timeout", () => {
      req.destroy(Object.assign(new Error("Request timed out"), { code: "ETIMEDOUT" }));
    });
    req.on("error", reject);
  });
}

async function fetchWithCustomFetch(
  fetchFn: typeof fetch,
  url: URL,
  timeoutMs: number,
): Promise<RawHttpResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url.toString(), {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": USER_AGENT },
      signal: controller.signal,
    });
    const arrayBuffer = await res.arrayBuffer();
    const flatHeaders: Record<string, string | undefined> = {};
    res.headers.forEach((value, key) => {
      flatHeaders[key.toLowerCase()] = value;
    });
    return {
      status: res.status,
      headers: flatHeaders,
      body: Buffer.from(arrayBuffer),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRfpUrl(
  rawUrl: string,
  options: FetchUrlOptions = {},
): Promise<FetchedPageResult> {
  const result = await fetchSource(rawUrl, options);
  if (result.text.length <= MAX_SOURCE_CHARS) return result;
  return {
    ...result,
    text: result.text.slice(0, MAX_SOURCE_CHARS),
    status: "partial",
    note: "Source truncated at 500,000 characters. Review remaining clauses in the original document.",
  };
}

async function fetchSource(rawUrl: string, options: FetchUrlOptions): Promise<FetchedPageResult> {
  const initialUrl = normalizeHttpUrl(rawUrl);
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const lookup = options.lookup ?? guardedLookup;
  const pdfExtractor = options.pdfExtractor ?? defaultPdfExtractor;
  const browserFetchUrl =
    options.browserFetchUrl !== undefined
      ? options.browserFetchUrl
      : options.fetchFn
        ? null
        : process.env.BROWSER_FETCH_URL?.trim() || null;
  let currentUrl = initialUrl;

  const maybeBrowserFallback = async (
    result: FetchedPageResult,
  ): Promise<FetchedPageResult> => {
    if (!browserFetchUrl) return result;
    if (result.status === "ok" || result.source === "pdf") return result;
    return tryBrowserFallback(
      currentUrl.toString(),
      result,
      browserFetchUrl,
      timeoutMs,
    );
  };

  const fallback = (
    status: RfpFetchStatus,
    note: string,
    httpStatus: number | null = null,
    contentType: string | null = null,
  ): FetchedPageResult => ({
    finalUrl: currentUrl.toString(),
    status,
    httpStatus,
    contentType,
    title: deriveTitleFromUrl(currentUrl),
    issuer: deriveIssuerFromUrl(currentUrl),
    description: null,
    text: "",
    source: "none",
    doubtful: false,
    note,
  });

  try {
    let response: RawHttpResponse | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const host = currentUrl.hostname.replace(/^\[|\]$/g, "");
      if (lookup === guardedLookup) {
        if (isBlockedHostname(host) || (isIP(host) !== 0 && isBlockedIp(host))) {
          return fallback(
            "failed",
            `Refusing to fetch private/local address: ${host}. Draft created for tracking.`,
          );
        }
      }

      const remainingMs = Math.max(1_000, deadline - Date.now());
      response = options.fetchFn
        ? await fetchWithCustomFetch(options.fetchFn, currentUrl, remainingMs)
        : await nodeGet(currentUrl, lookup, remainingMs);

      const location = response.headers.location;
      if (response.status >= 300 && response.status < 400 && location) {
        if (hop >= MAX_REDIRECTS) {
          return fallback(
            "partial",
            "Stopped after too many redirects. Open source link directly.",
            response.status,
            response.headers["content-type"] ?? null,
          );
        }
        currentUrl = normalizeHttpUrl(new URL(location, currentUrl).toString());
        continue;
      }
      break;
    }

    if (!response) {
      return fallback("failed", "No response received from source URL.");
    }

    const contentType = response.headers["content-type"]?.toLowerCase() ?? null;
    if (response.status >= 400) {
      return maybeBrowserFallback(
        fallback(
          "failed",
          `Source returned HTTP ${response.status}. Draft created for tracking — open the link or paste text.`,
          response.status,
          contentType,
        ),
      );
    }

    const isPdf =
      Boolean(contentType?.includes("application/pdf")) ||
      /\.pdf(?:$|\?)/i.test(currentUrl.pathname) ||
      response.body.subarray(0, 5).toString("ascii") === "%PDF-";

    if (isPdf) {
      try {
        const pdfText = (await pdfExtractor(new Uint8Array(response.body)))
          .replace(/\s+\n/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim()
          .slice(0, MAX_SOURCE_CHARS + 1);
        const firstHeading = pdfText
          .split("\n")
          .map((line) => line.trim())
          .find(
            (line) =>
              line.length >= 6 &&
              line.length <= 160 &&
              !/^(page\s+\d+(\s+of\s+\d+)?|table\s+of\s+contents|confidential|draft)$/i.test(
                line,
              ) &&
              !/^[\d\s.\-_/]+$/.test(line),
          );
        const titleLine = firstHeading?.replace(/^title[:\s]+/i, "").trim();
        const readable = pdfText.length >= MIN_READABLE_CHARS;

        return {
          finalUrl: currentUrl.toString(),
          status: readable ? "ok" : "partial",
          httpStatus: response.status,
          contentType: contentType ?? "application/pdf",
          title: (titleLine || deriveTitleFromUrl(currentUrl)).slice(0, 200),
          issuer: deriveIssuerFromUrl(currentUrl),
          description: null,
          text: pdfText,
          source: "pdf",
          doubtful: false,
          note: readable
            ? null
            : "PDF contained little selectable text (may be scanned). Open source link or paste text.",
        };
      } catch (pdfError) {
        return fallback(
          "partial",
          `PDF text extraction failed (${pdfError instanceof Error ? pdfError.message : "unknown error"}). Draft created from URL.`,
          response.status,
          contentType ?? "application/pdf",
        );
      }
    }

    if (
      contentType?.includes("text/plain") ||
      contentType?.includes("text/markdown")
    ) {
      const text = decodeBuffer(response.body, contentType).slice(0, MAX_SOURCE_CHARS + 1);
      const firstLine = text.split("\n").find((l) => l.trim().length > 0)?.trim();
      return {
        finalUrl: currentUrl.toString(),
        status: text.length >= MIN_READABLE_CHARS ? "ok" : "partial",
        httpStatus: response.status,
        contentType,
        title: (firstLine || deriveTitleFromUrl(currentUrl)).slice(0, 200),
        issuer: deriveIssuerFromUrl(currentUrl),
        description: null,
        text,
        source: "page",
        doubtful: false,
        note:
          text.length >= MIN_READABLE_CHARS
            ? null
            : "Source text was very short. Open link or paste full RFP text.",
      };
    }

    const html = decodeBuffer(response.body, contentType);
    const meta = extractHtmlMetadata(html, currentUrl);
    const hasUsefulText = meta.text.length >= MIN_READABLE_CHARS;

    const note = !hasUsefulText
      ? "Page had limited readable text (may require login or JavaScript). Open the link or paste text."
      : meta.doubtful
        ? "Extracted text looks mostly like menus/links rather than an RFP notice — double-check the source URL."
        : null;

    return maybeBrowserFallback({
      finalUrl: currentUrl.toString(),
      status: hasUsefulText && !meta.doubtful ? "ok" : "partial",
      httpStatus: response.status,
      contentType,
      title: meta.title,
      issuer: deriveIssuerFromUrl(currentUrl),
      description: meta.description,
      text: meta.text,
      source: meta.source,
      doubtful: meta.doubtful,
      note,
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    const message =
      code === "ETIMEDOUT" || (error instanceof Error && error.name === "AbortError")
        ? `Fetch timed out after ${Math.round(timeoutMs / 1000)}s.`
        : error instanceof Error
          ? error.message
          : "Could not fetch source URL.";
    const base = fallback("failed", `${message} Draft created for tracking.`);
    if (/private\/local|only http|blocked/i.test(message)) {
      return base;
    }
    return maybeBrowserFallback(base);
  }
}
