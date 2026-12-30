import { beforeEach as beforeLocaleCase } from "vite-plus/test";
import { testUiLocale } from "../../../test/uiLocale";

beforeLocaleCase(() => {
  const locale = testUiLocale("zh-CN");
  return () => locale[Symbol.dispose]();
});
import { projectInbox } from "./workdeskInbox";
import type { BoardTask } from "../../taskBoard.logic";
import type { ScheduledTask } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { describe, expect, it } from "vite-plus/test";

import { emptyOrgSnapshot } from "../organization/orgLogic";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import {
  badgeLabel,
  buildBackground,
  buildJudgmentQueue,
  buildSignals,
  isStale,
  buildWorkRows,
  inWorkWindow,
  findRowForThread,
  groupRowsByProject,
  isUnfinished,
  relativeTimeZh,
  sidebarRowStatus,
  workStateLine,
  workdeskAttentionInput,
  type WorkThread,
} from "./workdeskLogic";

import { splitSidebarRows } from "./workdeskSidebarLogic";

const NOW = Date.parse("2026-12-03T08:20:00");

function thread(id: string, patch: Partial<WorkThread> = {}): WorkThread {
  return {
    environmentId: "env" as never,
    id: id as never,
    projectId: "proj-a" as never,
    title: id,
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    settledAt: null,
    pinnedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    goal: null,
    latestRun: null,
    runtime: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id } as never,
    delegatedFrom: null,
    pendingBackgroundTasks: [],
    lastVisitedAt: null,
    createdAt: new Date(NOW - 3_600_000).toISOString(),
    updatedAt: new Date(NOW - 60_000).toISOString(),
    latestUserMessageAt: null,
    ...patch,
  };
}

const running = { status: "running", activeRunId: "run" } as never;
const run = (status: NonNullable<WorkThread["latestRun"]>["status"], completedAt = NOW) =>
  ({ status, completedAt: new Date(completedAt).toISOString() }) as WorkThread["latestRun"];

describe("buildWorkRows", () => {
  it("shares history with the inbox without reviving old quiet threads", () => {
    const old = new Date(NOW - 15 * 86400000).toISOString();
    const input = {
      threads: [
        thread("old", { createdAt: old, updatedAt: old, settledAt: old, settledOverride: "settled" }),
        thread("pinned", { createdAt: old, updatedAt: old, pinnedAt: old, settledOverride: "settled" }),
        thread("waiting", { createdAt: old, updatedAt: old, hasPendingUserInput: true }),
        thread("recent"),
      ],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
    };
    const history = buildWorkRows({ ...input, includeHistory: true });
    const inbox = history.filter((row) => inWorkWindow(row, NOW));
    expect(inbox).toEqual(buildWorkRows(input));
    expect(history).toHaveLength(4);
    expect(inbox.map((row) => row.thread.id).sort()).toEqual(["pinned", "recent", "waiting"]);
  });

  it("folds subagent and delegated children under their parent", () => {
    const rows = buildWorkRows({
      threads: [
        thread("parent"),
        thread("child-a", {
          lineage: { parentThreadId: "parent", relationshipToParent: "subagent" } as never,
        }),
        thread("grandchild", {
          lineage: { parentThreadId: "child-a", relationshipToParent: "subagent" } as never,
        }),
        thread("orphan", {
          lineage: { parentThreadId: "gone", relationshipToParent: "subagent" } as never,
        }),
        thread("other"),
      ],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
    });
    expect(rows.map((row) => row.thread.id).toSorted()).toEqual(["other", "parent"]);
    const parent = rows.find((row) => row.thread.id === "parent")!;
    expect(parent.children.map((child) => child.id).toSorted()).toEqual(["child-a", "grandchild"]);
    expect(findRowForThread(rows, "env:grandchild")?.thread.id ?? null).toBe(
      findRowForThread(rows, parent.key)?.thread.id,
    );
  });

  it("folds threads of Bot-split work items under the parent item's thread", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const parentItem = snapshot.workItems.find((item) => item.id === "wi-dispatch")!;
    const withChildThread = {
      ...snapshot,
      workItems: [
        ...snapshot.workItems,
        {
          ...parentItem,
          id: "wi-child",
          parentItemId: "wi-dispatch",
          threadId: "thread-child",
          status: "running" as const,
          progress: null,
        },
      ],
    };
    const rows = buildWorkRows({
      threads: [thread("thread-dispatch"), thread("thread-child")],
      snapshot: withChildThread,
      localVisits: {},
      nowMs: NOW,
    });
    expect(rows.map((row) => row.thread.id)).toEqual(["thread-dispatch"]);
    expect(rows[0]!.children.map((child) => child.id)).toEqual(["thread-child"]);
  });

  it("derives 拍板 / 动手 / running counts / 已交 badges", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const rows = buildWorkRows({
      threads: [
        thread("thread-duty-demo"),
        thread("asks", { hasPendingApprovals: true }),
        thread("busy", { runtime: running }),
        thread("busy-child", {
          runtime: running,
          lineage: { parentThreadId: "busy", relationshipToParent: "subagent" } as never,
        }),
        thread("busy-child-done", {
          latestRun: { status: "completed", completedAt: new Date(NOW).toISOString() } as never,
          lineage: { parentThreadId: "busy", relationshipToParent: "subagent" } as never,
        }),
        thread("fresh", {
          latestRun: { status: "completed", completedAt: new Date(NOW).toISOString() } as never,
          lastVisitedAt: new Date(NOW - 600_000).toISOString(),
        }),
        thread("quiet", { lastVisitedAt: new Date(NOW).toISOString() }),
      ],
      snapshot,
      localVisits: {},
      nowMs: NOW,
    });
    const badge = (id: string) => badgeLabel(rows.find((row) => row.thread.id === id)!.badge);
    expect(badge("thread-duty-demo")).toBe("拍板");
    expect(badge("asks")).toBe("拍板");
    expect(badge("busy")).toBe("1/2");
    expect(badge("fresh")).toBe("已交");
    expect(badge("quiet")).toBeNull();
  });

  it("drops untouched work older than two weeks unless it is pinned", () => {
    const old = new Date(NOW - 30 * 24 * 3_600_000).toISOString();
    const rows = buildWorkRows({
      threads: [
        thread("stale", { createdAt: old, updatedAt: old }),
        thread("pinned", { createdAt: old, updatedAt: old, pinnedAt: old }),
      ],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
    });
    expect(rows.map((row) => row.thread.id)).toEqual(["pinned"]);
  });
});

