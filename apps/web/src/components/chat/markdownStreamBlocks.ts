import { githubHeadingSlug } from "./markdownFragments";

// Footnotes, raw HTML, container directives and display math can tie blocks together.
const DOCUMENT_WIDE_SYNTAX = /^ {0,3}(?:<[A-Za-z!?/]|:::|\$\$|\\\[)|\[\^/m;
// Link definitions apply document-wide, even inside quotes or list items and with multiline labels.
const REFERENCE_DEFINITION_PATTERN =
  /^[ \t]*(?:(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))[ \t]*)*\[(?:\\[\s\S]|[^[\]\\])+\]:/m;
// A backtick fence's info string cannot contain a backtick, so "```a``` is inline" is a code span.
const FENCE_PATTERN = /^ {0,3}(`{3,}(?![^`\n]*`)|~{3,})/;
// Raw HTML that closes or scopes a paragraph in wordsHast can stay open past the next blank line.
const UNCLOSED_HTML_PATTERN =
  /<(?:address|applet|article|aside|blockquote|button|caption|center|d[dlt]|details|dialog|dir|div|fieldset|fig(?:caption|ure)|footer|form|h[1-6]|header|hgroup|hr|li|listing|main|marquee|menu|nav|object|ol|p|plaintext|pre|search|section|summary|t[dh]|table|template|ul|xmp)(?![\w:-])/i;
const BLANK_LINE_PATTERN = /^[ \t]*$/;
// After a blank line these still continue the previous block: a list item or indented content.
const CONTINUATION_PATTERN = /^(?:[ \t]|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$))/;
// Claude insight fences render as one callout, so they stay in one block until the closing rule.
const INSIGHT_OPEN_PATTERN = /^( {0,3})(`?)★ Insight[ \t]+─{3,}\2[ \t]*$/u;
const INSIGHT_CLOSE_PATTERN = /^( {0,3})(`?)─{3,}\2[ \t]*$/u;
// An ATX heading, also inside a list item or blockquote; group 1 is its text.
const ATX_HEADING_PATTERN =
  /^(?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])))*[ \t]*#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
// Setext headings may span a paragraph and containers, so leave their parsing to the renderer.
const SETEXT_UNDERLINE_PATTERN =
  /^(?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])))*[ \t]*(?:=+|-+)[ \t]*$/;

interface MarkdownStreamSplitCacheEntry {
  readonly prefix: string;
  readonly guard: string;
  readonly blocks: readonly string[];
  readonly headingKeys: readonly string[];
}

const MAX_STREAM_SPLIT_CACHE_ENTRIES = 4;
const streamSplitCache: MarkdownStreamSplitCacheEntry[] = [];

function findCachedSplit(text: string): MarkdownStreamSplitCacheEntry | null {
  let best: MarkdownStreamSplitCacheEntry | null = null;
  for (const entry of streamSplitCache) {
    const minLen = entry.prefix.length + entry.guard.length;
    if (
      text.length >= minLen &&
      (best === null || entry.prefix.length > best.prefix.length) &&
      text.startsWith(entry.prefix) &&
      text.startsWith(entry.guard, entry.prefix.length)
    ) {
      best = entry;
    }
  }
  return best;
}

function rememberSplit(entry: MarkdownStreamSplitCacheEntry): void {
  const existingIndex = streamSplitCache.findIndex(
    (cached) =>
      cached.prefix.length <= entry.prefix.length &&
      entry.prefix.startsWith(cached.prefix) &&
      entry.prefix.startsWith(cached.guard, cached.prefix.length),
  );
  if (existingIndex >= 0) {
    streamSplitCache.splice(existingIndex, 1);
  }
  streamSplitCache.unshift(entry);
  if (streamSplitCache.length > MAX_STREAM_SPLIT_CACHE_ENTRIES) {
    streamSplitCache.length = MAX_STREAM_SPLIT_CACHE_ENTRIES;
  }
}

// An odd run of backslashes escapes one backtick of an opening run; a closing run is never escaped.
function stripCodeSpans(line: string): string {
  const runEndByLength = new Map<number, number>();
  const spanEndByOpen = new Map<number, number>();
  for (const { 0: ticks, index } of Array.from(line.matchAll(/`+/g)).reverse()) {
    let slashes = 0;
    while (line[index - slashes - 1] === "\\") slashes++;
    const open = index + (slashes % 2);
    const spanEnd = runEndByLength.get(index + ticks.length - open);
    if (spanEnd !== undefined) spanEndByOpen.set(open, spanEnd);
    runEndByLength.set(ticks.length, index + ticks.length);
  }
  let kept = "";
  let from = 0;
  for (const [open, spanEnd] of Array.from(spanEndByOpen).reverse()) {
    if (open < from) continue;
    kept += line.slice(from, open);
    from = spanEnd;
  }
  return kept + line.slice(from);
}

/**
 * Cuts Markdown at blank lines that close every open block, so each piece renders exactly as it
 * would inside the whole text. Returns null when the text uses syntax that spans blocks, such as
 * headings with the same slug, whose ids are numbered across the whole text.
 */
