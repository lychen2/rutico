import type { OrgBot, OrgSnapshot } from "@t3tools/contracts";

import { isBusy, workThreadKey, type WorkThread } from "./workdeskLogic";

type MascotId =
  | "xingbao"
  | "fabanguan"
  | "zhubian"
  | "xunjian"
  | "zhixing"
  | "jisuan"
  | "sheji"
  | "default";

const mascotByBotId = new Map<string, MascotId>([
  ["bot-chief", "xingbao"],
  ["bot-release", "fabanguan"],
  ["bot-media", "zhubian"],
  ["bot-radar", "xunjian"],
  ["bot-exec", "zhixing"],
  ["bot-compute", "jisuan"],
  ["bot-design", "sheji"],
  ["xingbao", "xingbao"],
  ["fabanguan", "fabanguan"],
  ["zhubian", "zhubian"],
  ["xunjian", "xunjian"],
  ["zhixing", "zhixing"],
  ["jisuan", "jisuan"],
  ["sheji", "sheji"],
]);

export function mascotId(bot: Pick<OrgBot, "id" | "isChief">) {
  return bot.isChief ? "xingbao" : (mascotByBotId.get(bot.id) ?? "default");
}

export const mascotStates = ["idle", "done", "working", "waiting"] as const;
export type MascotState = (typeof mascotStates)[number];

export function threadNeedsUser(
  thread: Pick<
    WorkThread,
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "hasActionableProposedPlan"
    | "pendingSubagentRequest"
  >,
): boolean {
  return Boolean(
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.hasActionableProposedPlan ||
    thread.pendingSubagentRequest,
  );
}

const DONE_WINDOW = 10 * 60_000;

export function recentlyDone(date: string | null | undefined, now: number): boolean {
  const completed = date ? Date.parse(date) : NaN;
  return completed < now + 60_000 && completed > now - DONE_WINDOW;
}

/** The threads that handed this one its work, however far up the chain. */
function dispatchersOf(
  thread: WorkThread,
  byKey: ReadonlyMap<string, WorkThread>,
  items: Pick<OrgSnapshot, "workItems">["workItems"],
) {
  const found: { key: string; threadId: string | null; botId: string | null; spawned: boolean }[] =
    [];
  const seen = new Set([workThreadKey(thread)]);
  const queue = [{ environmentId: thread.environmentId, threadId: thread.id, spawned: true }];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { environmentId, threadId } = next;
    const current = byKey.get(workThreadKey({ environmentId, id: threadId }));
    const push = (parentId: string, spawned: boolean) => {
      const key = workThreadKey({ environmentId, id: parentId as WorkThread["id"] });
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ key, threadId: parentId, botId: null, spawned });
      queue.push({ environmentId, threadId: parentId as WorkThread["id"], spawned });
    };
    if (current?.lineage?.relationshipToParent === "subagent") {
      if (current.lineage.parentThreadId) push(current.lineage.parentThreadId, next.spawned);
    } else if (current?.delegatedFrom?.environmentId === environmentId) {
      push(current.delegatedFrom.threadId, next.spawned);
    }
    const item = items.find((candidate) => candidate.threadId === threadId);
    if (!item) continue;
    const parent = items.find((candidate) => candidate.id === item.parentItemId);
    const origin = item.originThreadId ?? parent?.originThreadId;
    if (origin) push(origin, false);
    // A reviewer is started by the system for whoever ordered the work, not by the worker.
    if (parent && !item.reviewForRunId) {
      found.push({ key: "", threadId: null, botId: parent.botId, spawned: false });
      if (parent.threadId) push(parent.threadId, false);
    }
  }
  return found;
}

function assignedThreads(snapshot: Pick<OrgSnapshot, "workItems" | "duties">) {
  const threadOwners = new Map<string, string>();
  for (const duty of snapshot.duties) {
    if (duty.threadId) threadOwners.set(duty.threadId, duty.botId);
  }
  for (const item of snapshot.workItems) {
    if (item.threadId) threadOwners.set(item.threadId, item.botId);
  }
  return threadOwners;
}

