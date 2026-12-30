import { describe, expect, it } from "vite-plus/test";
import type { OrgDispatchResult, OrgDuty } from "@t3tools/contracts";

import { sampleOrgSnapshot } from "./orgFixtures";
import {
  awaySummary,
  botLedger,
  botShortName,
  botStatusLine,
  dispatchReceipt,
  dutyWakeLabel,
  emptyOrgSnapshot,
  formatUsd,
  greeting,
  isDispatchPrompt,
  legacyBotToOrgBot,
  orgUsageSummary,
  overviewFooter,
  overviewLanes,
  prettyModelSlug,
  roundCardModel,
  threadKindPill,
  threadOrgContext,
  threadStatsSegment,
  workItemAction,
  workSourceLabel,
  workStatusPill,
} from "./orgLogic";

const NOW = Date.parse("2026-12-03T08:20:00");
const snapshot = sampleOrgSnapshot(NOW);
const bot = (id: string) => snapshot.bots.find((candidate) => candidate.id === id)!;

describe("bots", () => {
  it("shortens names for sub-lines", () => {
    expect(botShortName(bot("bot-chief"))).toBe("总管家");
    expect(botShortName(bot("bot-release"))).toBe("发版官");
    expect(botShortName(bot("bot-radar"))).toBe("巡检");
  });

  it("reports work and waits, help alone, and the next wake when idle", () => {
    expect(botStatusLine(bot("bot-chief"), snapshot, NOW).parts.map((part) => part.text)).toEqual(
      ["在做 6", "等你 2"],
    );
    expect(botStatusLine(bot("bot-release"), snapshot, NOW).parts).toEqual([
      { text: "需要你帮忙", tone: "warn" },
    ]);
    expect(botStatusLine(bot("bot-radar"), snapshot, NOW).parts[0]?.text).toBe("每天 09:30 醒来");
    expect(botStatusLine(bot("bot-media"), snapshot, NOW).parts[0]?.text).toMatch(/^空闲 · 周/);
  });

  it("maps browser-stored Bots onto the contract", () => {
    const imported = legacyBotToOrgBot(
      {
        id: "bot-x",
        name: "测试",
        avatar: "测",
        accent: "amber",
        role: "r",
        soul: "s",
        memory: "m",
        projectKeys: ["env-1:proj-1"],
        keywords: [],
        threadKeys: [],
        excludedThreadKeys: [],
        collapsed: false,
        createdAt: "2026-11-29T00:00:00.000Z",
      },
      "2026-12-03T00:00:00.000Z",
    );
    expect(imported).toMatchObject({
      accent: "orange",
      isChief: false,
      projectIds: ["proj-1"],
      modelSelection: null,
      dailyBudgetUsd: null,
    });
  });
});

describe("time and money", () => {
  const duty = (patch: Partial<OrgDuty>): OrgDuty => ({ ...snapshot.duties[0]!, ...patch });

  it("labels duty wake-ups the way the sidebar shows them", () => {
    expect(dutyWakeLabel(snapshot.duties[0]!, NOW)).toBe("今晚 01:00");
    expect(dutyWakeLabel(snapshot.duties[1]!, NOW)).toBe("每天 09:30");
    expect(dutyWakeLabel(snapshot.duties[2]!, NOW)).toMatch(/^周/);
    expect(dutyWakeLabel(duty({ active: false }), NOW)).toBe("已暂停");
    expect(
      dutyWakeLabel(
        duty({ nextWakeAt: null, schedule: { type: "interval", everyMs: 6 * 3_600_000 } }),
        NOW,
      ),
    ).toBe("每 6 小时");
  });

  it("prettifies a model slug when the catalog is missing", () => {
    expect(prettyModelSlug("claude-opus-5-5")).toBe("Opus 5.5");
    expect(prettyModelSlug("gpt-5.5-codex")).toBe("Gpt 5.5 Codex");
  });

  it("formats dollars compactly", () => {
    expect(formatUsd(3.2)).toBe("$3.2");
    expect(formatUsd(0.82)).toBe("$0.82");
    expect(formatUsd(10)).toBe("$10");
    expect(formatUsd(0)).toBe("$0");
  });

  it("greets by the hour", () => {
    expect(greeting(Date.parse("2026-12-03T08:00:00"))).toBe("早上好");
    expect(greeting(Date.parse("2026-12-03T15:00:00"))).toBe("下午好");
    expect(greeting(Date.parse("2026-12-03T23:00:00"))).toBe("晚上好");
  });
});

describe("overview", () => {
  it("summarises the time away", () => {
    expect(awaySummary(snapshot, Date.parse("2026-12-03T00:00:00"))).toEqual({
      done: 3,
      running: 6,
      needYou: 3,
    });
  });

  it("splits decisions into the decide and help lanes, decisions before challenges", () => {
    const lanes = overviewLanes(snapshot, NOW);
    expect(lanes.decide.map((decision) => decision.id)).toEqual(["dec-demo-board", "dec-chat"]);
    expect(lanes.help.map((decision) => decision.id)).toEqual(["dec-swap"]);
  });

  it("lists today's results first, then running work, with owner and worker", () => {
    const lanes = overviewLanes(snapshot, NOW);
    expect(lanes.progress[0]).toMatchObject({
      title: "样例列表图标被裁已修复",
      sub: "值班 · Codex → 复核 Sonnet · 测试 12/12 · 分支 demo-review",
      state: "done",
    });
    expect(lanes.progress.filter((entry) => entry.state === "running")[0]?.sub).toContain(
      "进行中",
    );
    expect(overviewLanes(emptyOrgSnapshot(), NOW)).toEqual({ decide: [], help: [], progress: [] });
  });

  it("totals the footer strip", () => {
    expect(overviewFooter(snapshot)).toEqual({
      running: 1,
      children: 5,
      spentToday: 4.9,
      budget: 10,
    });
  });
});

