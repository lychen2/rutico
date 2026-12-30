import { deskText } from "./deskText";
import { readCustomLocale } from "../../i18n/customLocale";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  backgroundWorkHoldsCompletion,
  isPullRequestWatchTask,
  monitorHoldsWakeCompletion,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  effectiveSnoozed,
  type ThreadSnoozeShell,
} from "@t3tools/client-runtime/state/thread-settled";
import type { OrgBot, OrgDecision, OrgSnapshot, OrgWorkItem } from "@t3tools/contracts";

import { botShortName, isActiveItem } from "../organization/orgLogic";
import { inboxHoldsBackgroundWork, inboxReason, NEW_RESULT_REASON } from "../../workbenchInbox";

/**
 * The workbench is organised around pieces of work (「事」), not Bots. A piece of work is a
 * top-level thread; threads an AI spawned for it (subagents, delegated tasks, items a Bot split
 * off) fold under it. Everything here is a pure derivation so the sidebar, the signal strip and
 * the header read the same record the same way.
 */

import { uiText } from "../../i18n";

export type WorkThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "projectId"
  | "title"
  | "archivedAt"
  | "deletedAt"
  | "settledOverride"
  | "settledAt"
  | "pinnedAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "hasActionableProposedPlan"
  | "pendingSubagentRequest"
  | "goal"
  | "latestRun"
  | "runtime"
  | "lineage"
  | "delegatedFrom"
  | "pendingBackgroundTasks"
  | "lastVisitedAt"
  | "createdAt"
  | "updatedAt"
  | "latestUserMessageAt"
> &
  ThreadSnoozeShell;

export type WorkBadge =
  | { readonly kind: "decide" }
  | { readonly kind: "act" }
  | { readonly kind: "failed" }
  | { readonly kind: "running"; readonly done: number | null; readonly total: number | null }
  | { readonly kind: "delivered" }
  | { readonly kind: "idle" };

export interface WorkRow<T extends WorkThread = WorkThread> {
  readonly key: string;
  readonly thread: T;
  readonly children: readonly T[];
  readonly unfinished: boolean;
  readonly unfinishedChildren: readonly T[];
  readonly badge: WorkBadge;
  /** The org work item recorded for this thread, when a Bot owns it. */
  readonly item: OrgWorkItem | null;
  readonly bot: OrgBot | null;
  readonly openDecisions: readonly OrgDecision[];
  readonly recencyMs: number;
}

const ACTIVE_RUNTIME = new Set(["preparing", "queued", "starting", "running", "waiting"]);

/** A run is open or background work holds the thread (same rule as the inbox). */
export function isWorking(thread: WorkThread): boolean {
  if (thread.deletedAt || thread.archivedAt) return false;
  return ACTIVE_RUNTIME.has(thread.runtime?.status ?? "") || inboxHoldsBackgroundWork(thread);
}

/**
 * Something is executing right now: an open run, or delegated / awaited work. Narrower than
 * `isWorking`, which also holds a thread for a monitor such as a pull request watch. The sidebar
 * only keeps moving for this.
 */
export function isBusy(thread: WorkThread): boolean {
  if (thread.deletedAt || thread.archivedAt) return false;
  if (ACTIVE_RUNTIME.has(thread.runtime?.status ?? "")) return true;
  return (
    backgroundWorkHoldsCompletion(
      thread.pendingBackgroundTasks.filter((task) => !isPullRequestWatchTask(task)),
    ) || monitorHoldsWakeCompletion(thread)
  );
}

/** When the thread last moved: its latest run, settle, or update. */
export function recencyMs(thread: WorkThread): number {
  return Math.max(
    0,
    ...[
      thread.latestRun?.completedAt,
      thread.latestRun?.startedAt,
      thread.latestUserMessageAt,
      thread.settledAt,
      thread.updatedAt,
      thread.createdAt,
    ].map((value) => (value ? Date.parse(value) || 0 : 0)),
  );
}