/** Something runs on this thread and it is not waiting for the user. */
const atWork = (thread: WorkThread) => !threadNeedsUser(thread) && isBusy(thread);

/**
 * Whom the running work among `keys` belongs to: those threads, every conversation that handed
 * them the work however far up, and the assistants of all of these. The one rule for what the
 * sidebar shows as working and what moves when a step lands.
 */
export function behindWork(
  snapshot: Pick<OrgSnapshot, "workItems" | "duties">,
  threads: readonly WorkThread[],
  owners: ReadonlyMap<string, string>,
  keys: Iterable<string>,
): { readonly threads: ReadonlySet<string>; readonly bots: ReadonlySet<string> } {
  const working = new Set<string>();
  const bots = new Set<string>();
  const threadOwners = assignedThreads(snapshot);
  const byKey = new Map(threads.map((thread) => [workThreadKey(thread), thread]));
  const ownerOf = (key: string, threadId: string | null) =>
    byKey.get(key)?.lineage?.assignedBotId ??
    owners.get(key) ??
    (threadId ? threadOwners.get(threadId) : undefined);
  for (const key of keys) {
    const thread = byKey.get(key);
    if (!thread || !atWork(thread)) continue;
    working.add(key);
    const owner = ownerOf(key, thread.id);
    if (owner) bots.add(owner);
    for (const dispatcher of dispatchersOf(thread, byKey, snapshot.workItems)) {
      if (dispatcher.threadId) working.add(dispatcher.key);
      const boss = dispatcher.botId ?? ownerOf(dispatcher.key, dispatcher.threadId);
      if (boss) bots.add(boss);
    }
  }
  return { threads: working, bots };
}

export function assistantMascotStates(
  snapshot: Pick<OrgSnapshot, "workItems" | "duties" | "decisions">,
  threads: readonly WorkThread[],
  owners: ReadonlyMap<string, string>,
  now: number,
): ReadonlyMap<string, MascotState> {
  const states = new Map<string, MascotState>();
  const threadOwners = assignedThreads(snapshot);
  const set = (id: string, state: MascotState) => {
    if (mascotStates.indexOf(state) > mascotStates.indexOf(states.get(id) ?? "idle")) {
      states.set(id, state);
    }
  };
  for (const item of snapshot.workItems) {
    if (item.status === "waiting_user") set(item.botId, "waiting");
    if (item.status === "done" && recentlyDone(item.updatedAt, now)) set(item.botId, "done");
  }
  for (const decision of snapshot.decisions) {
    if (decision.status === "open") set(decision.botId, "waiting");
  }

  const byKey = new Map(threads.map((thread) => [workThreadKey(thread), thread]));
  const ownerOf = (key: string, threadId: string | null) =>
    byKey.get(key)?.lineage?.assignedBotId ??
    owners.get(key) ??
    (threadId ? threadOwners.get(threadId) : undefined);
  for (const thread of threads) {
    if (thread.archivedAt || thread.deletedAt) continue;
    const owner = ownerOf(workThreadKey(thread), thread.id);
    const needsUser = threadNeedsUser(thread);
    if (owner) {
      if (needsUser) {
        set(owner, "waiting");
      } else if (
        !isBusy(thread) &&
        thread.latestRun?.status === "completed" &&
        recentlyDone(thread.latestRun.completedAt, now)
      ) {
        set(owner, "done");
      }
    }
    if (!needsUser) continue;
    // A question only travels up to the session that spawned the subtask; its row asks too.
    for (const dispatcher of dispatchersOf(thread, byKey, snapshot.workItems)) {
      if (!dispatcher.spawned) continue;
      const boss = dispatcher.botId ?? ownerOf(dispatcher.key, dispatcher.threadId);
      if (boss) set(boss, "waiting");
    }
  }
  for (const bot of behindWork(snapshot, threads, owners, byKey.keys()).bots) set(bot, "working");

  return states;
}
