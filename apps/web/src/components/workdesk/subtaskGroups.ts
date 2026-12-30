import { deskText } from "./deskText";
import { readCustomLocale } from "../../i18n/customLocale";
import type { OrchestrationV2Subagent } from "@t3tools/contracts";

/**
 * The right card's 子任务 page in three groups, top to bottom: 要你判断 (failed, interrupted or
 * waiting on the user) → 在跑 → 已完成. Pure, so grouping, order and fold counts are testable.
 */
export type SubtaskPhase = "attention" | "running" | "done";

/** The word on the amber small tag of a task that needs the user. */
export type SubtaskTag = "failed" | "interrupted" | "waiting";

export interface SubtaskEntry {
  readonly key: string;
  readonly title: string;
  readonly phase: SubtaskPhase;
  readonly tag: SubtaskTag | null;
  /** One line on why it needs the user; null outside 要你判断. */
  readonly reason: string | null;
  /** Who runs it, e.g. "Codex" or "Sonnet 5.5". */
  readonly model: string;
  readonly driver?: OrchestrationV2Subagent["driver"];
  readonly providerName?: string | undefined;
  readonly completionLabel?: string;
  readonly resultSummary?: string;
  readonly startedAtMs: number | null;
  readonly updatedAtMs: number;
  /** The conversation it runs in, when it has one to open. */
  readonly target: { readonly environmentId: string; readonly threadId: string } | null;
}

export interface SubtaskGroups<Entry extends SubtaskEntry = SubtaskEntry> {
  readonly attention: readonly Entry[];
  readonly running: readonly Entry[];
  readonly done: readonly Entry[];
}

type TaskStatus = OrchestrationV2Subagent["status"];

export function phaseOfTaskStatus(status: TaskStatus): {
  readonly phase: SubtaskPhase;
  readonly tag: SubtaskTag | null;
} {
  switch (status) {
    case "failed":
      return { phase: "attention", tag: "failed" };
    case "interrupted":
      return { phase: "attention", tag: "interrupted" };
    case "waiting":
      return { phase: "attention", tag: "waiting" };
    case "pending":
    case "running":
      return { phase: "running", tag: null };
    default:
      return { phase: "done", tag: null };
  }
}

/** First non-empty line of a task's result, cut short, as the one-line reason. */
export function reasonLine(result: string | null | undefined, fallback: string): string {
  const line = result
    ?.split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean);
  if (!line) return fallback;
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

/** 13 分 42 秒 · 2 小时 5 分 · 45 秒, for a running task's age. */
export function elapsedZh(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return minutes > 0 ? (readCustomLocale() === "en" ? `${hours}h ${minutes}m` : `${hours} 小时 ${minutes} 分`) : (readCustomLocale() === "en" ? `${hours}h` : `${hours} 小时`);
  if (minutes > 0) return (readCustomLocale() === "en" ? `${minutes}m ${seconds}s` : `${minutes} 分 ${seconds} 秒`);
  return (readCustomLocale() === "en" ? `${seconds}s` : `${seconds} 秒`);
}

/** 刚刚 · 14 分钟 · 1 小时 · 3 天: how long ago, in the short form of a list's time column. */
export function shortAgoZh(atMs: number, nowMs: number): string {
  if (!Number.isFinite(atMs) || atMs <= 0) return "";
  const elapsed = Math.max(0, nowMs - atMs);
  if (elapsed < 60_000) return deskText("刚刚", "Just now");
  if (elapsed < 3_600_000) return (readCustomLocale() === "en" ? `${Math.floor(elapsed / 60_000)}m` : `${Math.floor(elapsed / 60_000)} 分钟`);
  if (elapsed < 86_400_000) return (readCustomLocale() === "en" ? `${Math.floor(elapsed / 3_600_000)}h` : `${Math.floor(elapsed / 3_600_000)} 小时`);
  return (readCustomLocale() === "en" ? `${Math.floor(elapsed / 86_400_000)}d` : `${Math.floor(elapsed / 86_400_000)} 天`);
}

/**
 * Newest first inside a group, so what just happened is on top: 要你判断 and 已完成 by their last
 * move, 在跑 by when it started. Ties break on the key so the order never flickers.
 */
export function groupSubtasks<Entry extends SubtaskEntry>(
  entries: readonly Entry[],
): SubtaskGroups<Entry> {
  const newest = (a: SubtaskEntry, b: SubtaskEntry) =>
    b.updatedAtMs - a.updatedAtMs || a.key.localeCompare(b.key);
  const bySpawn = (a: SubtaskEntry, b: SubtaskEntry) =>
    (b.startedAtMs ?? b.updatedAtMs) - (a.startedAtMs ?? a.updatedAtMs) ||
    a.key.localeCompare(b.key);
  const pick = (phase: SubtaskPhase) => entries.filter((entry) => entry.phase === phase);
  return {
    attention: pick("attention").toSorted(newest),
    running: pick("running").toSorted(bySpawn),
    done: pick("done").toSorted(newest),
  };
}

/** The label for a fold row; the caller leaves the row out when `hidden` is 0. */
export function foldRecent<T>(
  items: readonly T[],
  limit: number,
): { readonly shown: readonly T[]; readonly hidden: number } {
  const shown = items.slice(0, Math.max(0, limit));
  return { shown, hidden: items.length - shown.length };
}

/** How many of the newest artifacts the 产物 page shows before the rest fold into one line. */
export const ARTIFACTS_SHOWN = 4;