describe("workdesk attention rows", () => {
  const snooze = {
    snoozedAt: new Date(NOW - 1_000).toISOString(),
    snoozedUntil: new Date(NOW + 60_000).toISOString(),
  };
  const question = {
    hasPendingUserInput: true,
    pendingUserInputAt: new Date(NOW - 10_000).toISOString(),
  };

  it("leaves snoozed and archived threads out of 等你 and 在跑 until they wake", () => {
    const activeThreads = [
      thread("sleeping-question", { ...question, ...snooze }),
      thread("sleeping-run", { runtime: running, ...snooze }),
      thread("archived-question", { ...question, archivedAt: snooze.snoozedAt }),
      thread("archived-run", { runtime: running, archivedAt: snooze.snoozedAt }),
      thread("awake-question", question),
      thread("awake-run", { runtime: running }),
    ].map(
      (value) =>
        ({ ...value, source: { createdBy: "user" }, workflowRun: null }) as EnvironmentThreadShell,
    );
    const buckets = (nowMs: number) =>
      splitSidebarRows(
        buildWorkRows({
          ...workdeskAttentionInput(activeThreads, emptyOrgSnapshot(), nowMs),
          localVisits: {},
          nowMs,
        }),
      );
    expect(buckets(NOW).waiting.map((row) => row.thread.id)).toEqual(["awake-question"]);
    expect(buckets(NOW).running.map((row) => row.thread.id)).toEqual(["awake-run"]);
    expect(buckets(NOW + 60_000).waiting.map((row) => row.thread.id)).toContain(
      "sleeping-question",
    );
    expect(buckets(NOW + 60_000).running.map((row) => row.thread.id)).toContain("sleeping-run");
  });

  it("hides a snoozed child's question and decisions linked directly or via a work item", () => {
    const draft = sampleOrgSnapshot(NOW);
    const decision = draft.decisions.find((value) => value.kind === "decision")!;
    const item = { ...draft.workItems[0]!, id: "parked-item", threadId: "child" };
    const snapshot = {
      ...emptyOrgSnapshot(),
      decisions: [
        { ...decision, id: "direct", threadId: "child", workItemId: null },
        { ...decision, id: "via-item", threadId: null, workItemId: item.id },
        { ...decision, id: "archived", threadId: "archived", workItemId: null },
        { ...decision, id: "unlinked", threadId: null, workItemId: null },
      ],
      workItems: [item],
    };
    const child = thread("child", {
      ...question,
      ...snooze,
      lineage: { parentThreadId: "parent", relationshipToParent: "subagent" } as never,
    });
    const entries = (childThread: WorkThread) => {
      const input = workdeskAttentionInput(
        [thread("parent"), childThread, thread("archived", { archivedAt: snooze.snoozedAt })],
        snapshot,
        NOW,
      );
      const rows = buildWorkRows({ ...input, localVisits: {}, nowMs: NOW });
      return buildJudgmentQueue(rows, input.snapshot, NOW).map((entry) => entry.id);
    };
    expect(entries(child)).toEqual(["decision:unlinked"]);
    expect(
      entries({ ...child, pendingUserInputAt: new Date(NOW).toISOString() }).toSorted(),
    ).toEqual(["decision:direct", "decision:unlinked", "decision:via-item"]);
  });
});

