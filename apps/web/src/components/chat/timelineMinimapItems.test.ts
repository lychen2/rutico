import { describe, expect, it } from "vite-plus/test";
import {
  EnvironmentId,
  MessageId,
  ThreadId,
  type OrchestrationV2SearchThreadResult,
} from "@t3tools/contracts";
import { serializeAssistantCitation } from "@t3tools/shared/assistantCitations";
import {
  formatComposerContextReference,
  toComposerContextId,
} from "@t3tools/shared/composerContextReferences";

import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import {
  annotateTimelineMinimapFindMatches,
  deriveTimelineMinimapItems,
  resolveTimelineMinimapPreview,
} from "./timelineMinimapItems";
import { resolveThreadFindHeatmapCounts } from "./useThreadFind";

describe("resolveTimelineMinimapPreview", () => {
  it("previews a quote, a context chip and a file link in the user's message as their text", () => {
    const quote = serializeAssistantCitation({
      version: 1,
      environmentId: EnvironmentId.make("env-1"),
      threadId: ThreadId.make("thread-1"),
      messageId: MessageId.make("assistant-1"),
      text: "Array[int](0) misses on a cold start.",
      start: 0,
      end: 37,
      prefix: "",
      suffix: "",
      comment: "why *twice*?",
    });
    const file = formatComposerContextReference({
      kind: "file",
      contextId: toComposerContextId("init"),
      label: "__init__.py",
    });
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: `${quote}\nWhere do ${file} and [math.ts](src/math.ts) cover this **now**?`,
      assistantText: null,
    });
    expect(preview?.userText).toBe(
      "Array[int](0) misses on a cold start. Comment: why *twice*? Where do __init__.py and math.ts cover this now?",
    );
  });
  it("keeps single tildes as the user message bubble shows them", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: "Deploy takes 2~3 days, review 4~5 days",
      assistantText: null,
    });
    expect(preview?.userText).toBe("Deploy takes 2~3 days, review 4~5 days");
  });
  it("leaves out a GitHub alert marker the message shows as the callout's label", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: "> [!NOTE]\n> Run the tests first.",
      assistantText: "Done.\n\n> [!warning]\n> The cache is cold.\n\n> [!TIP] Keep this.",
    });
    expect(preview?.userText).toBe("Run the tests first.");
    expect(preview?.assistantText).toBe("Done. The cache is cold. [!TIP] Keep this.");
  });
  it("runs the text inside inline HTML together, as the reply shows it", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: null,
      assistantText: "Press <kbd><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd>, then <b>`vp test`.</b>",
    });
    expect(preview?.assistantText).toBe("Press Ctrl+C, then vp test.");
  });
  it("previews Codex citations, follow-ups and templates as the chip and label they show", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText:
        'Is <div class="x"> in :codex-file-citation{path="/repo/src/app.ts" line_range_start="12"} or `:codex-file-citation{path="/a.ts"}`?',
      assistantText:
        'See :codex-file-citation{path="/repo/src/app.ts" line_range_start="12"} and :codex-followup[**run** `vp test`]{prompt="Run the tests"}.\n\n::artifact-template{skill_name="artifact-template-hello-world" skill_directory="/skills/hello" display_name="Hello World" artifact_kind="document"}',
    });
    expect(preview?.userText).toBe(
      'Is <div class="x"> in app.ts or :codex-file-citation{path="/a.ts"}?',
    );
    expect(preview?.assistantText).toBe(
      "See app.ts and run vp test. Hello World (Document template)",
    );
  });

  it("runs the text inside u, mark and small together, as the reply shows it", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: null,
      assistantText: "<mark>**Note**: run</mark> <u>`vp test`.</u> <small>See *docs*.</small>",
    });
    expect(preview?.assistantText).toBe("Note: run vp test. See docs.");
  });

  it("runs the text inside a details summary together, as the reply shows it", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: null,
      assistantText:
        "<details>\n<summary>Test output (<code>vp test</code>)</summary>\n\nAll 12 tests passed.\n\n</details>",
    });
    expect(preview?.assistantText).toBe("Test output (vp test) All 12 tests passed.");
  });

  it("runs the text inside a definition list's terms and details together", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: null,
      assistantText:
        "<dl>\n<dt><code>--force</code>:</dt>\n<dd>Skips the <b>check</b>.</dd>\n</dl>",
    });
    expect(preview?.assistantText).toBe("--force: Skips the check.");
  });

  it("keeps paragraphs inside a definition's details apart", () => {
    const preview = resolveTimelineMinimapPreview({
      id: "turn-1",
      rowIndex: 0,
      userText: null,
      assistantText: "<dl><dt>Term</dt><dd><p>One.</p><p>Two.</p></dd></dl>",
    });
    expect(preview?.assistantText).toBe("Term One. Two.");
  });
});

