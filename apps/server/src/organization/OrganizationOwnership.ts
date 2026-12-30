import { ThreadId, type OrgWorkItem, type OrchestrationV2ThreadShell } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type * as Threads from "../orchestration-v2/ThreadManagementService.ts";

export const ownerInLedger = (items: readonly OrgWorkItem[], threadId: ThreadId) =>
  items.find((item) => item.threadId === threadId);

type ReadThreadShell<E> = (
  threadId: ThreadId,
) => Effect.Effect<OrchestrationV2ThreadShell | null, E>;

export const findOwner = Effect.fn("OrganizationOwnership.findOwner")(function* <E>(
  items: readonly OrgWorkItem[],
  threadId: ThreadId,
  readShell: ReadThreadShell<E>,
) {
  const visited = new Set<ThreadId>();
  let current = threadId;
  while (!visited.has(current) && visited.size < 64) {
    visited.add(current);
    const item = ownerInLedger(items, current);
    if (item) return item;
    const shell = yield* readShell(current).pipe(Effect.orElseSucceed(() => null));
    if (
      shell?.lineage.relationshipToParent !== "subagent" ||
      shell.lineage.parentThreadId === null
    ) {
      return null;
    }
    current = shell.lineage.parentThreadId;
  }
  return null;
});

export const ownerFrom = (
  items: readonly OrgWorkItem[],
  threadId: ThreadId,
  threads: Threads.ThreadManagementService["Service"],
) => findOwner(items, threadId, threads.getThreadShell);