describe("buildSignals", () => {
  it("orders 拍板, then 动手, then 成果, and skips the result of the open work", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const completed = {
      status: "completed",
      completedAt: new Date(NOW).toISOString(),
    } as never;
    const rows = buildWorkRows({
      threads: [
        thread("thread-duty-demo"),
        thread("done-a", {
          latestRun: completed,
          lastVisitedAt: new Date(NOW - 9e5).toISOString(),
        }),
        thread("done-b", {
          latestRun: completed,
          lastVisitedAt: new Date(NOW - 9e5).toISOString(),
        }),
      ],
      snapshot,
      localVisits: {},
      nowMs: NOW,
    });
    const signals = buildSignals(rows, snapshot, "env:done-b");
    const kinds = signals.map((signal) => signal.kind);
    expect(kinds[0]).toBe("decide");
    expect(kinds.at(-1)).toBe("result");
    expect(signals.some((signal) => signal.row?.thread.id === "done-b")).toBe(false);
    const decision = signals.find((signal) => signal.decision?.id === "dec-demo-board");
    expect(decision?.row?.thread.id).toBe("thread-duty-demo");
    // A Bot's request outside any thread still reaches the strip.
    expect(signals.find((signal) => signal.decision?.id === "dec-swap")?.kind).toBe("act");
  });
});

describe("groupRowsByProject", () => {
  it("keeps completed and empty projects and identifies their unfinished rows", () => {
    const rows = buildWorkRows({
      threads: [
        thread("a1", { hasPendingUserInput: true }),
        thread("a2", { settledOverride: "settled" }),
        thread("b1", { projectId: "proj-b" as never, settledOverride: "settled" }),
        thread("archived", { archivedAt: new Date(NOW).toISOString() }),
      ],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
      includeHistory: true,
    });
    const groups = groupRowsByProject(rows, (row) => row.projectId, ["proj-a", "proj-b", "empty"]);
    expect(
      groups.map(({ projectKey, all, unfinished }) => [
        projectKey,
        all.map((row) => row.thread.id),
        unfinished.map((row) => row.thread.id),
      ]),
    ).toEqual([
      ["proj-a", ["a1", "a2"], ["a1"]],
      ["proj-b", ["b1"], []],
      ["empty", [], []],
    ]);
  });

  it("sorts by latest activity before pins and preserves older sessions in the full list", () => {
    const at = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
    const rows = buildWorkRows({
      threads: [
        thread("pinned", { pinnedAt: at(1), updatedAt: at(2), createdAt: at(5), runtime: running }),
        thread("new", {
          createdAt: at(8),
          updatedAt: at(1),
          latestRun: { completedAt: at(6) } as never,
          hasPendingApprovals: true,
        }),
        thread("old", {
          createdAt: at(80),
          updatedAt: at(50),
          latestRun: run("interrupted", Date.parse(at(51))),
        }),
      ],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
      includeHistory: true,
    });
    const [group] = groupRowsByProject(rows, (row) => row.projectId, ["proj-a"]);
    expect(group?.unfinished.map((row) => row.thread.id)).toEqual(["new", "pinned", "old"]);
    expect(
      group?.unfinished.filter((row) => isStale(row, NOW)).map((row) => row.thread.id),
    ).toEqual(["old"]);
  });
});