describe("annotateTimelineMinimapFindMatches", () => {
  function makeTurnRows(turnCount: number): MessagesTimelineRow[] {
    const at = "2026-10-01T00:00:00Z";
    const rows: MessagesTimelineRow[] = [];
    for (let i = 0; i < turnCount; i += 1) {
      rows.push(
        {
          kind: "message",
          id: `user-${i}`,
          createdAt: at,
          showAssistantMeta: false,
          showAssistantCopyButton: false,
          assistantCopyStreaming: false,
          message: {
            id: MessageId.make(`user-${i}`),
            role: "user",
            text: `Prompt ${i}`,
            runId: null,
            streaming: false,
            createdAt: at,
            updatedAt: at,
          },
        },
        {
          kind: "message",
          id: `assistant-${i}`,
          createdAt: at,
          showAssistantMeta: false,
          showAssistantCopyButton: false,
          assistantCopyStreaming: false,
          message: {
            id: MessageId.make(`assistant-${i}`),
            role: "assistant",
            text: `Answer ${i} needle`,
            runId: null,
            streaming: false,
            createdAt: at,
            updatedAt: at,
          },
        },
      );
    }
    return rows;
  }

  it("keeps minimap dots for all >20 matching turns and only moves the active dot when stepping", () => {
    const turnCount = 24;
    const rows = makeTurnRows(turnCount);
    const items = deriveTimelineMinimapItems(rows);
    const allEntries = Array.from({ length: turnCount }, (_, i) => ({
      entryId: `assistant-${i}`,
      runId: null,
      startIndex: i * 2,
      count: (i % 3) + 1,
    }));
    const fullMatchCounts = allEntries.map(({ entryId, count }) => ({ entryId, count }));

    const resultForSelection = (selectedTurn: number): OrchestrationV2SearchThreadResult => ({
      snapshotSequence: 1,
      totalMatches: fullMatchCounts.reduce((sum, entry) => sum + entry.count, 0),
      activeIndex: selectedTurn,
      match: { entryId: `assistant-${selectedTurn}`, runId: null, occurrence: 0 },
      navigation: Array.from(
        { length: 17 },
        (_, i) => allEntries[(selectedTurn + i - 8 + turnCount) % turnCount]!,
      ),
      matchCounts: fullMatchCounts,
    });

    const atStart = resultForSelection(0);
    const atMiddle = resultForSelection(12);
    const atEnd = resultForSelection(23);

    const annotatedStart = annotateTimelineMinimapFindMatches(
      items,
      rows,
      resolveThreadFindHeatmapCounts(atStart),
      atStart.match?.entryId ?? null,
    );
    const annotatedMiddle = annotateTimelineMinimapFindMatches(
      items,
      rows,
      resolveThreadFindHeatmapCounts(atMiddle),
      atMiddle.match?.entryId ?? null,
    );
    const annotatedEnd = annotateTimelineMinimapFindMatches(
      items,
      rows,
      resolveThreadFindHeatmapCounts(atEnd),
      atEnd.match?.entryId ?? null,
    );

    const expectedCounts = Array.from({ length: turnCount }, (_, i) => (i % 3) + 1);
    expect(annotatedStart.map((item) => item.findMatchCount)).toEqual(expectedCounts);
    expect(annotatedMiddle.map((item) => item.findMatchCount)).toEqual(expectedCounts);
    expect(annotatedEnd.map((item) => item.findMatchCount)).toEqual(expectedCounts);

    expect(annotatedStart.findIndex((item) => item.hasActiveFindMatch)).toBe(0);
    expect(annotatedMiddle.findIndex((item) => item.hasActiveFindMatch)).toBe(12);
    expect(annotatedEnd.findIndex((item) => item.hasActiveFindMatch)).toBe(23);
  });

  it("falls back to navigation when matchCounts is omitted by an older server", () => {
    const rows = makeTurnRows(3);
    const items = deriveTimelineMinimapItems(rows);
    const legacyResult: OrchestrationV2SearchThreadResult = {
      snapshotSequence: 1,
      totalMatches: 2,
      activeIndex: 0,
      match: { entryId: "assistant-0", runId: null, occurrence: 0 },
      navigation: [
        { entryId: "assistant-0", runId: null, startIndex: 0, count: 1 },
        { entryId: "assistant-2", runId: null, startIndex: 1, count: 1 },
      ],
    };

    const annotated = annotateTimelineMinimapFindMatches(
      items,
      rows,
      resolveThreadFindHeatmapCounts(legacyResult),
      legacyResult.match?.entryId ?? null,
    );
    expect(annotated.map((item) => item.findMatchCount)).toEqual([1, undefined, 1]);
    expect(annotated.map((item) => item.hasActiveFindMatch)).toEqual([true, undefined, undefined]);
  });
});
