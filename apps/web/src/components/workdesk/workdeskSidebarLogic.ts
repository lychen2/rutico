import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { uiText } from "../../i18n";

import { quotaState, type QuotaAccount } from "../usage/quotaTopbarModel";
import { BLOCKED_TAG, type JudgmentTag, sidebarRowStatus, type WorkRow } from "./workdeskLogic";

export function rowStatusView(
  status: ReturnType<typeof attentionStatus> | "reviewing" | "blocked" | "waiting_user" | null,
  tag?: JudgmentTag,
) {
  if (status === "failed") return { kind: "failed", label: uiText("Failed") } as const;
  if (tag === BLOCKED_TAG || status === "blocked")
    return { kind: "blocked", label: uiText("Task blocked") } as const;
  if (tag || status === "needs-you" || status === "waiting_user")
    return { kind: "confirm", label: uiText("To confirm") } as const;
  if (status === "reviewing") return { kind: "review", label: uiText("In review") } as const;
  if (status === "running") return { kind: "running", label: uiText("In progress") } as const;
  return null;
}
export const PROJECT_THREAD_LIMIT = 6;

export function isAutomationThread(thread: EnvironmentThreadShell): boolean {
  return (
    (thread.source as { readonly scheduledTaskId?: string }).scheduledTaskId !== undefined ||
    thread.workflowRun !== null
  );
}

export function unseenAutomationResults(
  thread: EnvironmentThreadShell,
  localVisit?: string,
): number {
  const results = (
    thread.source as {
      readonly unseenScheduledResults?: {
        readonly latestCompletedAt: string;
        readonly count: number;
      };
    }
  ).unseenScheduledResults;
  if (!results) return 0;
  const visit = thread.lastVisitedAt === undefined ? localVisit : thread.lastVisitedAt;
  return visit && Date.parse(visit) >= Date.parse(results.latestCompletedAt) ? 0 : results.count;
}

export function attentionStatus(row: WorkRow<EnvironmentThreadShell>) {
  const status = sidebarRowStatus(row);
  if (
    row.thread.hasActionableProposedPlan ||
    row.thread.pendingSubagentRequest != null ||
    row.children.some(
      (child) => child.hasActionableProposedPlan || child.pendingSubagentRequest != null,
    )
  ) {
    return "needs-you" as const;
  }
  return status;
}

export function splitSidebarRows(rows: readonly WorkRow<EnvironmentThreadShell>[]) {
  const waiting: WorkRow<EnvironmentThreadShell>[] = [];
  const running: WorkRow<EnvironmentThreadShell>[] = [];
  const project: WorkRow<EnvironmentThreadShell>[] = [];
  const seen = new Set<string>();
  for (const row of rows.toSorted((left, right) => right.recencyMs - left.recencyMs)) {
    if (seen.has(row.key)) continue;
    seen.add(row.key);
    const status = attentionStatus(row);
    if (status === "needs-you" || status === "failed") waiting.push(row);
    else if (!isAutomationThread(row.thread)) {
      if (status === "running") running.push(row);
      else if (row.thread.source.createdBy === "user") project.push(row);
    }
  }
  return { waiting, running, project };
}

export function projectSidebarRows<T>(rows: readonly T[], showAll: boolean): readonly T[] {
  return showAll ? rows : rows.slice(0, PROJECT_THREAD_LIMIT);
}

export function automationRailBadge(unseen: number): number | undefined {
  return unseen > 0 ? unseen : undefined;
}

export function sidebarQuotaPercentages(
  accounts: readonly QuotaAccount[],
  nowMs: number,
): number[] {
  const percentages = accounts.flatMap((account) =>
    account.limits?.unavailable?.reason === "unsupported"
      ? []
      : (account.limits?.windows ?? []).flatMap((window) =>
          quotaState(account, window, nowMs).state === "current" ? [window.usedPercent] : [],
        ),
  );
  if (!percentages.some((used) => used > 80)) return [];
  return percentages.toSorted((left, right) => right - left).slice(0, 2);
}
