import {
  assistantCitationsToPlainText,
  collectAssistantCitations,
  splitsSurrogatePair,
} from "@t3tools/shared/assistantCitations";
import { GITHUB_ALERT_MARKER } from "@t3tools/shared/markdownGithubAlerts";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";
import type { Nodes } from "hast";

import { renderCodexDirectivesForCopy } from "~/markdown/markdownText";
import { markdownTree } from "~/markdown/wordsHast";

import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

export type TimelineMinimapSemantic = "plan" | "error" | "fork";

export interface TimelineMinimapItem {
  readonly id: string;
  readonly rowIndex: number;
  readonly userText: string | null;
  readonly assistantText: string | null;
  readonly semantic?: TimelineMinimapSemantic | null;
  readonly findMatchCount?: number;
  readonly hasActiveFindMatch?: boolean;
}

export function annotateTimelineMinimapFindMatches(
  items: ReadonlyArray<TimelineMinimapItem>,
  rows: ReadonlyArray<MessagesTimelineRow>,
  findMatchCounts: ReadonlyArray<{ readonly entryId: string; readonly count: number }> | null,
  activeEntryId: string | null,
): ReadonlyArray<TimelineMinimapItem> {
  if (
    items.length === 0 ||
    ((!findMatchCounts || findMatchCounts.length === 0) && activeEntryId === null)
  ) {
    return items;
  }

  // Map every row id to its enclosing user turn index in O(rows).
  const turnIndexByRowId = new Map<string, number>();
  let currentTurn = -1;
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx];
    if (!row) continue;
    if (row.kind === "message" && row.message.role === "user") {
      currentTurn += 1;
    }
    if (currentTurn >= 0 && currentTurn < items.length) {
      turnIndexByRowId.set(row.id, currentTurn);
    }
  }

  const countByTurn = new Map<number, number>();
  if (findMatchCounts) {
    for (const entry of findMatchCounts) {
      if (entry.count <= 0) continue;
      const turnIndex = turnIndexByRowId.get(entry.entryId);
      if (turnIndex === undefined) continue;
      countByTurn.set(turnIndex, (countByTurn.get(turnIndex) ?? 0) + entry.count);
    }
  }
  const activeTurnIndex = activeEntryId === null ? undefined : turnIndexByRowId.get(activeEntryId);
  if (activeTurnIndex !== undefined && !countByTurn.has(activeTurnIndex)) {
    countByTurn.set(activeTurnIndex, 1);
  }
  if (countByTurn.size === 0) return items;

  return items.map((item, index) => {
    const count = countByTurn.get(index);
    const isActive = activeTurnIndex === index;
    if (count === undefined && !isActive) return item;
    return {
      ...item,
      ...(count !== undefined ? { findMatchCount: count } : {}),
      ...(isActive ? { hasActiveFindMatch: true } : {}),
    };
  });
}

export function deriveTimelineMinimapItems(
  rows: ReadonlyArray<MessagesTimelineRow>,
): TimelineMinimapItem[] {
  const items: TimelineMinimapItem[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row?.kind !== "message" || row.message.role !== "user") {
      continue;
    }

    const semantic = resolveSemanticMarkerForTurn(rows, index);
    items.push({
      id: row.id,
      rowIndex: index,
      userText: isAttachmentOnlyBootstrapPrompt(row.message.text) ? "" : row.message.text,
      assistantText: resolveFinalAssistantTextForTurn(rows, index),
      ...(semantic ? { semantic } : {}),
    });
  }
  return items;
}

function resolveSemanticMarkerForTurn(
  rows: ReadonlyArray<MessagesTimelineRow>,
  userRowIndex: number,
): TimelineMinimapSemantic | null {
  let hasPlan = false;
  let hasFork = false;
  for (let index = userRowIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row) continue;
    if (row.kind === "message" && row.message.role === "user") {
      break;
    }
    if (
      (row.kind === "context-compaction" && row.failed) ||
      (row.kind === "event" &&
        (row.projectedItem.item.type === "error" || row.projectedItem.item.status === "failed")) ||
      (row.kind === "work" &&
        row.groupedEntries.some(
          (entry) => entry.tone === "error" || entry.toolLifecycleStatus === "failed",
        )) ||
      (row.kind === "work-live" &&
        (row.entry.tone === "error" || row.entry.toolLifecycleStatus === "failed"))
    ) {
      return "error";
    }
    if (row.kind === "proposed-plan") {
      hasPlan = true;
    } else if (
      row.kind === "attempt-fold" ||
      (row.kind === "event" && row.projectedItem.item.type === "subagent")
    ) {
      hasFork = true;
    }
  }
  if (hasPlan) return "plan";
  if (hasFork) return "fork";
  return null;
}

function resolveFinalAssistantTextForTurn(
  rows: ReadonlyArray<MessagesTimelineRow>,
  userRowIndex: number,
) {
  let finalAssistantText: string | null = null;
  for (let index = userRowIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    if (row?.kind !== "message") {
      continue;
    }
    if (row.message.role === "user") {
      break;
    }
    if (row.message.role === "assistant" && /\S/.test(row.message.text)) {
      finalAssistantText = row.message.text;
    }
  }
  return finalAssistantText;
}

