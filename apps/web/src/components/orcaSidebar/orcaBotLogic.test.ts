import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  bucketAllThreads,
  buildBotDispatchPrompt,
  buildButlerBootstrapPrompt,
  classifyThreadsForBot,
  DEFAULT_AUTO_SHELF_HOURS,
  isThreadAutoShelved,
  isThreadExemptFromAutoShelf,
  resolveThreadOwnerBot,
  type OrcaBot,
} from "./orcaBotLogic";

const ENV_ID = EnvironmentId.make("env-1");
const PROJ_A = ProjectId.make("proj-a");
const PROJ_B = ProjectId.make("proj-b");

function makeThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    environmentId: ENV_ID,
    id: ThreadId.make(id),
    projectId: PROJ_A,
    title: `Thread ${id}`,
    createdAt: "2026-11-29T08:00:00.000Z",
    updatedAt: "2026-11-29T09:00:00.000Z",
    deletedAt: null,
    archivedAt: null,
    pinnedAt: null,
    pinOrder: null,
    settledAt: null,
    settledOverride: null,
    snoozedUntil: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingBackgroundTasks: [],
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
    },
    runtime: {
      status: "idle",
    },
    latestRun: {
      status: "completed",
      startedAt: "2026-11-29T08:50:00.000Z",
      completedAt: "2026-11-29T08:55:00.000Z",
    },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

const CHIEF_BOT: OrcaBot = {
  id: "bot-chief",
  name: "星尘总管家",
  avatar: "星",
  accent: "violet",
  isChief: true,
  primaryThreadKey: null,
  role: "统筹全局",
  soul: "大目标拆解",
  memory: "全局记忆",
  projectKeys: [],
  keywords: [],
  threadKeys: [],
  excludedThreadKeys: [],
  collapsed: false,
  createdAt: "2026-11-29T00:00:00.000Z",
};

const SAMPLE_BOT: OrcaBot = {
  id: "bot-1",
  name: "星尘发版官",
  avatar: "发",
  accent: "blue",
  role: "管理构建与发版",
  soul: "发布前必须审批",
  memory: "先检查空间",
  projectKeys: [],
  keywords: ["星尘", "发版", "pr"],
  threadKeys: [`${ENV_ID}:t-manual`],
  excludedThreadKeys: [`${ENV_ID}:t-excluded`],
  collapsed: false,
  createdAt: "2026-11-29T00:00:00.000Z",
};

const MEDIA_BOT: OrcaBot = {
  id: "bot-2",
  name: "自媒体主编",
  avatar: "媒",
  accent: "amber",
  role: "内容与宣发",
  soul: "双语规范",
  memory: "配图交 Codex",
  projectKeys: [],
  keywords: ["星尘", "小红书"],
  threadKeys: [],
  excludedThreadKeys: [],
  collapsed: true,
  createdAt: "2026-11-29T00:00:00.000Z",
};

