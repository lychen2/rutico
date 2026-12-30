import { beforeEach as beforeLocaleCase } from "vite-plus/test";
import { testUiLocale } from "../../../test/uiLocale";

beforeLocaleCase(() => {
  const locale = testUiLocale("zh-CN");
  return () => locale[Symbol.dispose]();
});
import { describe, expect, it } from "vite-plus/test";

import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { attentionEntries, buildSignals, buildWorkRows, type WorkThread } from "./workdeskLogic";
import { buildCardModel, shortQuotaName } from "./workdeskCardLogic";
import {
  botShortState,
  dutyTime,
  isDutyTask,
  taskTime,
  threadHoldsDecision,
} from "./workdeskTeamLogic";

const NOW = Date.parse("2026-12-03T08:20:00");
const snapshot = sampleOrgSnapshot(NOW);
const bot = (id: string) => snapshot.bots.find((candidate) => candidate.id === id)!;

describe("团队", () => {
  it("names each Bot's state in a word on its row", () => {
    expect(botShortState(bot("bot-chief"), snapshot, NOW)).toMatch(/^\d 等你$/);
    expect(botShortState(bot("bot-release"), snapshot, NOW)).toBe("等你动手");
    expect(botShortState(bot("bot-radar"), snapshot, NOW)).toBe("09:30");
  });
});

describe("the right card", () => {
  it("lists only what waits on the user and what runs, and counts the rest", () => {
    const model = buildCardModel({
      snapshot,
      scope: { kind: "bot", bot: bot("bot-chief") },
      tasks: [],
      nowMs: NOW,
    });
    expect(model.needs.length).toBeGreaterThan(0);
    expect(model.needs.every((row) => row.state === "拍板" || row.state === "动手")).toBe(true);
    expect(model.running.find((row) => row.title === "样稿标尺跳动")?.state).toBe("2/3");
    expect(model.automations.map((row) => row.id)).toContain("duty:duty-demo");
    const ids = [...model.needs, ...model.running, ...model.planned, ...model.ended].map(
      (row) => row.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shortens account names on the capsule", () => {
    expect(shortQuotaName("Claude 81 号")).toBe("81 号");
    expect(shortQuotaName("Claude 82 号")).toBe("82 号");
    expect(shortQuotaName("Codex 1")).toBe("1 号");
    expect(shortQuotaName("ChatGPT - 坤")).toBe("坤");
    expect(shortQuotaName("Grok")).toBe("Grok");
  });
});

describe("定时", () => {
  it("names a duty's and a task's time in a word or two", () => {
    const duty = snapshot.duties[0]!;
    expect(dutyTime(duty, NOW)).toBe("01:00");
    expect(dutyTime({ ...duty, active: false }, NOW)).toBe("已暂停");
    const task = { enabled: true, nextRunAt: null };
    expect(taskTime({ ...task, schedule: { type: "fixed_time", timeOfDay: "18:00" } })).toBe("18:00");
    expect(
      taskTime({ ...task, schedule: { type: "fixed_time", timeOfDay: "08:00", weekdays: [1] } }),
    ).toBe("每周一");
    expect(taskTime({ ...task, schedule: { type: "interval", everyMs: 2 * 3_600_000 } })).toBe(
      "每 2 小时",
    );
    expect(
      taskTime({ ...task, enabled: false, schedule: { type: "fixed_time", timeOfDay: "18:00" } }),
    ).toBe("已暂停");
    expect(isDutyTask({ id: "org-duty:duty-demo" as never })).toBe(true);
    expect(isDutyTask({ id: "task-a" as never })).toBe(false);
  });
});

describe("需要你", () => {
  it("keeps one entry per piece of work and leaves results to their badge", () => {
    const thread = (id: string): WorkThread =>
      ({
        environmentId: "env",
        id,
        projectId: "proj-a",
        title: id,
        archivedAt: null,
        deletedAt: null,
        settledOverride: null,
        settledAt: null,
        pinnedAt: null,
        hasPendingApprovals: false,
        hasPendingUserInput: false,
        latestRun: null,
        runtime: null,
        lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
        delegatedFrom: null,
        pendingBackgroundTasks: [],
        lastVisitedAt: null,
        createdAt: new Date(NOW - 3_600_000).toISOString(),
        updatedAt: new Date(NOW - 60_000).toISOString(),
        latestUserMessageAt: null,
      }) as never;
    const rows = buildWorkRows({
      threads: [thread("thread-duty-demo")],
      snapshot,
      localVisits: {},
      nowMs: NOW,
    });
    const entries = attentionEntries(buildSignals(rows, snapshot, null));
    expect(entries.filter((entry) => entry.row !== null)).toHaveLength(1);
    expect(entries.every((entry) => entry.kind !== "result")).toBe(true);
    expect(threadHoldsDecision(snapshot, "thread-duty-demo", "dec-demo-board")).toBe(true);
    expect(threadHoldsDecision(snapshot, "thread-duty-demo", "dec-swap")).toBe(false);
  });
});