describe("unfinished sessions", () => {
  it("includes only active work, user waits, and the latest failed or interrupted turn", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const rows = buildWorkRows({
      threads: [
        thread("thread-duty-demo", { latestRun: run("completed") }),
        thread("running", { runtime: running }),
        thread("approval", { hasPendingApprovals: true }),
        thread("question", { hasPendingUserInput: true }),
        thread("plan", { hasActionableProposedPlan: true, latestRun: run("completed") }),
        thread("failed", { latestRun: run("failed") }),
        thread("interrupted", { latestRun: run("interrupted") }),
        thread("completed", {
          latestRun: run("completed"),
          lastVisitedAt: new Date(NOW - 1000).toISOString(),
        }),
        thread("empty"),
      ],
      snapshot: { ...snapshot, workItems: [] },
      localVisits: {},
      nowMs: NOW,
    });
    expect(
      rows
        .filter(isUnfinished)
        .map((row) => row.thread.id)
        .sort(),
    ).toEqual([
      "approval",
      "failed",
      "interrupted",
      "plan",
      "question",
      "running",
      "thread-duty-demo",
    ]);
  });

  it("keeps a completed parent with unfinished children and honors done and cancelled work records", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const item = snapshot.workItems[0]!;
    const child = (id: string, parentThreadId: string) =>
      thread(id, {
        latestRun: run("interrupted"),
        lineage: { parentThreadId, relationshipToParent: "subagent" } as never,
      });
    const rows = buildWorkRows({
      threads: [
        thread("parent", { latestRun: run("completed") }),
        child("unfinished-child", "parent"),
        child("closed-child", "parent"),
        thread("closed", { runtime: running }),
        child("old-failure", "closed"),
        thread("stopped", { latestRun: run("failed"), hasPendingApprovals: true }),
        thread("waiting-item", { latestRun: run("completed") }),
      ],
      snapshot: {
        ...emptyOrgSnapshot(),
        workItems: [
          { ...item, id: "done", threadId: "closed", parentItemId: null, status: "done" },
          {
            ...item,
            id: "cancelled",
            threadId: "stopped",
            parentItemId: null,
            status: "cancelled",
          },
          { ...item, id: "child", threadId: "closed-child", parentItemId: null, status: "done" },
          {
            ...item,
            id: "waiting",
            threadId: "waiting-item",
            parentItemId: null,
            status: "waiting_user",
          },
        ],
      },
      localVisits: {},
      nowMs: NOW,
    });
    expect(rows.filter(isUnfinished).map((row) => row.thread.id)).toEqual([
      "parent",
      "waiting-item",
    ]);
    expect(
      rows.find((row) => row.thread.id === "parent")?.unfinishedChildren.map(({ id }) => id),
    ).toEqual(["unfinished-child"]);
  });
});

describe("workStateLine", () => {
  it("says who holds the work and what it waits on", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const rows = buildWorkRows({
      threads: [thread("thread-duty-demo")],
      snapshot,
      localVisits: {},
      nowMs: NOW,
    });
    const line = workStateLine(rows[0]!, NOW);
    expect(line.tone).toBe("warn");
    expect(line.text).toMatch(/^等你拍板：/);
    expect(line.time).toBe("1 分钟前");
    // The title bar keeps one word; the rest goes in the hover.
    expect(line.short).toBe("等你");
  });

  it("keeps just 在做 for work in progress", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const rows = buildWorkRows({
      threads: [thread("thread-demo-board", { runtime: running })],
      snapshot: { ...snapshot, decisions: [] },
      localVisits: {},
      nowMs: NOW,
    });
    const line = workStateLine(rows[0]!, NOW);
    expect(line.tone).toBe("info");
    expect(line.short).toBe("在做");
  });

  it("formats relative time in Chinese", () => {
    expect(relativeTimeZh(NOW - 10_000, NOW)).toBe("刚刚");
    expect(relativeTimeZh(NOW - 2 * 3_600_000, NOW)).toBe("2 小时前");
    expect(relativeTimeZh(Date.parse("2026-12-01T10:00:00"), NOW)).toBe("12/01");
  });
});