export function splitMarkdownBlocks(text: string): string[] | null {
  const cached = findCachedSplit(text);
  const scanText = cached ? text.slice(cached.prefix.length) : text;
  const baseOffset = cached ? cached.prefix.length : 0;

  // remark-parse strips a leading BOM before recognizing the first heading.
  if (
    (!cached && text.startsWith("\ufeff")) ||
    scanText.includes("\r") ||
    DOCUMENT_WIDE_SYNTAX.test(scanText) ||
    REFERENCE_DEFINITION_PATTERN.test(scanText)
  ) {
    return null;
  }

  const blocks: string[] = cached ? [...cached.blocks] : [];
  let blockStart = 0;
  let lineStart = 0;
  let fence: string | null = null;
  let fenceIndent = 0;
  let afterBlankLine = false;
  let insightIndent: string | null = null;
  const headingKeys = new Set<string>(cached?.headingKeys);
  const needsWholeHeading = (headingText: string | undefined) => {
    if (headingText === undefined) return false;
    // Inline syntax and path/directive colons need the renderer before their slug is known.
    if (/[`*_~[\]<&\\!$]|:(?!\s|$)/.test(headingText)) return true;
    const key = githubHeadingSlug(headingText);
    if (!key) return false;
    if (headingKeys.has(key)) return true;
    headingKeys.add(key);
    return false;
  };
  const headingNeedsWholeDocument = (line: string, mayUnderline = true) =>
    (mayUnderline && SETEXT_UNDERLINE_PATTERN.test(line)) ||
    needsWholeHeading(ATX_HEADING_PATTERN.exec(line)?.[1]);
  // Only a line right after paragraph text can underline it; elsewhere "---" is a thematic break.
  let afterContentLine = false;
  let confirmedBoundary: {
    offset: number;
    guard: string;
    blockCount: number;
    headingCount: number;
  } | null = null;

  for (const line of scanText.split("\n")) {
    const opener = FENCE_PATTERN.exec(line)?.[1];
    const mayUnderline = afterContentLine;
    afterContentLine = false;
    if (fence !== null) {
      // A line left of an indented fence may end the list item holding it, which isn't tracked.
      if (/\S/.test(line.slice(0, fenceIndent))) {
        const rest = scanText.slice(lineStart).split("\n");
        for (const restLine of rest) {
          if (headingNeedsWholeDocument(restLine)) return null;
        }
        break;
      }
      if (
        opener &&
        opener[0] === fence[0] &&
        opener.length >= fence.length &&
        BLANK_LINE_PATTERN.test(line.slice(line.indexOf(opener) + opener.length))
      ) {
        fence = null;
      }
    } else if (insightIndent !== null && INSIGHT_CLOSE_PATTERN.exec(line)?.[1] === insightIndent) {
      insightIndent = null;
      afterBlankLine = false;
    } else if (BLANK_LINE_PATTERN.test(line)) {
      afterBlankLine = true;
    } else {
      const headingCountBeforeLine = headingKeys.size;
      if (headingNeedsWholeDocument(line, mayUnderline)) return null;
      if (UNCLOSED_HTML_PATTERN.test(line) && UNCLOSED_HTML_PATTERN.test(stripCodeSpans(line)))
        return null;
      afterContentLine = opener === undefined;
      if (
        afterBlankLine &&
        insightIndent === null &&
        lineStart > blockStart &&
        !CONTINUATION_PATTERN.test(line) &&
        // A block starting with a BOM would treat it as the document's leading one.
        !line.startsWith("\ufeff")
      ) {
        blocks.push(scanText.slice(blockStart, lineStart));
        blockStart = lineStart;
        // Only freeze a boundary once its following line is newline-terminated, so later appends
        // cannot turn that line into a list continuation (e.g. "1" -> "1. item").
        if (lineStart + line.length < scanText.length) {
          confirmedBoundary = {
            offset: baseOffset + lineStart,
            guard: scanText.slice(lineStart, lineStart + line.length + 1),
            blockCount: blocks.length,
            headingCount: headingCountBeforeLine,
          };
        }
      }
      afterBlankLine = false;
      const insightOpener = INSIGHT_OPEN_PATTERN.exec(line)?.[1];
      if (insightIndent === null) insightIndent = insightOpener ?? null;
      // The renderer skips an opener that isn't a quote's first line and may open this one instead.
      else if (insightOpener !== undefined && insightOpener !== insightIndent) return null;
      fence = opener ?? null;
      if (opener) fenceIndent = line.indexOf(opener);
    }
    lineStart += line.length + 1;
  }
  blocks.push(scanText.slice(blockStart));

  if (confirmedBoundary !== null && confirmedBoundary.offset > baseOffset) {
    rememberSplit({
      prefix: text.slice(0, confirmedBoundary.offset),
      guard: confirmedBoundary.guard,
      blocks: blocks.slice(0, confirmedBoundary.blockCount),
      headingKeys: [...headingKeys].slice(0, confirmedBoundary.headingCount),
    });
  }

  return blocks;
}
