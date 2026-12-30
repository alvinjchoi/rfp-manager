export type MarkdownBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "hr" }
  | { type: "code"; lang: string; content: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "p"; text: string };

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "gap"; label: string }
  | { type: "cite"; codes: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "code"; value: string }
  | { type: "br" };

function isTableSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
  const stripped = trimmed.replace(/^\||\|$/g, "");
  const cells = stripped.split("|").map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isTableRowCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return false;
  return trimmed.slice(1).includes("|");
}

function parseTableCells(line: string, expectedCols?: number): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  const cells = trimmed.split("|").map((cell) => cell.trim());
  if (expectedCols && cells.length < expectedCols) {
    while (cells.length < expectedCols) cells.push("");
  }
  return cells;
}

function isHorizontalRule(line: string): boolean {
  const trimmed = line.trim();
  return /^(-{3,}|\*{3,}|_{3,}|\*\s*\*\s*\*|\*)$/.test(trimmed);
}

function isUnorderedListItem(line: string): boolean {
  return /^\s*[-*•]\s+/.test(line);
}

function isOrderedListItem(line: string): boolean {
  return /^\s*\d+\.\s+/.test(line);
}

function isBlockquoteLine(line: string): boolean {
  return /^\s*>\s?/.test(line);
}

function isHeadingLine(line: string): boolean {
  return /^#{1,6}\s+\S/.test(line.trim());
}

/**
 * Line-oriented Markdown block parser tailored for LLM-generated RFP proposals.
 * Handles headings, lists, tables, blockquotes, horizontal rules, and fenced
 * code blocks even when blank lines between blocks are omitted.
 */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i]!;
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code blocks (ASCII diagrams, config snippets)
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      if (codeLines.length > 0) {
        blocks.push({ type: "code", lang, content: codeLines.join("\n") });
      }
      continue;
    }

    // Headings (# through ######)
    if (isHeadingLine(trimmed)) {
      const match = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (match) {
        blocks.push({
          type: "heading",
          level: match[1]!.length,
          text: match[2]!.trim(),
        });
        i += 1;
        continue;
      }
    }

    // Horizontal rules (---, ***, ___, or stray lone *)
    if (isHorizontalRule(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Tables (header row + separator row + 0+ body rows)
    if (
      isTableRowCandidate(trimmed) &&
      i + 1 < lines.length &&
      isTableSeparatorRow(lines[i + 1]!)
    ) {
      const headers = parseTableCells(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowRaw = lines[i]!.trim();
        if (!rowRaw || !isTableRowCandidate(rowRaw)) break;
        rows.push(parseTableCells(rowRaw, headers.length));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquotes
    if (isBlockquoteLine(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && isBlockquoteLine(lines[i]!.trim())) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Unordered lists
    if (isUnorderedListItem(raw)) {
      const items: string[] = [];
      while (i < lines.length && isUnorderedListItem(lines[i]!)) {
        items.push(lines[i]!.trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered lists
    if (isOrderedListItem(raw)) {
      const items: string[] = [];
      while (i < lines.length && isOrderedListItem(lines[i]!)) {
        items.push(lines[i]!.trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Paragraph: collect contiguous non-block lines
    const paraLines: string[] = [];
    while (i < lines.length) {
      const curRaw = lines[i]!;
      const cur = curRaw.trim();
      if (!cur) break;
      if (
        cur.startsWith("```") ||
        isHeadingLine(cur) ||
        isHorizontalRule(cur) ||
        isBlockquoteLine(cur) ||
        isUnorderedListItem(curRaw) ||
        isOrderedListItem(curRaw) ||
        (isTableRowCandidate(cur) &&
          i + 1 < lines.length &&
          isTableSeparatorRow(lines[i + 1]!))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "p", text: paraLines.join(" ") });
    }
  }

  return blocks;
}

/**
 * Cleans common LLM punctuation artifacts while preserving inline tokens.
 * - Removes stray unmatched `**` (e.g., `Compliant.**`)
 * - Removes extra space before punctuation right after a citation pill
 */
function normalizeInlineText(input: string): string {
  let out = input.replace(/(\])\s+([.,;:!?])/g, "$1$2");
  // Drop lone trailing `**` when the count of `**` markers is odd.
  const doubleStarMatches = out.match(/\*\*/g);
  if (doubleStarMatches && doubleStarMatches.length % 2 === 1) {
    const lastIdx = out.lastIndexOf("**");
    out = out.slice(0, lastIdx) + out.slice(lastIdx + 2);
  }
  return out;
}

const INLINE_TOKEN_RE =
  /(\[GAP(?::\s*[^\]]*)?\]|\[[A-Z][A-Z0-9_-]{1,31}(?:\s*,\s*[A-Z][A-Z0-9_-]{1,31})*\]|<br\s*\/?>|`[^`\n]+`|\*\*[^*\n]+\*\*|\*(?=\S)[^*\n]+(?<=\S)\*|(?<![A-Za-z0-9])_(?=\S)[^_\n]+(?<=\S)_(?![A-Za-z0-9]))/gi;

export function tokenizeInlineMarkdown(input: string): InlineToken[] {
  const normalized = normalizeInlineText(input);
  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  for (const match of normalized.matchAll(INLINE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ type: "text", value: normalized.slice(lastIndex, idx) });
    }
    const raw = match[0];
    if (/^\[GAP(?::\s*[^\]]*)?\]$/i.test(raw)) {
      const m = raw.match(/^\[GAP(?::\s*([^\]]*))?\]$/i);
      tokens.push({
        type: "gap",
        label: m?.[1]?.trim() ? `[GAP: ${m[1].trim()}]` : "[GAP]",
      });
    } else if (/^\[[A-Z][A-Z0-9_-]{1,31}(?:\s*,\s*[A-Z][A-Z0-9_-]{1,31})*\]$/.test(raw)) {
      tokens.push({ type: "cite", codes: raw.slice(1, -1) });
    } else if (/^<br\s*\/?>$/i.test(raw)) {
      tokens.push({ type: "br" });
    } else if (raw.startsWith("`") && raw.endsWith("`")) {
      tokens.push({ type: "code", value: raw.slice(1, -1) });
    } else if (raw.startsWith("**") && raw.endsWith("**")) {
      tokens.push({ type: "bold", value: raw.slice(2, -2) });
    } else if (
      (raw.startsWith("*") && raw.endsWith("*")) ||
      (raw.startsWith("_") && raw.endsWith("_"))
    ) {
      tokens.push({ type: "italic", value: raw.slice(1, -1).trim() });
    } else {
      tokens.push({ type: "text", value: raw });
    }
    lastIndex = idx + raw.length;
  }

  if (lastIndex < normalized.length) {
    tokens.push({ type: "text", value: normalized.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Strips a redundant leading heading if it duplicates the surrounding section title
 * (e.g., section title "Executive Summary" starting with "### Executive Summary & Transmittal Letter").
 */
export function stripDuplicateLeadingHeading(
  blocks: MarkdownBlock[],
  sectionTitle: string,
): MarkdownBlock[] {
  if (blocks.length === 0) return blocks;
  const first = blocks[0]!;
  if (first.type !== "heading") return blocks;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const h = norm(first.text);
  const t = norm(sectionTitle);
  if (h && t && (h === t || h.startsWith(`${t} `) || t.startsWith(`${h} `))) {
    return blocks.slice(1);
  }
  return blocks;
}