export const workThreadKey = (thread: Pick<WorkThread, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function isGone(thread: WorkThread): boolean {
  return Boolean(thread.deletedAt) || Boolean(thread.archivedAt);
}

/** True for threads an agent spawned (local subagents and tasks delegated from elsewhere). */
export function isSpawnedThread(thread: Pick<WorkThread, "lineage" | "delegatedFrom">): boolean {
  return thread.lineage.relationshipToParent === "subagent" || thread.delegatedFrom != null;
}

interface WorkIndex<T extends WorkThread> {
  readonly byId: ReadonlyMap<string, T>;
  readonly itemByThread: ReadonlyMap<string, OrgWorkItem>;
  readonly itemById: ReadonlyMap<string, OrgWorkItem>;
  readonly dutyThreadBot: ReadonlyMap<string, string>;
}

function indexWork<T extends WorkThread>(
  threads: readonly T[],
  snapshot: OrgSnapshot,
): WorkIndex<T> {
  const byId = new Map<string, T>();
  for (const thread of threads) if (!thread.deletedAt) byId.set(thread.id, thread);
  const itemByThread = new Map<string, OrgWorkItem>();
  const itemById = new Map<string, OrgWorkItem>();
  for (const item of snapshot.workItems) {
    itemById.set(item.id, item);
    if (item.threadId) itemByThread.set(item.threadId, item);
  }
  const dutyThreadBot = new Map<string, string>();
  for (const duty of snapshot.duties)
    if (duty.threadId) dutyThreadBot.set(duty.threadId, duty.botId);
  return { byId, itemByThread, itemById, dutyThreadBot };
}

/** The thread this one was spawned for, if it is a sub-task; `undefined` means "spawned, parent unknown". */
function parentThreadId<T extends WorkThread>(
  thread: T,
  index: WorkIndex<T>,
): string | null | undefined {
  if (thread.lineage.relationshipToParent === "subagent") {
    return thread.lineage.parentThreadId ?? undefined;
  }
  if (thread.delegatedFrom != null) {
    return thread.delegatedFrom.environmentId === thread.environmentId
      ? thread.delegatedFrom.threadId
      : undefined;
  }
  const item = index.itemByThread.get(thread.id);
  if (item?.parentItemId) {
    const parent = index.itemById.get(item.parentItemId);
    if (parent?.threadId && parent.threadId !== thread.id && index.byId.has(parent.threadId)) {
      return parent.threadId;
    }
  }
  return null;
}

/**
 * The top-level thread a thread belongs to: itself for a piece of work, its first visible
 * ancestor for a sub-task, or null when it was spawned for a parent that is gone.
 */
export function rootThreadIdOf<T extends WorkThread>(
  thread: T,
  index: WorkIndex<T>,
): string | null {
  let current: T = thread;
  for (let depth = 0; depth < 12; depth += 1) {
    const parentId = parentThreadId(current, index);
    if (parentId === null) return current.id;
    if (parentId === undefined) return null;
    const parent = index.byId.get(parentId);
    if (!parent) return null;
    current = parent;
  }
  return current.id;
}

function decisionThreadId(decision: OrgDecision, index: WorkIndex<WorkThread>): string | null {
  if (decision.workItemId) {
    const item = index.itemById.get(decision.workItemId);
    if (item?.threadId && index.byId.has(item.threadId)) return item.threadId;
  }
  return decision.threadId;
}

export function workdeskAttentionInput<T extends WorkThread>(
  threads: readonly T[],
  snapshot: OrgSnapshot,
  nowMs: number,
) {
  const now = new Date(nowMs).toISOString();
  const parked = new Set<string>(
    threads
      .filter((thread) => isGone(thread) || effectiveSnoozed(thread, { now }))
      .map((thread) => thread.id),
  );
  if (parked.size === 0) return { threads, snapshot };
  const index = indexWork(threads, snapshot);

  // A parked thread can still own an org decision. Eliminate it before buildSignals can
  // interpret the missing row as a decision raised outside any thread.
  for (const thread of index.byId.values()) {
    const rootId = rootThreadIdOf(thread, index);
    if (rootId !== null && parked.has(rootId)) parked.add(thread.id);
  }
  return {
    threads: threads.filter((thread) => !parked.has(thread.id)),
    snapshot: {
      ...snapshot,
      workItems: snapshot.workItems.filter(
        (item) => item.threadId === null || !parked.has(item.threadId),
      ),
      decisions: snapshot.decisions.filter((decision) => {
        const threadId = decisionThreadId(decision, index);
        return threadId === null || !parked.has(threadId);
      }),
    },
  };
}

function badgeFor(input: {
  readonly thread: WorkThread;
  readonly subtree: readonly WorkThread[];
  readonly children: readonly WorkThread[];
  readonly item: OrgWorkItem | null;
  readonly decisions: readonly OrgDecision[];
  readonly childItems: readonly OrgWorkItem[];
  readonly visited: string | undefined;
}): WorkBadge {
  const { thread, subtree, children, item, decisions, childItems } = input;
  if (
    decisions.some((decision) => decision.kind !== "help") ||
    subtree.some((candidate) => candidate.hasPendingApprovals || candidate.hasPendingUserInput)
  ) {
    return { kind: "decide" };
  }
  if (decisions.length > 0) return { kind: "act" };
  const reason = inboxReason(thread, input.visited);
  if (reason === "运行失败") return { kind: "failed" };
  const working =
    subtree.some((candidate) => isWorking(candidate)) ||
    (item !== null && isActiveItem(item)) ||
    childItems.some(isActiveItem);
  if (working) {
    if (item?.progress && item.progress.total > 0) {
      return { kind: "running", done: item.progress.done, total: item.progress.total };
    }
    const total = Math.max(children.length, childItems.length);
    if (total > 0) {
      const done =
        childItems.length >= children.length
          ? childItems.filter((child) => child.status === "done").length
          : children.filter((child) => !isWorking(child) && child.latestRun?.status === "completed")
              .length;
      return { kind: "running", done, total };
    }
    return { kind: "running", done: null, total: null };
  }
  if (
    reason === NEW_RESULT_REASON ||
    (item?.status === "done" && thread.settledOverride !== "settled")
  ) {
    return { kind: "delivered" };
  }
  return { kind: "idle" };
}

const RECENT_WINDOW_MS = 14 * 24 * 3_600_000;

export interface BuildWorkRowsInput<T extends WorkThread> {
  readonly threads: readonly T[];
  readonly snapshot: OrgSnapshot;
  readonly localVisits: Readonly<Record<string, string>>;
  readonly nowMs: number;
  readonly includeHistory?: boolean;
}

/** The inbox excludes old, quiet history even when the sidebar displays it. */
export function inWorkWindow(row: WorkRow, nowMs: number): boolean {
  return row.unfinished || row.badge.kind !== "idle" || Boolean(row.thread.pinnedAt) ||
    !Number.isFinite(nowMs) || !(nowMs - row.recencyMs > RECENT_WINDOW_MS);
}

/** Every top-level piece of work with its folded sub-tasks and status, newest first. */
export function buildWorkRows<T extends WorkThread>(input: BuildWorkRowsInput<T>): WorkRow<T>[] {
  const index = indexWork(input.threads, input.snapshot);
  const childrenByRoot = new Map<string, T[]>();
  const roots: T[] = [];
  for (const thread of index.byId.values()) {
    const rootId = rootThreadIdOf(thread, index);
    if (rootId === null) continue;
    if (rootId === thread.id) {
      roots.push(thread);
    } else if (!isGone(thread)) {
      const list = childrenByRoot.get(rootId) ?? [];
      list.push(thread);
      childrenByRoot.set(rootId, list);
    }
  }
  const decisionsByRoot = new Map<string, OrgDecision[]>();
  const decisionThreads = new Set<string>();
  for (const decision of input.snapshot.decisions) {
    if (decision.status !== "open") continue;
    const threadId = decisionThreadId(decision, index as WorkIndex<WorkThread>);
    const thread = threadId ? index.byId.get(threadId) : undefined;
    const rootId = thread ? rootThreadIdOf(thread, index) : null;
    if (!thread || !rootId) continue;
    decisionThreads.add(thread.id);
    const list = decisionsByRoot.get(rootId) ?? [];
    list.push(decision);
    decisionsByRoot.set(rootId, list);
  }
  const botsById = new Map(input.snapshot.bots.map((bot) => [bot.id, bot]));

  const rows: WorkRow<T>[] = [];
  for (const thread of roots) {
    if (isGone(thread)) continue;
    const key = workThreadKey(thread);
    const children = (childrenByRoot.get(thread.id) ?? []).toSorted(
      (a, b) => recencyMs(b) - recencyMs(a),
    );
    const item = index.itemByThread.get(thread.id) ?? null;
    const childItems = item
      ? input.snapshot.workItems.filter(
          (candidate) => candidate.parentItemId === item.id && candidate.status !== "cancelled",
        )
      : [];
    const decisions = decisionsByRoot.get(thread.id) ?? [];
    const unfinishedChildren = children.filter((child) => {
      const childItem = index.itemByThread.get(child.id);
      return isThreadUnfinished(child, childItem, decisionThreads.has(child.id));
    });
    const unfinished =
      !isClosedWorkItem(item) &&
      (isThreadUnfinished(thread, item, decisions.length > 0) || unfinishedChildren.length > 0);
    const badge = badgeFor({
      thread,
      subtree: [thread, ...children],
      children,
      item,
      decisions,
      childItems,
      visited: input.localVisits[key],
    });
    const rowRecency = Math.max(recencyMs(thread), ...children.map(recencyMs));
    const botId = item?.botId ?? index.dutyThreadBot.get(thread.id) ?? null;
    const row: WorkRow<T> = {
      key,
      thread,
      children,
      unfinished,
      unfinishedChildren,
      badge,
      item,
      bot: botId ? (botsById.get(botId) ?? null) : null,
      openDecisions: decisions,
      recencyMs: rowRecency,
    };
    if (input.includeHistory || inWorkWindow(row, input.nowMs)) rows.push(row);
  }
  rows.sort((a, b) => {
    const pin = Number(Boolean(b.thread.pinnedAt)) - Number(Boolean(a.thread.pinnedAt));
    return pin !== 0 ? pin : b.recencyMs - a.recencyMs;
  });
  return rows;
}

/** The root work row a thread belongs to, by key, for the header of a sub-task's thread. */
export function findRowForThread<T extends WorkThread>(
  rows: readonly WorkRow<T>[],
  threadKey: string | null,
): WorkRow<T> | null {
  if (!threadKey) return null;
  return (
    rows.find(
      (row) =>
        row.key === threadKey || row.children.some((child) => workThreadKey(child) === threadKey),
    ) ?? null
  );
}

export function groupRowsByProject<T extends WorkThread>(
  rows: readonly WorkRow<T>[],
  projectKeyOf: (thread: T) => string,
  projectKeys: readonly string[],
) {
  const byProject = new Map<string, WorkRow<T>[]>(projectKeys.map((key) => [key, []]));
  for (const row of rows) byProject.get(projectKeyOf(row.thread))?.push(row);
  return [...byProject]
    .map(([projectKey, projectRows]) => {
      const all = projectRows.sort((a, b) => b.recencyMs - a.recencyMs);
      return { projectKey, all, unfinished: all.filter(isUnfinished) };
    })
    .toSorted((a, b) => {
      const aRecent = (a.unfinished[0] ?? a.all[0])?.recencyMs ?? 0;
      const bRecent = (b.unfinished[0] ?? b.all[0])?.recencyMs ?? 0;
      return Number(b.unfinished.length > 0) - Number(a.unfinished.length > 0) || bRecent - aRecent;
    });
}

/** What the sidebar row's right end says instead of the date; null keeps the date. */
export type SidebarRowStatus = "running" | "needs-you" | "failed";

/**
 * 在跑 (small ring and grey text), 等你 or 失败 (amber tags); a finished row says nothing extra.
 * Waiting on the user outranks running, and a failed child outranks both: the row's badge already
 * folds its sub-tasks, so a parent that is idle but has a working child still reads 在跑.
 */
export function sidebarRowStatus(
  row: Pick<WorkRow<WorkThread>, "badge" | "thread">,
): SidebarRowStatus | null {
  switch (row.badge.kind) {
    case "decide":
    case "act":
      return "needs-you";
    case "failed":
      return "failed";
    case "running":
      return "running";
    default:
      return isWorking(row.thread) ? "running" : null;
  }
}

export function sidebarActivityTime(atMs: number, nowMs: number): string {
  const days = Math.floor((nowMs - atMs) / 86_400_000);
  if (!Number.isFinite(days) || atMs <= 0) return "";
  if (days <= 0) return uiText("Today");
  return days === 1 ? uiText("Yesterday") : uiText("{days} days", { days });
}

export function badgeLabel(badge: WorkBadge): string | null {
  switch (badge.kind) {
    case "decide":
      return deskText("拍板", "Decide");
    case "act":
      return deskText("动手", "Act");
    case "failed":
      return deskText("失败", "Failed");
    case "running":
      return badge.done !== null && badge.total !== null ? `${badge.done}/${badge.total}` : deskText("在跑", "Running");
    case "delivered":
      return deskText("已交", "Delivered");
    case "idle":
      return null;
  }
}

// ── Signals: what needs the user, across every project ─────────────────────────────────────

export type SignalKind = "decide" | "act" | "result";

export interface WorkSignal<T extends WorkThread = WorkThread> {
  readonly id: string;
  readonly kind: SignalKind;
  readonly title: string;
  /** The work this signal belongs to; opening it goes there. Null when a Bot raised it outside any thread. */
  readonly row: WorkRow<T> | null;
  /** The thread that raised it (a sub-task's thread when a child asked). */
  readonly threadId: string | null;
  readonly decision: OrgDecision | null;
  readonly atMs: number;
}

const SIGNAL_ORDER: Record<SignalKind, number> = { decide: 0, act: 1, result: 2 };

/**
 * The signal strip: one entry per open org decision (拍板 / 动手 by kind), per thread waiting on
 * an approval or an answer, per failed run (动手), and per result the user has not opened (成果).
 */
export function buildSignals<T extends WorkThread>(
  rows: readonly WorkRow<T>[],
  snapshot: OrgSnapshot,
  activeThreadKey: string | null,
): WorkSignal<T>[] {
  const signals: WorkSignal<T>[] = [];
  const placed = new Set(rows.flatMap((row) => row.openDecisions.map((decision) => decision.id)));
  for (const decision of snapshot.decisions) {
    if (decision.status !== "open" || placed.has(decision.id)) continue;
    signals.push({
      id: `decision:${decision.id}`,
      kind: decision.kind === "help" ? "act" : "decide",
      title: decision.question,
      row: null,
      threadId: decision.threadId,
      decision,
      atMs: Date.parse(decision.createdAt) || 0,
    });
  }
  for (const row of rows) {
    for (const decision of row.openDecisions) {
      signals.push({
        id: `decision:${decision.id}`,
        kind: decision.kind === "help" ? "act" : "decide",
        title: decision.question,
        row,
        threadId: decision.threadId ?? row.thread.id,
        decision,
        atMs: Date.parse(decision.createdAt) || row.recencyMs,
      });
    }
    // Prefer the actual request over its ancestor badge. Retain a fallback for unloaded children.
    const members = [row.thread, ...row.children];
    const requests = members.filter(
      (thread) =>
        thread.hasPendingApprovals ||
        ((thread.hasPendingUserInput || thread.hasActionableProposedPlan) &&
          !row.openDecisions.some(
            (d) =>
              d.threadId === thread.id ||
              (d.workItemId &&
                snapshot.workItems.some((w) => w.id === d.workItemId && w.threadId === thread.id)),
          )),
    );
    for (const kind of ["approval", "user_input"] as const) {
      if (
        requests.some((member) =>
          kind === "approval" ? member.hasPendingApprovals : member.hasPendingUserInput,
        )
      )
        continue;
      const fallback = members.find((member) => member.pendingSubagentRequest === kind);
      if (fallback && !requests.includes(fallback)) requests.push(fallback);
    }
    for (const asking of requests) {
      signals.push({
        id: `thread:${workThreadKey(asking)}`,
        kind: "decide",
        title: `${asking.title || row.thread.title || uiText("Untitled")} · ${asking.hasPendingApprovals ? uiText("Waiting for your approval") : uiText("Waiting for your reply here")}`,
        row,
        threadId: asking.id,
        decision: null,
        atMs: row.recencyMs,
      });
    }
    if (requests.length || row.key === activeThreadKey) continue;
    if (row.badge.kind === "failed") {
      signals.push({
        id: `failed:${row.key}`,
        kind: "act",
        title: (readCustomLocale() === "en" ? `${row.thread.title || "Untitled"} · Run failed` : `${row.thread.title || "未命名"} · 运行失败`),
        row,
        threadId: row.thread.id,
        decision: null,
        atMs: row.recencyMs,
      });
    } else if (
      row.badge.kind === "delivered" &&
      !row.item?.reviewerBotId &&
      !row.item?.reviewForRunId
    ) {
      // Managed deliveries already have an explicit decision. A completed review is not another approval.
      signals.push({
        id: `result:${row.key}`,
        kind: "result",
        title: row.item?.resultSummary || row.thread.title || deskText("未命名", "Untitled"),
        row,
        threadId: row.thread.id,
        decision: null,
        atMs: row.recencyMs,
      });
    }
  }
  return signals.toSorted((a, b) => SIGNAL_ORDER[a.kind] - SIGNAL_ORDER[b.kind] || b.atMs - a.atMs);
}

export const SIGNAL_LABEL: Record<SignalKind, string> = {
  get decide() { return deskText("拍板", "Decide"); },
  get act() { return deskText("动手", "Act"); },
  get result() { return deskText("成果", "Result"); },
};

// ── The header's one-line state ─────────────────────────────────────────────────────────────

/** 「刚刚」「2 分钟前」「3 小时前」「昨天」「12/02」. */
export function relativeTimeZh(atMs: number, nowMs: number): string {
  if (!Number.isFinite(atMs) || atMs <= 0) return "";
  const elapsed = Math.max(0, nowMs - atMs);
  if (elapsed < 60_000) return deskText("刚刚", "Just now");
  if (elapsed < 3_600_000) return (readCustomLocale() === "en" ? `${Math.floor(elapsed / 60_000)} min ago` : `${Math.floor(elapsed / 60_000)} 分钟前`);
  const date = new Date(atMs);
  const now = new Date(nowMs);
  if (date.toDateString() === now.toDateString())
    return (readCustomLocale() === "en" ? `${Math.floor(elapsed / 3_600_000)} hr ago` : `${Math.floor(elapsed / 3_600_000)} 小时前`);
  const yesterday = new Date(nowMs);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return deskText("昨天", "Yesterday");
  return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
}

export interface WorkStateLine {
  readonly tone: "warn" | "info" | "success" | "danger" | "muted";
  /** The one word the title bar shows: 在做, 等你, 失败, 已交 or 空闲. */
  readonly short: string;
  readonly text: string;
  readonly time: string;
}

/**
 * 「总管家在做 · 等你拍板：要不要并入 · 2 分钟前」: who holds the work, what it waits on, and when
 * it last moved, so coming back needs no scrolling.
 */
export function workStateLine(row: WorkRow, nowMs: number): WorkStateLine {
  const who = row.bot ? botShortName(row.bot) : (row.thread.runtime?.providerName ?? null);
  const time = relativeTimeZh(row.recencyMs, nowMs);
  const decision = row.openDecisions[0] ?? null;
  switch (row.badge.kind) {
    case "decide":
      return {
        tone: "warn",
        short: deskText("等你", "Waiting"),
        text: decision ? (readCustomLocale() === "en" ? `Decision needed: ${decision.question}` : `等你拍板：${decision.question}`) : deskText("等你拍板", "Decision needed"),
        time,
      };
    case "act":
      return {
        tone: "warn",
        short: deskText("等你", "Waiting"),
        text: decision ? (readCustomLocale() === "en" ? `Action needed: ${decision.question}` : `等你动手：${decision.question}`) : deskText("等你动手", "Action needed"),
        time,
      };
    case "failed":
      return { tone: "danger", short: deskText("失败", "Failed"), text: deskText("上次运行失败，等你看一眼", "The last run failed. Please review it."), time };
    case "running": {
      const runningChildren = row.children.filter((child) => isWorking(child)).length;
      const lead = who ? (readCustomLocale() === "en" ? `${who} is working` : `${who}在做`) : deskText("在做", "Working");
      const detail =
        runningChildren > 0
          ? (readCustomLocale() === "en" ? `Active subtasks: ${runningChildren}` : `${runningChildren} 个子任务在跑`)
          : row.item?.workerLabel
            ? row.item.workerLabel
            : null;
      return { tone: "info", short: deskText("在做", "Working"), text: detail ? `${lead} · ${detail}` : lead, time };
    }
    case "delivered":
      return {
        tone: "success",
        short: deskText("已交", "Delivered"),
        text: row.item?.resultSummary ? (readCustomLocale() === "en" ? `Delivered: ${row.item.resultSummary}` : `已交：${row.item.resultSummary}`) : deskText("已交，等你看", "Ready for review"),
        time,
      };
    case "idle":
      return { tone: "muted", short: deskText("空闲", "Idle"), text: who ? (readCustomLocale() === "en" ? `${who} · Idle` : `${who} · 空闲`) : deskText("空闲", "Idle"), time };
  }
}

// ── 需要你: the top of the 工作 panel ─────────────────────────────────────────────────────────

/**
 * What needs a decision or the user's hands, one entry per piece of work (its first signal) plus
 * decisions raised outside any work. Results are left to their rows' 已交 badge.
 */
export function attentionEntries<T extends WorkThread>(
  signals: readonly WorkSignal<T>[],
): WorkSignal<T>[] {
  const seen = new Set<string>();
  const entries: WorkSignal<T>[] = [];
  for (const signal of signals) {
    if (signal.kind === "result") continue;
    const key = signal.row ? `row:${signal.row.key}` : signal.id;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(signal);
  }
  return entries;
}

// ── Judgment queue and unfinished sessions ──────────────────────────────────────

/** A session untouched this long and not finished gets the amber dot. */
export const STALE_AFTER_MS = 3 * 24 * 3_600_000;
/** Older than this, a session is history rather than stalled work. */
const STALE_WINDOW_MS = 14 * 24 * 3_600_000;
/** 「继续？」 entries the queue shows at most, newest first. */
const STALE_QUEUE_LIMIT = 3;

function isClosedWorkItem(item: Pick<OrgWorkItem, "status"> | null | undefined): boolean {
  return item?.status === "done" || item?.status === "cancelled";
}

/**
 * Server work marked done or cancelled takes precedence over old run and child state.
 * Otherwise a session is unfinished while it runs, waits for the user, has unfinished work,
 * or its latest run failed or was interrupted and has not been settled. A successful ordinary
 * conversation with no outstanding work (including an unread result) is complete.
 */
function isThreadUnfinished(
  thread: WorkThread,
  item: Pick<OrgWorkItem, "status"> | null | undefined,
  hasDecision: boolean,
): boolean {
  if (isGone(thread)) return false;
  if (item) return !isClosedWorkItem(item);
  if (thread.goal?.status === "complete" || thread.goal?.status === "paused") return false;
  if (thread.settledOverride === "settled") return false;
  const status = thread.latestRun?.status;
  return (
    isWorking(thread) ||
    ACTIVE_RUNTIME.has(status ?? "") ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null ||
    thread.hasActionableProposedPlan ||
    hasDecision ||
    thread.goal != null ||
    status === "failed" ||
    status === "interrupted"
  );
}

export function isUnfinished(row: WorkRow): boolean {
  return row.unfinished;
}

export function isStale(row: WorkRow, nowMs: number): boolean {
  return isUnfinished(row) && nowMs - row.recencyMs >= STALE_AFTER_MS;
}

export const REVIEW_TAG = "验收" as const;
export const BLOCKED_TAG = "卡住" as const;
const DECISION_TAG = "拍板" as const;
export type JudgmentTag = typeof DECISION_TAG | typeof BLOCKED_TAG | typeof REVIEW_TAG | "继续？";
export function judgmentLabel(tag: JudgmentTag) {
  if (tag === REVIEW_TAG) return uiText("Acceptance");
  if (tag === BLOCKED_TAG) return uiText("Blocked item");
  if (tag === DECISION_TAG) return uiText("Decision needed");
  return deskText(tag, "Continue?");
}

export interface JudgmentEntry<T extends WorkThread = WorkThread> {
  readonly id: string;
  readonly tag: JudgmentTag;
  readonly itemId?: string;
  readonly boardFolder?: string;
  readonly automationId?: string;
  readonly title: string;
  /** The signal behind it (decisions, questions, failures, results); null for 「继续？」. */
  readonly signal: WorkSignal<T> | null;
  readonly row: WorkRow<T> | null;
}

const TAG_ORDER: Record<JudgmentTag, number> = { 拍板: 0, 卡住: 1, 验收: 2, "继续？": 3 };

/**
 * 等你判断: one line per thing only the user can settle, from the org's decisions and the
 * threads' own state. 拍板 is a decision or a question waiting on an answer; 卡住 is a call for
 * the user's hands, a blocked item or a failed run; 验收 requires an explicit wait; 继续？ is a
 * session that stalled (see isStale), at most three.
 */
export function buildJudgmentQueue<T extends WorkThread>(
  rows: readonly WorkRow<T>[],
  snapshot: OrgSnapshot,
  nowMs: number,
): JudgmentEntry<T>[] {
  const signals = buildSignals(rows, snapshot, null);
  const entries: JudgmentEntry<T>[] = [];
  const taken = new Set<string>();
  for (const signal of signals) {
    if (
      signal.kind === "result" ||
      (signal.kind === "act" && !signal.decision && signal.row && taken.has(signal.row.key))
    )
      continue;
    entries.push({
      id: signal.id,
      ...(signal.decision?.workItemId ? { itemId: signal.decision.workItemId } : {}),
      tag: signal.decision?.id.startsWith("org-accept:")
        ? REVIEW_TAG
        : signal.kind === "decide"
          ? DECISION_TAG
          : BLOCKED_TAG,
      title:
        signal.decision?.question ??
        (signal.threadId !== signal.row?.thread.id
          ? signal.title
          : signal.row?.thread.title?.trim() || signal.title),
      signal,
      row: signal.row,
    });
    if (signal.row) taken.add(signal.row.key);
  }
  // A held job can have no thread yet (for example, a launch error). Do not
  // count its fallback state again when the service already supplied a choice.
  const represented = new Set(
    entries.map((e) => e.signal?.decision?.workItemId ?? e.row?.item?.id),
  );
  const byItem = new Map(rows.map((r) => [r.item?.id, r]));
  for (const job of snapshot.workItems) {
    if (
      job.reviewForRunId ||
      represented.has(job.id) ||
      (job.status !== "blocked" && job.status !== "waiting_user")
    )
      continue;
    const row = byItem.get(job.id) ?? null;
    entries.push({
      id: `held:${job.id}`,
      itemId: job.id,
      tag: job.status === "blocked" ? BLOCKED_TAG : REVIEW_TAG,
      title: job.title,
      signal: null,
      row,
    });
    if (row) taken.add(row.key);
  }
  rows
    .filter(
      (row) =>
        !taken.has(row.key) &&
        isStale(row, nowMs) &&
        row.badge.kind !== "running" &&
        nowMs - row.recencyMs <= STALE_WINDOW_MS,
    )
    .toSorted((a, b) => b.recencyMs - a.recencyMs)
    .slice(0, STALE_QUEUE_LIMIT)
    .forEach((row) => {
      entries.push({
        id: `stale:${row.key}`,
        tag: "继续？",
        title: (readCustomLocale() === "en" ? `“${row.thread.title?.trim() || "Untitled"}” · Days inactive: ${Math.round((nowMs - row.recencyMs) / 86_400_000)}` : `「${row.thread.title?.trim() || "未命名"}」${Math.round((nowMs - row.recencyMs) / 86_400_000)} 天没动`),
        signal: null,
        row,
      });
    });
  return entries.toSorted((a, b) => TAG_ORDER[a.tag] - TAG_ORDER[b.tag]);
}

export type Urgency = "急" | "中" | "缓";

export interface BackgroundEntry<T extends WorkThread = WorkThread> {
  readonly row: WorkRow<T>;
  readonly urgency: Urgency;
  /** 0–1 when the steps are known. */
  readonly progress: number | null;
  readonly label: string;
}

/**
 * 后台在跑: the work running without the user. Urgency comes from where the work came from: what
 * the user asked for is 急, what a Bot split off is 中, a duty's nightly round is 缓.
 */
export function buildBackground<T extends WorkThread>(
  rows: readonly WorkRow<T>[],
): BackgroundEntry<T>[] {
  const urgencyOf = (row: WorkRow<T>): Urgency =>
    row.item?.dutyId ? "缓" : row.item?.source === "user" || !row.item ? "急" : "中";
  const order: Record<Urgency, number> = { 急: 0, 中: 1, 缓: 2 };
  return rows
    .filter((row) => row.badge.kind === "running")
    .map((row) => {
      const badge = row.badge as Extract<WorkBadge, { kind: "running" }>;
      return {
        row,
        urgency: urgencyOf(row),
        progress:
          badge.done !== null && badge.total !== null && badge.total > 0
            ? badge.done / badge.total
            : null,
        label: badgeLabel(badge) ?? deskText("在跑", "Running"),
      };
    })
    .toSorted((a, b) => order[a.urgency] - order[b.urgency] || b.row.recencyMs - a.row.recencyMs);
}