describe("sidebar judgments", () => {
  const DAY = 86_400_000;
  const idle = (id: string, daysAgo: number, patch: Partial<WorkThread> = {}) =>
    thread(id, {
      createdAt: new Date(NOW - daysAgo * DAY).toISOString(),
      updatedAt: new Date(NOW - daysAgo * DAY).toISOString(),
      ...patch,
    });

  it("marks sessions untouched for at least 3 days and not finished", () => {
    const rows = buildWorkRows({
      threads: [
        idle("fresh", 1),
        idle("three-days", 3, { latestRun: run("interrupted", NOW - 3 * DAY) }),
        idle("stalled", 4, { latestRun: run("interrupted", NOW - 4 * DAY) }),
        idle("settled", 4, {
          settledOverride: "settled",
          latestRun: run("interrupted", NOW - 4 * DAY),
        }),
        idle("ancient", 40, { latestRun: run("interrupted", NOW - 40 * DAY) }),
      ],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
    });
    const stale = rows.filter((row) => isStale(row, NOW)).map((row) => row.thread.id);
    expect(stale).toEqual(["three-days", "stalled", "ancient"]);
  });

  it("queues 拍板 before 卡住 before 继续？, at most three 继续？, one line per piece of work", () => {
    const snapshot = sampleOrgSnapshot(NOW);
    const rows = buildWorkRows({
      threads: [
        thread("asking", { hasPendingUserInput: true }),
        thread("failed", {
          latestRun: {
            status: "failed",
            completedAt: new Date(NOW - 60_000).toISOString(),
          } as never,
        }),
        ...[4, 5, 6, 7].map((days) =>
          idle(`stalled-${days}`, days, { latestRun: run("interrupted", NOW - days * DAY) }),
        ),
      ],
      snapshot,
      localVisits: {},
      nowMs: NOW,
    });
    const queue = buildJudgmentQueue(rows, snapshot, NOW);
    const tags = queue.map((entry) => entry.tag);
    expect(tags).toEqual(
      tags.toSorted((a, b) => "拍板卡住验收继续？".indexOf(a) - "拍板卡住验收继续？".indexOf(b)),
    );
    expect(queue.find((entry) => entry.row?.thread.id === "asking")?.tag).toBe("拍板");
    expect(queue.find((entry) => entry.row?.thread.id === "failed")?.tag).toBe("卡住");
    const stalled = queue.filter((entry) => entry.tag === "继续？");
    expect(stalled.map((entry) => entry.row?.thread.id)).toEqual([
      "stalled-4",
      "stalled-5",
      "stalled-6",
    ]);
    expect(stalled[0]!.title).toBe("「stalled-4」4 天没动");
    const keys = queue.flatMap((entry) => (entry.row ? [entry.row.key] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("lists running work as 急 / 中 / 缓 with progress", () => {
    const rows = buildWorkRows({
      threads: [thread("mine", { runtime: running })],
      snapshot: emptyOrgSnapshot(),
      localVisits: {},
      nowMs: NOW,
    });
    const background = buildBackground(rows);
    expect(background.map((entry) => [entry.row.thread.id, entry.urgency])).toEqual([
      ["mine", "急"],
    ]);
    expect(background[0]!.progress).toBeNull();
  });
});

describe("sidebarRowStatus", () => {
  const row = (
    badge: Parameters<typeof sidebarRowStatus>[0]["badge"],
    patch: Partial<WorkThread> = {},
  ) => ({
    badge,
    thread: thread("t", patch),
  });

  it("says 在跑 for a running badge and for a thread that is working on its own", () => {
    expect(sidebarRowStatus(row({ kind: "running", done: 1, total: 3 }))).toBe("running");
    expect(sidebarRowStatus(row({ kind: "idle" }, { runtime: running }))).toBe("running");
  });

  it("says 等你 for 拍板 and 动手, and 失败 for a failed run", () => {
    expect(sidebarRowStatus(row({ kind: "decide" }))).toBe("needs-you");
    expect(sidebarRowStatus(row({ kind: "act" }))).toBe("needs-you");
    expect(sidebarRowStatus(row({ kind: "failed" }))).toBe("failed");
  });

  it("adds nothing to a finished or idle row, nor to an archived thread that still reports a run", () => {
    expect(sidebarRowStatus(row({ kind: "idle" }))).toBeNull();
    expect(sidebarRowStatus(row({ kind: "delivered" }))).toBeNull();
    expect(
      sidebarRowStatus(
        row({ kind: "idle" }, { runtime: running, archivedAt: new Date(NOW).toISOString() }),
      ),
    ).toBeNull();
  });

  it("lets waiting on the user outrank a run that is still going", () => {
    expect(sidebarRowStatus(row({ kind: "decide" }, { runtime: running }))).toBe("needs-you");
  });
});

it("does not ask to accept an already accepted managed delivery or a review child again", () => {
  const sample = sampleOrgSnapshot(NOW);
  const work = {
    ...sample.workItems[0]!,
    status: "done" as const,
    threadId: "delivered",
    parentItemId: null,
    reviewerBotId: "bot-radar",
  };
  const snapshot = { ...sample, decisions: [], workItems: [work] };
  const rows = buildWorkRows({
    threads: [thread("delivered")],
    snapshot,
    localVisits: {},
    nowMs: NOW,
  });
  expect(rows[0]?.item?.id).toBe(work.id);
  expect(buildJudgmentQueue(rows, snapshot, NOW)).toHaveLength(0);
  expect(
    buildJudgmentQueue(
      rows.map((row) => ({
        ...row,
        badge: { kind: "delivered" as const },
        item: { ...work, reviewForRunId: "review-run" },
      })),
      snapshot,
      NOW,
    ),
  ).toHaveLength(0);
});

describe("one inbox across the desk", () => {
  const collect = (threads: WorkThread[], snapshot = emptyOrgSnapshot(), skipped: string[] = []) =>
    projectInbox({
      rows: buildWorkRows({
        threads: threads as EnvironmentThreadShell[],
        snapshot,
        localVisits: {},
        nowMs: NOW,
      }),
      snapshot,
      nowMs: NOW,
      owners: new Map([["env:assistant", "bot-chief"]]),
      visits: {},
      answered: [],
      skipped,
      scheduled: [],
      board: [],
    });

  it("deduplicates rolled-up approval after rehydration and clears it on reply", () => {
    const shells = [
      thread("assistant", { pendingSubagentRequest: "approval" }),
      thread("worker", {
        hasPendingApprovals: true,
        runtime: running,
        delegatedFrom: { environmentId: "env", threadId: "assistant" } as never,
      }),
      thread("review", {
        runtime: running,
        lineage: { parentThreadId: "worker", relationshipToParent: "subagent" } as never,
      }),
    ];
    for (const state of [shells, JSON.parse(JSON.stringify(shells))]) {
      expect(collect(state).actions.map((e) => e.id)).toEqual(["thread:env:worker"]);
    }
    const answered = shells.map((t) => ({
      ...t,
      pendingSubagentRequest: null,
      hasPendingApprovals: false,
    }));
    expect(collect(answered).actions).toHaveLength(0);
    expect(
      collect([thread("assistant", { pendingSubagentRequest: "approval" })]).actions,
    ).toHaveLength(1);
  });

  it("keeps an assistant request and a proposed plan, with unread results and stale work separate", () => {
    const old = NOW - 4 * 86400000;
    const inbox = collect([
      thread("assistant", { hasPendingApprovals: true }),
      thread("plan", { hasActionableProposedPlan: true }),
      thread("stale", {
        latestRun: run("interrupted", old),
        updatedAt: new Date(old).toISOString(),
        createdAt: new Date(old).toISOString(),
      }),
      thread("result", { latestRun: run("completed"), lastVisitedAt: new Date(old).toISOString() }),
      thread("silent", { runtime: running }),
    ]);
    expect(inbox.actions.map((e) => e.id).sort()).toEqual([
      "thread:env:assistant",
      "thread:env:plan",
    ]);
    expect(inbox.suggestions.map((e) => e.id)).toEqual(["stale:env:stale"]);
    expect(inbox.results.map((e) => e.id)).toEqual(["result:env:result"]);
  });

  it("counts each open question once, stays deferred until restored and never resurrects a closed item", () => {
    const sample = sampleOrgSnapshot(NOW);
    const job = {
      ...sample.workItems[0]!,
      updatedAt: new Date(NOW - 9 * 86400000).toISOString(),
      status: "waiting_user" as const,
      threadId: null,
    };
    const choice = {
      ...sample.decisions[0]!,
      workItemId: job.id,
      status: "open" as const,
      threadId: null,
    };
    const snapshot = {
      ...sample,
      workItems: [job],
      decisions: [choice, { ...choice, id: "another" }],
    };
    expect(collect([], snapshot).actions).toHaveLength(2);
    const later = collect([], snapshot, ["decision:another"]);
    expect(later.later).toHaveLength(1);
    expect(later.actions).toHaveLength(1);
    expect(collect([], { ...snapshot, decisions: [] }).actions[0]?.itemId).toBe(job.id);
    expect(
      collect([], { ...snapshot, decisions: [], workItems: [{ ...job, status: "done" }] }).actions,
    ).toEqual([]);
  });

  it("doesn't also report a scheduler failure when the failed conversation is already shown", () => {
    const snapshot = emptyOrgSnapshot();
    const failed = {
      ...thread("scheduled", { latestRun: run("failed") }),
      source: { scheduledTaskId: "auto" },
    };
    const board = { folder: "/example", state: "user", title: "review", snoozed: false };
    const inbox = projectInbox({
      rows: buildWorkRows({
        threads: [failed as unknown as EnvironmentThreadShell],
        snapshot,
        localVisits: {},
        nowMs: NOW,
      }),
      snapshot,
      nowMs: NOW,
      owners: new Map(),
      visits: {},
      answered: [],
      skipped: [],
      board: [board, { ...board, snoozed: true, folder: "/parked" }] as BoardTask[],
      scheduled: [
        { id: "auto", enabled: true, lastRunStatus: "failed" },
        { id: "other", enabled: true, lastRunStatus: "failed" },
      ] as ScheduledTask[],
    });
    expect(inbox.actions.map((e) => e.id)).toEqual(["board:/example"]);
    expect(inbox.failures.map((e) => e.id)).toEqual(["automation:auto", "automation:other"]);
    expect(inbox.later.map((e) => e.id)).toEqual(["board:/parked"]);
  });
});

it("retains all 36 sources without asking the user to intervene", () => {
  const snapshot = emptyOrgSnapshot();
  const threads = ["quota", "missing"].map((id, index) => ({
    ...thread(id, { latestRun: run("failed") }),
    source: { scheduledTaskId: id },
    runtime: {
      status: "failed",
      lastError: index ? "工作目录不存在" : "额度用完了",
      lastErrorClass: index ? "provider_error" : "usage_limit",
      usageLimitResetAt: index ? null : new Date(NOW + 3600000).toISOString(),
    },
    limitRecovery: index
      ? null
      : { autoResume: true, runId: "limited", resetAt: new Date(NOW + 3600000).toISOString() },
    latestRun: { ...run("failed"), runId: "limited" },
  })) as unknown as EnvironmentThreadShell[];
  const rows = buildWorkRows({ threads, snapshot, localVisits: {}, nowMs: NOW });
  const board = Array.from({ length: 26 }, (_, i) => ({
    folder: "/" + i,
    title: "任务" + i,
    state: "user",
    state_since: new Date(NOW - (10 + Math.round((i * 33) / 25)) * 86400000).toISOString(),
    snoozed: true,
  })) as BoardTask[];
  const scheduled = Array.from({ length: 8 }, (_, i) => ({
    id: "s" + i,
    enabled: i < 7,
    lastRunStatus: "failed",
    lastRunError:
      i < 7
        ? "Missed a scheduled run because the server was not running at that time."
        : "工作目录不存在",
  })) as ScheduledTask[];
  const input = {
    rows,
    snapshot,
    nowMs: NOW,
    owners: new Map(),
    visits: {},
    answered: [],
    skipped: [],
    board,
    scheduled,
  };
  const inbox = projectInbox(input);
  expect(inbox.actions).toEqual([]);
  expect(new Set(inbox.later.map((e) => e.boardFolder)).size).toBe(26);
  expect(inbox.failures.map((e) => e.row?.thread.id)).toEqual(["missing"]);
  expect(scheduled.length + rows.length + board.length).toBe(36);
  expect(
    projectInbox({ ...input, board: board.map((t) => ({ ...t, snoozed: false })) }).actions,
  ).toEqual([]);
});
