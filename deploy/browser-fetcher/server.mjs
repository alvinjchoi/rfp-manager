import dns from "node:dns/promises";
import http from "node:http";
import { BlockList, isIP } from "node:net";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT || 3001);
const MAX_TEXT_CHARS = 500_001; // One extra character lets intake detect truncation.
const NAV_TIMEOUT_MS = 20_000;
const MAX_CONCURRENCY = 2;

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
]) {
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
]) {
  blockedAddresses.addSubnet(network, prefix, "ipv6");
}

function isBlockedIp(address) {
  const family = isIP(address);
  if (family === 4) return blockedAddresses.check(address, "ipv4");
  if (family !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return isBlockedIp(mapped[1]);
  return blockedAddresses.check(address, "ipv6");
}

function isBlockedHostname(hostname) {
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

async function assertSafeUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!host || isBlockedHostname(host)) {
    throw new Error("Blocked hostname");
  }
  if (isIP(host)) {
    if (isBlockedIp(host)) throw new Error("Blocked IP address");
    return parsed;
  }
  const results = await dns.lookup(host, { all: true, verbatim: true });
  if (results.length === 0 || results.some((r) => isBlockedIp(r.address))) {
    throw new Error("Resolved to a blocked IP address");
  }
  return parsed;
}

const HARD_GATE_REGEX =
  /(?:verify you are human|just a moment\.\.\.|enable javascript and cookies to continue|attention required!\s*\|\s*cloudflare|checking your browser before accessing|cf-turnstile|g-recaptcha|hcaptcha)/i;

const LOGIN_URL_REGEX = /\/(?:login|signin|sign-in|auth|sso)(?:[/?#.]|$)/i;

let browserPromise = null;
async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

let active = 0;
const queue = [];
function acquire() {
  if (active < MAX_CONCURRENCY) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => queue.push(resolve));
}
function release() {
  const next = queue.shift();
  if (next) next();
  else active = Math.max(0, active - 1);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 16_384) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function renderHtmlToPdf(html) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 816, height: 1056 },
  });
  try {
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({
      format: "Letter",
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function renderUrl(rawUrl, timeoutMs = NAV_TIMEOUT_MS) {
  const safeUrl = await assertSafeUrl(rawUrl);
  const browser = await getBrowser();
  const context = await browser.newContext({
    javaScriptEnabled: true,
    ignoreHTTPSErrors: false,
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 800 },
  });

  try {
    await context.route("**/*", async (route) => {
      const req = route.request();
      const type = req.resourceType();
      if (type === "image" || type === "media" || type === "font") {
        return route.abort();
      }
      try {
        await assertSafeUrl(req.url());
        return route.continue();
      } catch {
        return route.abort();
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(Math.min(timeoutMs, 25_000));

    const response = await page.goto(safeUrl.toString(), {
      waitUntil: "domcontentloaded",
      timeout: Math.min(timeoutMs, 25_000),
    });

    // Brief wait for client-rendered JS apps to paint main text (never waits out anti-bot challenges).
    await page.waitForTimeout(1800);

    const finalUrl = page.url();
    const httpStatus = response ? response.status() : null;
    const title = ((await page.title()) || "").trim().slice(0, 200);
    const snapshot = await page.evaluate(() => {
      const html = document.documentElement?.innerHTML?.slice(0, 8000) || "";
      const bodyText = (document.body?.innerText || "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
      return { html, bodyText };
    });

    const isChallenge = HARD_GATE_REGEX.test(
      `${title}\n${snapshot.bodyText.slice(0, 1200)}\n${snapshot.html.slice(0, 3000)}`,
    );
    const isLoginRedirect =
      LOGIN_URL_REGEX.test(finalUrl) && snapshot.bodyText.length < 1500;
    const hasLoginWallText =
      snapshot.bodyText.length < 700 &&
      /(?:sign in|log in|login required|access denied)/i.test(
        `${title}\n${snapshot.bodyText}`,
      );

    if (isChallenge || isLoginRedirect || hasLoginWallText) {
      return {
        finalUrl,
        httpStatus,
        title,
        text: "",
        gated: true,
        note: isChallenge
          ? "Page requires human verification (CAPTCHA/anti-bot check)."
          : "Page requires login.",
      };
    }

    return {
      finalUrl,
      httpStatus,
      title,
      text: snapshot.bodyText.slice(0, MAX_TEXT_CHARS),
      gated: false,
      note: null,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === "POST" && req.url === "/pdf") {
    let body;
    try {
      body = await readJsonBody(req, 2 * 1024 * 1024);
    } catch {
      return sendJson(res, 400, { error: "Invalid JSON body" });
    }
    const html = typeof body?.html === "string" ? body.html : "";
    if (!html.trim()) return sendJson(res, 400, { error: "Missing html" });

    await acquire();
    try {
      const pdfBytes = await renderHtmlToPdf(html);
      res.writeHead(200, {
        "content-type": "application/pdf",
        "content-length": pdfBytes.length,
      });
      res.end(pdfBytes);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : "PDF render failed";
      return sendJson(res, 500, { error: message });
    } finally {
      release();
    }
  }
  if (req.method === "POST" && req.url === "/fetch") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: "Invalid JSON body" });
    }
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    if (!url) return sendJson(res, 400, { error: "Missing url" });

    await acquire();
    try {
      const result = await renderUrl(url, Number(body?.timeoutMs) || NAV_TIMEOUT_MS);
      return sendJson(res, 200, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Browser fetch failed";
      const status = /blocked|only http/i.test(message) ? 403 : 502;
      return sendJson(res, status, { error: message });
    } finally {
      release();
    }
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`browser-fetcher listening on :${PORT}`);
});