describe("bot page", () => {
  it("counts the ledger tabs and orders running before waiting before done", () => {
    const ledger = botLedger(snapshot, "bot-chief");
    // Split-off children (派发接口/回执/测试) stay under their parent.
    expect(ledger.counts).toMatchObject({ running: 3, waiting: 1, done: 2, duties: 1 });
    expect(ledger.items.all[0]?.status).toBe("reviewing");
    expect(ledger.items.all.findIndex((item) => item.status === "waiting_user")).toBe(3);
    expect(ledger.items.all.at(-1)?.status).toBe("done");
  });

  it("names status, source and the row action", () => {
    const jitter = snapshot.workItems.find((item) => item.id === "wi-jitter")!;
    const waiting = snapshot.workItems.find((item) => item.id === "wi-demo-board")!;
    const done = snapshot.workItems.find((item) => item.id === "wi-badges-done")!;
    expect(workStatusPill(jitter)).toEqual({ label: "进行中 · 2/3 步", tone: "info" });
    expect(workStatusPill(waiting).tone).toBe("warn");
    expect(workStatusPill(done).label).toBe("已完成 · 已验收");
    expect(workSourceLabel(jitter, snapshot)).toBe("值班发现");
    expect(workSourceLabel(waiting, snapshot)).toBe("总管家提出");
    expect(workItemAction(waiting)).toEqual({ label: "去决定", tone: "warn" });
    expect(workItemAction(done).label).toBe("看结果");
  });

  it("builds the dispatch receipt and its convert action", () => {
    const result: OrgDispatchResult = {
      workItem: snapshot.workItems[2]!,
      duty: null,
      threadId: "thread-dispatch",
      interpretedKind: "task",
      modelLabel: "Opus 5.5",
    };
    expect(dispatchReceipt(result, bot("bot-chief"))).toMatchObject({
      kindLabel: "一次性任务",
      kindNote: "做完即结束",
      who: "Codex · Sonnet 界面",
      convertLabel: "改成长期职责",
    });
    const duty = dispatchReceipt(
      { ...result, interpretedKind: "duty", workItem: { ...result.workItem, workerLabel: null } },
      bot("bot-chief"),
    );
    expect(duty.kindLabel).toBe("长期职责");
    expect(duty.who).toBe("总管家统筹 → Opus 5.5");
    expect(duty.convertLabel).toBe("改成一次性任务");
  });
});

describe("bot thread", () => {
  it("finds the duty, its rounds, decisions and the work it started", () => {
    const context = threadOrgContext(snapshot, "thread-duty-demo")!;
    expect(context.kind).toBe("duty");
    expect(threadKindPill(context)).toBe("长期职责 · 第 2 轮");
    expect(context.rounds).toHaveLength(1);
    expect(context.decisions.map((decision) => decision.id)).toEqual(["dec-demo-board"]);
    expect(context.workItems.map((item) => item.id)).toContain("wi-jitter");
    expect(threadStatsSegment(context)).toEqual({
      runningChildren: 2,
      roundCost: 0.82,
      budget: 5,
      budgetLabel: "职责预算",
    });
  });

  it("treats a task thread as a task and the user's own threads as none", () => {
    expect(threadKindPill(threadOrgContext(snapshot, "thread-dispatch")!)).toBe("任务");
    expect(threadOrgContext(snapshot, "thread-mine")).toBeNull();
    expect(threadOrgContext(snapshot, null)).toBeNull();
  });

  it("folds only the long dispatch prompt", () => {
    const context = threadOrgContext(snapshot, "thread-duty-demo")!;
    expect(isDispatchPrompt(`【Bot】\n准则……\n${context.goal}\n${"x".repeat(60)}`, context)).toBe(
      true,
    );
    expect(isDispatchPrompt(context.goal, context)).toBe(false);
    expect(isDispatchPrompt("随便问问", context)).toBe(false);
  });

  it("describes the round card", () => {
    const model = roundCardModel(snapshot.rounds[0]!, snapshot);
    expect(model.started).toEqual([
      { title: "样例列表图标被裁", worker: "Codex 修 → Sonnet 复核" },
      { title: "样稿标尺跳动", worker: "Sonnet 5.5 → 复核 Codex" },
    ]);
    expect(model.waitingNote).toBe("等你决定 1 项，见下方。不影响上面 2 项继续");
  });
});

describe("usage", () => {
  it("separates the user's own spend from each Bot and sums overnight", () => {
    const usage = orgUsageSummary(snapshot);
    expect(usage.overnight).toBeCloseTo(3.2);
    expect(usage.rows.map((row) => row.label)).toEqual([
      "你自己的会话",
      "巡检与雷达",
      "星尘总管家",
      "星尘发版官",
    ]);
    expect(usage.botsToday).toBeCloseTo(4.9);
    expect(usage.budget).toBe(10);
  });
});
