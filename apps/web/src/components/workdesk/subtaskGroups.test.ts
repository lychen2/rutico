import { beforeEach as beforeLocaleCase } from "vite-plus/test";
import { testUiLocale } from "../../../test/uiLocale";

beforeLocaleCase(() => {
  const locale = testUiLocale("zh-CN");
  return () => locale[Symbol.dispose]();
});
import { describe, expect, it } from "vite-plus/test";

import {
  elapsedZh,
  foldRecent,
  groupSubtasks,
  phaseOfTaskStatus,
  reasonLine,
  shortAgoZh,
  type SubtaskEntry,
} from "./subtaskGroups";

const NOW = Date.parse("2026-12-06T10:00:00Z");

const entry = (key: string, patch: Partial<SubtaskEntry> = {}): SubtaskEntry => ({
  key,
  title: key,
  phase: "done",
  tag: null,
  reason: null,
  model: "Codex",
  startedAtMs: null,
  updatedAtMs: NOW,
  target: null,
  ...patch,
});

describe("子任务分组", () => {
  it("maps a task's status to a group", () => {
    expect(phaseOfTaskStatus("failed")).toEqual({ phase: "attention", tag: "failed" });
    expect(phaseOfTaskStatus("interrupted")).toEqual({ phase: "attention", tag: "interrupted" });
    expect(phaseOfTaskStatus("waiting")).toEqual({ phase: "attention", tag: "waiting" });
    expect(phaseOfTaskStatus("running").phase).toBe("running");
    expect(phaseOfTaskStatus("pending").phase).toBe("running");
    for (const status of ["completed", "cancelled", "idle"] as const)
      expect(phaseOfTaskStatus(status)).toEqual({ phase: "done", tag: null });
  });

  it("splits 1 failed, 1 running and 19 done and leaves empty groups empty", () => {
    const entries = [
      ...Array.from({ length: 19 }, (_, index) =>
        entry(`done-${index}`, { updatedAtMs: NOW - index * 60_000 }),
      ),
      entry("run", { phase: "running", startedAtMs: NOW - 1000 }),
      entry("fail", { phase: "attention", tag: "failed", reason: "x" }),
    ];
    const groups = groupSubtasks(entries);
    expect(groups.attention.map((item) => item.key)).toEqual(["fail"]);
    expect(groups.running.map((item) => item.key)).toEqual(["run"]);
    expect(groups.done).toHaveLength(19);
    expect(groupSubtasks([])).toEqual({ attention: [], running: [], done: [] });
    expect(groupSubtasks([entry("only")]).attention).toEqual([]);
  });

  it("orders each group newest first, ties by key", () => {
    const groups = groupSubtasks([
      entry("b", { updatedAtMs: NOW - 5 }),
      entry("a", { updatedAtMs: NOW - 5 }),
      entry("c", { updatedAtMs: NOW }),
      entry("old-run", { phase: "running", startedAtMs: NOW - 9000 }),
      entry("new-run", { phase: "running", startedAtMs: NOW - 1000 }),
    ]);
    expect(groups.done.map((item) => item.key)).toEqual(["c", "a", "b"]);
    expect(groups.running.map((item) => item.key)).toEqual(["new-run", "old-run"]);
  });

  it("folds all but the newest few and counts what is hidden", () => {
    const items = [1, 2, 3, 4, 5, 6];
    expect(foldRecent(items, 4)).toEqual({ shown: [1, 2, 3, 4], hidden: 2 });
    expect(foldRecent(items.slice(0, 3), 4)).toEqual({ shown: [1, 2, 3], hidden: 0 });
    expect(foldRecent([], 4)).toEqual({ shown: [], hidden: 0 });
  });

  it("writes running time and age in short Chinese", () => {
    expect(elapsedZh(42_000)).toBe("42 秒");
    expect(elapsedZh((13 * 60 + 42) * 1000)).toBe("13 分 42 秒");
    expect(elapsedZh(2 * 3_600_000 + 5 * 60_000)).toBe("2 小时 5 分");
    expect(shortAgoZh(NOW - 14 * 60_000, NOW)).toBe("14 分钟");
    expect(shortAgoZh(NOW - 3_600_000, NOW)).toBe("1 小时");
    expect(shortAgoZh(NOW - 10_000, NOW)).toBe("刚刚");
    expect(shortAgoZh(NOW - 3 * 86_400_000, NOW)).toBe("3 天");
    expect(shortAgoZh(0, NOW)).toBe("");
  });

  it("takes one short line of a result as the reason", () => {
    expect(reasonLine("\n  模拟器连接中断，没拍完\n详情……", "没有跑完")).toBe(
      "模拟器连接中断，没拍完",
    );
    expect(reasonLine(null, "没有跑完")).toBe("没有跑完");
    expect(reasonLine("长".repeat(80), "x")).toHaveLength(60);
  });
});
