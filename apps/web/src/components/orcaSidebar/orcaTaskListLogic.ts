import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { threadRecencyMs } from "./orcaBotLogic";

export type RecentDayBucket = "today" | "yesterday" | "earlier";

export const RECENT_DAY_LABEL: Record<RecentDayBucket, string> = {
  today: "今天",
  yesterday: "昨天",
  earlier: "更早",
};

const DAY_MS = 24 * 60 * 60 * 1000;

function localDayStart(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Calendar-day bucket in the viewer's local time zone. */
export function recentDayBucket(recencyMs: number, nowMs: number): RecentDayBucket {
  const today = localDayStart(nowMs);
  if (recencyMs >= today) return "today";
  if (recencyMs >= today - DAY_MS) return "yesterday";
  return "earlier";
}

export interface RecentDayGroup {
  readonly bucket: RecentDayBucket;
  readonly threads: readonly EnvironmentThreadShell[];
}

export interface RecentDisplay {
  /** Pinned threads lead the section, without a day divider. */
  readonly pinned: readonly EnvironmentThreadShell[];
  readonly days: readonly RecentDayGroup[];
}

/**
 * Splits the already-sorted "recent" list into pinned threads followed by
 * today / yesterday / earlier groups. Empty groups are dropped so the list
 * never shows a divider with nothing under it.
 */
export function splitRecentForDisplay(
  recent: readonly EnvironmentThreadShell[],
  nowMs: number,
): RecentDisplay {
  const pinned: EnvironmentThreadShell[] = [];
  const byBucket: Record<RecentDayBucket, EnvironmentThreadShell[]> = {
    today: [],
    yesterday: [],
    earlier: [],
  };
  for (const thread of recent) {
    if (thread.pinnedAt) {
      pinned.push(thread);
      continue;
    }
    byBucket[recentDayBucket(threadRecencyMs(thread), nowMs)].push(thread);
  }
  const days = (["today", "yesterday", "earlier"] as const)
    .filter((bucket) => byBucket[bucket].length > 0)
    .map((bucket) => ({ bucket, threads: byBucket[bucket] }));
  return { pinned, days };
}

export function threadProjectKey(thread: EnvironmentThreadShell): string {
  return scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId));
}

/** `null` means "all projects". */
export function threadMatchesProject(
  thread: EnvironmentThreadShell,
  projectKey: string | null,
): boolean {
  return projectKey === null || threadProjectKey(thread) === projectKey;
}