describe("orcaBotLogic", () => {
  it("classifies bot threads, hides subagents/excluded, and orders needs_you before working", () => {
    const projectTitles = new Map<string, string>([
      [`${ENV_ID}:${PROJ_A}`, "Stardust"],
      [`${ENV_ID}:${PROJ_B}`, "Other"],
    ]);

    const threads = [
      makeThread("t-running", {
        title: "星尘打包压测",
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
        updatedAt: "2026-11-29T10:00:00.000Z",
      }),
      makeThread("t-approval", {
        title: "发版审批",
        hasPendingApprovals: true,
        updatedAt: "2026-11-29T09:30:00.000Z",
      }),
      makeThread("t-manual", {
        title: "普通名字但手动归入",
        projectId: PROJ_B,
        updatedAt: "2026-11-29T09:00:00.000Z",
      }),
      makeThread("t-excluded", {
        title: "星尘但手动移出",
      }),
      makeThread("t-subagent", {
        title: "星尘子代理碎片",
        lineage: {
          parentThreadId: ThreadId.make("t-running"),
          relationshipToParent: "subagent",
        } as EnvironmentThreadShell["lineage"],
      }),
      makeThread("t-settled", {
        title: "星尘旧工单",
        settledOverride: "settled",
        settledAt: "2026-11-29T07:00:00.000Z",
      }),
    ];

    const stats = classifyThreadsForBot({
      bot: SAMPLE_BOT,
      threads,
      projectTitleByKey: projectTitles,
      localVisits: {},
      nowIso: "2026-11-29T10:15:00.000Z",
      maxVisibleActive: 2,
    });

    expect(stats.active.map((t) => t.id)).toEqual(["t-approval", "t-running", "t-manual"]);
    expect(stats.visibleActive.map((t) => t.id)).toEqual(["t-approval", "t-running"]);
    expect(stats.hiddenActiveCount).toBe(1);
    expect(stats.needsYouCount).toBe(1);
    expect(stats.workingCount).toBe(1);
    expect(stats.settled.map((t) => t.id)).toEqual(["t-settled"]);
  });

  it("enforces unique specialist ownership, whole-word ASCII keyword matching, and chief butler aggregation", () => {
    const bots = [CHIEF_BOT, SAMPLE_BOT, MEDIA_BOT];
    const falsePositive = makeThread("t-fp", { title: "improve project prompt" });
    const exactPr = makeThread("t-pr", { title: "Review PR #42" });
    const sharedKeyword = makeThread("t-shared", { title: "星尘小红书海报" });

    expect(resolveThreadOwnerBot(bots, falsePositive)).toBeNull();
    expect(resolveThreadOwnerBot(bots, exactPr)?.id).toBe("bot-1");
    // Only first matching specialist owns it; no duplicate ownership across specialists.
    expect(resolveThreadOwnerBot(bots, sharedKeyword)?.id).toBe("bot-1");

    const chiefStats = classifyThreadsForBot({
      bot: CHIEF_BOT,
      allBots: bots,
      threads: [falsePositive, exactPr, sharedKeyword],
      projectTitleByKey: new Map(),
      localVisits: {},
      nowIso: "2026-11-29T10:15:00.000Z",
    });
    expect(chiefStats.active).toHaveLength(3);
  });

  it("buckets threads cleanly into needsYou, working, doneToday, and recent (pinned + 7d)", () => {
    const threads = [
      makeThread("t-need", { hasPendingUserInput: true }),
      makeThread("t-work", {
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      }),
      makeThread("t-done", {
        settledOverride: "settled",
        settledAt: "2026-11-29T09:40:00.000Z",
      }),
      makeThread("t-pinned", {
        pinnedAt: "2026-11-28T09:00:00.000Z",
        updatedAt: "2026-11-28T09:00:00.000Z",
        latestRun: {
          status: "completed",
          startedAt: "2026-11-28T08:50:00.000Z",
          completedAt: "2026-11-28T09:00:00.000Z",
        } as EnvironmentThreadShell["latestRun"],
      }),
      makeThread("t-old-done", {
        settledOverride: "settled",
        settledAt: "2026-11-20T09:40:00.000Z",
        updatedAt: "2026-11-20T09:40:00.000Z",
        latestRun: {
          status: "completed",
          startedAt: "2026-11-20T09:30:00.000Z",
          completedAt: "2026-11-20T09:40:00.000Z",
        } as EnvironmentThreadShell["latestRun"],
      }),
    ];

    const buckets = bucketAllThreads({
      threads,
      acknowledgedErrors: {},
      localVisits: {},
      nowIso: "2026-11-29T10:15:00.000Z",
    });

    expect(buckets.needsYou.map((t) => t.id)).toEqual(["t-need"]);
    expect(buckets.working.map((t) => t.id)).toEqual(["t-work"]);
    expect(buckets.doneToday.map((t) => t.id)).toEqual(["t-done"]);
    expect(buckets.recent.map((t) => t.id)).toEqual(["t-pinned", "t-done"]);
  });

  it("builds structured dispatch and butler bootstrap prompts with SOUL and MEMORY", () => {
    const prompt = buildBotDispatchPrompt(SAMPLE_BOT, "完成 v0.9.1 打包");
    expect(prompt).toContain("[BOT: 星尘发版官]");
    expect(prompt).toContain("发布前必须审批");
    expect(prompt).toContain("先检查空间");
    expect(prompt).toContain("完成 v0.9.1 打包");

    const butlerPrompt = buildButlerBootstrapPrompt(CHIEF_BOT, {
      needsYouCount: 2,
      workingCount: 3,
    });
    expect(butlerPrompt).toContain("星尘总管家");
    expect(butlerPrompt).toContain("待我处理 2 项");
  });

  it("auto-shelves idle threads past configurable threshold while keeping all 4 exemptions active", () => {
    const nowIso = "2026-11-30T12:00:00.000Z";
    const mkTimedThread = (
      id: string,
      hoursAgo: number,
      overrides: Partial<EnvironmentThreadShell> = {},
    ) => {
      const ts = new Date(Date.parse(nowIso) - hoursAgo * 3600_000).toISOString();
      return makeThread(id, {
        title: `星尘 ${id}`,
        createdAt: ts,
        updatedAt: ts,
        latestRun: {
          runId: `run-${id}`,
          status: "completed",
          startedAt: ts,
          completedAt: ts,
        } as unknown as EnvironmentThreadShell["latestRun"],
        ...overrides,
      });
    };

    const recent12h = mkTimedThread("t-12h", 12);
    const edge36h = mkTimedThread("t-36h", 36);
    const stale60h = mkTimedThread("t-60h", 60);
    const stale120h = mkTimedThread("t-120h", 120);
    const runningOld = mkTimedThread("t-running-old", 96, {
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const approvalOld = mkTimedThread("t-approval-old", 96, {
      hasPendingApprovals: true,
    });
    const replyOld = mkTimedThread("t-reply-old", 96, {
      hasPendingUserInput: true,
    });
    const unreadOld = mkTimedThread("t-unread-old", 96);
    const unackFailedOld = mkTimedThread("t-failed-unack", 96, {
      latestRun: {
        runId: "run-failed-unack",
        status: "failed",
        startedAt: "2026-11-26T10:00:00.000Z",
        completedAt: "2026-11-26T12:00:00.000Z",
      } as unknown as EnvironmentThreadShell["latestRun"],
    });
    const ackFailedOld = mkTimedThread("t-failed-ack", 96, {
      latestRun: {
        runId: "run-failed-ack",
        status: "failed",
        startedAt: "2026-11-26T10:00:00.000Z",
        completedAt: "2026-11-26T12:00:00.000Z",
      } as unknown as EnvironmentThreadShell["latestRun"],
    });
    const pinnedOld = mkTimedThread("t-pinned-old", 240, {
      pinnedAt: "2026-11-20T12:00:00.000Z",
    });

    const localVisits = {
      [`${ENV_ID}:t-unread-old`]: "2026-11-20T00:00:00.000Z",
    };
    const acknowledgedErrors = {
      [`${ENV_ID}:t-failed-ack`]: "run-failed-ack",
    };

    const allThreads = [
      recent12h,
      edge36h,
      stale60h,
      stale120h,
      runningOld,
      approvalOld,
      replyOld,
      unreadOld,
      unackFailedOld,
      ackFailedOld,
      pinnedOld,
    ];

    expect(DEFAULT_AUTO_SHELF_HOURS).toBe(48);
    expect(isThreadExemptFromAutoShelf({ thread: stale60h, localVisits, acknowledgedErrors })).toBe(
      false,
    );
    expect(
      isThreadExemptFromAutoShelf({ thread: runningOld, localVisits, acknowledgedErrors }),
    ).toBe(true);
    expect(
      isThreadExemptFromAutoShelf({ thread: approvalOld, localVisits, acknowledgedErrors }),
    ).toBe(true);
    expect(isThreadExemptFromAutoShelf({ thread: replyOld, localVisits, acknowledgedErrors })).toBe(
      true,
    );
    expect(
      isThreadExemptFromAutoShelf({ thread: unreadOld, localVisits, acknowledgedErrors }),
    ).toBe(true);
    expect(
      isThreadExemptFromAutoShelf({ thread: unackFailedOld, localVisits, acknowledgedErrors }),
    ).toBe(true);
    expect(
      isThreadExemptFromAutoShelf({ thread: ackFailedOld, localVisits, acknowledgedErrors }),
    ).toBe(false);
    expect(
      isThreadExemptFromAutoShelf({ thread: pinnedOld, localVisits, acknowledgedErrors }),
    ).toBe(true);

    expect(isThreadAutoShelved({ thread: stale60h, nowIso, localVisits, acknowledgedErrors })).toBe(
      true,
    );
    expect(isThreadAutoShelved({ thread: edge36h, nowIso, localVisits, acknowledgedErrors })).toBe(
      false,
    );
    expect(
      isThreadAutoShelved({
        thread: edge36h,
        nowIso,
        autoShelfHours: 24,
        localVisits,
        acknowledgedErrors,
      }),
    ).toBe(true);
    expect(
      isThreadAutoShelved({
        thread: stale60h,
        nowIso,
        autoShelfHours: 72,
        localVisits,
        acknowledgedErrors,
      }),
    ).toBe(false);
    expect(
      isThreadAutoShelved({
        thread: stale120h,
        nowIso,
        autoShelfHours: 0,
        localVisits,
        acknowledgedErrors,
      }),
    ).toBe(false);

    // Default 48h buckets
    const buckets48 = bucketAllThreads({
      threads: allThreads,
      acknowledgedErrors,
      localVisits,
      nowIso,
    });
    expect(buckets48.needsYou.map((t) => t.id)).toEqual([
      "t-approval-old",
      "t-reply-old",
      "t-failed-unack",
      "t-unread-old",
    ]);
    expect(buckets48.working.map((t) => t.id)).toEqual(["t-running-old"]);
    expect(buckets48.activeIdle.map((t) => t.id)).toEqual(["t-12h", "t-36h", "t-pinned-old"]);
    expect(buckets48.shelved.map((t) => t.id)).toEqual(["t-60h", "t-failed-ack", "t-120h"]);

    // Configurable 24h vs 72h vs disabled (0)
    const buckets24 = bucketAllThreads({
      threads: allThreads,
      acknowledgedErrors,
      localVisits,
      nowIso,
      autoShelfHours: 24,
    });
    expect(buckets24.activeIdle.map((t) => t.id)).toEqual(["t-12h", "t-pinned-old"]);
    expect(buckets24.shelved.map((t) => t.id)).toEqual([
      "t-36h",
      "t-60h",
      "t-failed-ack",
      "t-120h",
    ]);

    const buckets72 = bucketAllThreads({
      threads: allThreads,
      acknowledgedErrors,
      localVisits,
      nowIso,
      autoShelfHours: 72,
    });
    expect(buckets72.activeIdle.map((t) => t.id)).toEqual([
      "t-12h",
      "t-36h",
      "t-60h",
      "t-pinned-old",
    ]);
    expect(buckets72.shelved.map((t) => t.id)).toEqual(["t-failed-ack", "t-120h"]);

    const bucketsOff = bucketAllThreads({
      threads: allThreads,
      acknowledgedErrors,
      localVisits,
      nowIso,
      autoShelfHours: 0,
    });
    expect(bucketsOff.shelved).toEqual([]);
    expect(bucketsOff.activeIdle.map((t) => t.id)).toEqual([
      "t-12h",
      "t-36h",
      "t-60h",
      "t-failed-ack",
      "t-120h",
      "t-pinned-old",
    ]);

    // Bot stats mirror active vs shelved cleanly
    const botStats = classifyThreadsForBot({
      bot: SAMPLE_BOT,
      threads: allThreads,
      projectTitleByKey: new Map(),
      localVisits,
      acknowledgedErrors,
      nowIso,
    });
    expect(botStats.shelved.map((t) => t.id)).toEqual(["t-60h", "t-failed-ack", "t-120h"]);
    expect(botStats.active.map((t) => t.id)).toContain("t-pinned-old");
    expect(botStats.active.map((t) => t.id)).not.toContain("t-60h");
  });
});
