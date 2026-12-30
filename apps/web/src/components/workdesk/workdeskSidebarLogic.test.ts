import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProviderDriverKind,
  ScheduledTaskId,
  ThreadId,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { QuotaAccount } from "../usage/quotaTopbarModel";
import { workThreadKey, type WorkRow } from "./workdeskLogic";
import {
  rowStatusView,
  attentionStatus,
  automationRailBadge,
  projectSidebarRows,
  sidebarQuotaPercentages,
  splitSidebarRows,
  unseenAutomationResults,
} from "./workdeskSidebarLogic";

function row(
  id: string,
  recencyMs: number,
  options: {
    readonly badge?: WorkRow["badge"];
    readonly scheduled?: boolean;
    readonly plan?: boolean;
    readonly creator?: "user" | "agent";
    readonly environment?: string;
  } = {},
): WorkRow<EnvironmentThreadShell> {
  const thread = {
    environmentId: EnvironmentId.make(options.environment ?? "local"),
    id: ThreadId.make(id),
    workflowRun: null,
    runtime: null,
    pendingBackgroundTasks: [],
    hasActionableProposedPlan: options.plan ?? false,
    source: {
      createdBy: options.creator ?? "user",
      scheduledTaskId: options.scheduled ? ScheduledTaskId.make("schedule") : undefined,
    },
  } as unknown as EnvironmentThreadShell;
  return {
    thread,
    key: workThreadKey(thread),
    children: [],
    unfinishedChildren: [],
    unfinished: false,
    badge: options.badge ?? { kind: "idle" },
    item: null,
    bot: null,
    openDecisions: [],
    recencyMs,
  };
}

describe("attention-first sidebar", () => {
  it("promotes requests, plans and failures above running, then leaves the remaining human rows in projects", () => {
    const running = { kind: "running", done: null, total: null } as const;
    const manual = row("manual", 20);
    const active = row("active", 60, { badge: running });
    const approval = row("approve", 70, { badge: { kind: "decide" } });
    const scheduledApproval = row("scheduled-approve", 75, {
      badge: { kind: "act" },
      scheduled: true,
    });
    const plan = row("plan", 80, { badge: running, plan: true });
    const failed = row("failed", 90, { badge: { kind: "failed" }, scheduled: true });
    const buckets = splitSidebarRows([
      manual,
      active,
      approval,
      scheduledApproval,
      plan,
      failed,
      row("scheduled", 100, { scheduled: true }),
      row("scheduled-active", 101, { badge: running, scheduled: true }),
      row("agent-idle", 102, { creator: "agent" }),
    ]);
    expect(buckets.waiting).toEqual([failed, plan, scheduledApproval, approval]);
    expect(attentionStatus(plan)).toBe("needs-you");
    expect(buckets.running).toEqual([active]);
    expect(buckets.project).toEqual([manual]);
  });

  it("dedupes by environment and thread, caps project rows at six, expands and collapses", () => {
    const recent = row("same", 30);
    const remote = row("same", 25, { environment: "remote" });
    const rows = Array.from({ length: 7 }, (_, index) => row(`row-${index}`, index));
    const { project } = splitSidebarRows([row("same", 0), ...rows, recent, remote]);
    expect(project).toEqual([recent, remote, ...rows.toReversed()]);
    expect(projectSidebarRows(project, false)).toEqual(project.slice(0, 6));
    expect(projectSidebarRows(project, true)).toEqual(project);
    expect(projectSidebarRows(project, false)).toHaveLength(6);
  });

  it("counts multiple unseen completions and clears them with the visit watermark", () => {
    const base = row("scheduled", 10, { scheduled: true }).thread;
    const latestCompletedAt = "2026-12-09T06:00:00.000Z";
    const source = { ...base.source, unseenScheduledResults: { count: 3, latestCompletedAt } };
    expect(unseenAutomationResults({ ...base, source, lastVisitedAt: null })).toBe(3);
    expect(unseenAutomationResults({ ...base, source, lastVisitedAt: latestCompletedAt })).toBe(0);
    expect(unseenAutomationResults({ ...base, source }, latestCompletedAt)).toBe(0);
    expect(unseenAutomationResults(base)).toBe(0);
    expect(
      automationRailBadge(unseenAutomationResults({ ...base, source, lastVisitedAt: null })),
    ).toBe(3);
    expect(
      automationRailBadge(
        unseenAutomationResults({ ...base, source, lastVisitedAt: latestCompletedAt }),
      ),
    ).toBeUndefined();
  });

  it("shows quota only when a current reading is strictly over 80 percent", () => {
    const now = Date.parse("2026-12-09T06:00:00.000Z");
    const window = (usedPercent: number, resetsAt?: string): ServerProviderUsageWindow => ({
      id: String(usedPercent),
      label: "Weekly",
      kind: "weekly",
      usedPercent,
      ...(resetsAt ? { resetsAt } : {}),
    });
    const account = (
      windows: readonly ServerProviderUsageWindow[],
      checkedAt = new Date(now).toISOString(),
    ): QuotaAccount => ({
      id: "account",
      driver: ProviderDriverKind.make("codex"),
      label: "Codex",
      alias: "",
      title: "Codex",
      name: "",
      connected: true,
      failed: false,
      instances: [],
      limits: { checkedAt, windows },
    });
    expect(sidebarQuotaPercentages([], now)).toEqual([]);
    expect(sidebarQuotaPercentages([account([window(80), window(1)])], now)).toEqual([]);
    expect(sidebarQuotaPercentages([account([window(80.01), window(1)])], now)).toEqual([80.01, 1]);
    expect(
      sidebarQuotaPercentages([account([window(91, new Date(now).toISOString())])], now),
    ).toEqual([]);
    expect(
      sidebarQuotaPercentages(
        [account([window(95)], new Date(now - 3_600_000).toISOString())],
        now,
      ),
    ).toEqual([]);
  });
});

it("maps judgments and task states to the same row indicators", () => {
  for (const tag of ["验收", "拍板", "继续？"] as const)
    expect(rowStatusView("needs-you", tag)?.kind).toBe("confirm");
  expect(rowStatusView("needs-you", "卡住")).toEqual(rowStatusView("blocked"));
  expect(rowStatusView("reviewing")?.kind).toBe("review");
  expect(rowStatusView("failed")?.kind).toBe("failed");
  expect(rowStatusView("running")?.kind).toBe("running");
  expect(rowStatusView(null)).toBeNull();
});