// Elements whose children run together; every other element is separated by a space.
// A tight list item holds its text bare, without the paragraph a loose one wraps it in.
const INLINE_PARENTS = new Set([
  "p",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "td",
  "th",
  "em",
  "strong",
  "del",
  "a",
  "code",
  "span",
  "sup",
  "sub",
  // Inline raw HTML the chat keeps.
  "b",
  "i",
  "s",
  "strike",
  "ins",
  "kbd",
  "q",
  "samp",
  "tt",
  "var",
  // Raw HTML blocks that hold one run of text, like a paragraph.
  "summary",
  "dt",
  "dd",
  // Inline raw HTML the chat unwraps to its text.
  "u",
  "mark",
  "small",
  "big",
  "abbr",
  "cite",
  "dfn",
  "font",
  "time",
]);

// Blocks stay apart even inside an element whose inline children run together, like paragraphs in a dd.
const BLOCK_CHILDREN = new Set([
  "p",
  "div",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "dl",
  "table",
  "details",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

function markdownNodeText(node: Nodes): string {
  if (node.type === "text") return node.value;
  if (node.type === "element" && node.tagName === "br") return " ";
  if (node.type === "element" && node.tagName === "img") return String(node.properties.alt ?? "");
  if (node.type !== "element" && node.type !== "root") return "";
  // Footnote markers and the footnote list are not part of the message's prose.
  if (
    node.type === "element" &&
    (node.properties.dataFootnotes !== undefined || node.properties.dataFootnoteRef !== undefined)
  )
    return "";
  if (node.type === "element" && node.tagName === "blockquote") {
    // A GitHub alert's marker shows as the callout's label, as wordsHast reads it, not as text.
    const paragraph = node.children.find((child) => child.type === "element");
    const first = paragraph?.type === "element" && paragraph.tagName === "p" ? paragraph : null;
    const opening = first?.children[0];
    const alert = opening?.type === "text" ? GITHUB_ALERT_MARKER.exec(opening.value) : null;
    if (
      opening?.type === "text" &&
      alert &&
      (alert[0].endsWith("\n") || first?.children.length === 1)
    ) {
      opening.value = opening.value.slice(alert[0].length);
    }
  }
  const text =
    node.type === "element" && INLINE_PARENTS.has(node.tagName)
      ? node.children
          .map((child) =>
            child.type === "element" && BLOCK_CHILDREN.has(child.tagName)
              ? ` ${markdownNodeText(child)} `
              : markdownNodeText(child),
          )
          .join("")
      : node.children.map(markdownNodeText).join(" ");
  // A thread autolink's only text is its URL.
  return node.type === "element" && node.tagName === "a" && parseThreadLinkHref(text) !== null
    ? "a thread"
    : text;
}

/** Markdown as one line of the text it renders, without markup or link targets. */
export function markdownPlainText(
  markdown: string,
  options?: { escapeHtml?: boolean; singleTilde?: boolean },
): string {
  return markdownNodeText(markdownTree(renderCodexDirectivesForCopy(markdown), options))
    .replace(/\s+/g, " ")
    .trim();
}

// The tooltip shows a few lines; bound parsing work for long messages and streaming responses.
function markdownMinimapPreview(
  markdown: string | null,
  options?: { escapeHtml?: boolean; singleTilde?: boolean },
) {
  if (markdown === null) return null;
  const compact = markdownPlainText(
    markdown.slice(0, splitsSurrogatePair(markdown, 1_500) ? 1_499 : 1_500),
    options,
  );
  return compact.length > 0 ? compact : null;
}

// Quote and chip text is literal, so Markdown sees each as a character the message lacks.
function userMessagePreview(text: string) {
  const hidden = new Map<string, string>();
  let code = 0xe000;
  const hide = (literal: string) => {
    while (text.includes(String.fromCharCode(code))) code += 1;
    hidden.set(String.fromCharCode(code), literal.replace(/\s+/g, " ").trim());
    return String.fromCharCode(code++);
  };
  let markdown = replaceComposerContextReferences(text, (reference) => hide(reference.label));
  for (const { source } of collectAssistantCitations(markdown))
    markdown = markdown.replace(source, () => hide(assistantCitationsToPlainText(source)));
  const preview = markdownMinimapPreview(markdown, { escapeHtml: true, singleTilde: false });
  const line = preview?.replace(/[\uE000-\uF8FF]/g, (token) => hidden.get(token) ?? token);
  return line ? line.slice(0, splitsSurrogatePair(line, 1_500) ? 1_499 : 1_500) : null;
}

export function resolveTimelineMinimapPreview(
  item: TimelineMinimapItem | null,
): TimelineMinimapItem | null {
  return item === null
    ? null
    : {
        ...item,
        userText: item.userText === null ? null : userMessagePreview(item.userText),
        assistantText: markdownMinimapPreview(item.assistantText),
      };
}
