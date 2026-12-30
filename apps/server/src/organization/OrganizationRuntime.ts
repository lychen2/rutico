import type { OrgWorkItem, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import type { DeliveryScope } from "@t3tools/provider-core/server/mcpSession";
import * as Effect from "effect/Effect";
import type { OrganizationStore } from "./OrganizationStore.ts";

type Ledger = OrganizationStore["Service"] | null;

// Delivery owns the interrupted run even before its completion observer has marked it blocked.
export function mayContinue(store: Ledger, threadId: ThreadId) {
  if (!/^org-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(threadId))
    return Effect.succeed(true);
  if (!store) return Effect.succeed(false);
  return store.read.pipe(
    Effect.map(({ workItems }) => {
      const item = workItems.find((row) => row.threadId === threadId);
      return (
        !!item &&
        !item.reviewerBotId &&
        !item.reviewForRunId &&
        (item.status === "running" || item.status === "queued")
      );
    }),
  );
}

export function currentReview(items: readonly OrgWorkItem[], item: OrgWorkItem) {
  if (!item.reviewForRunId) return true;
  return items.some(
    (parent) =>
      parent.id === item.parentItemId &&
      parent.status === "reviewing" &&
      parent.reviewThreadId === item.threadId &&
      parent.projectId === item.projectId &&
      parent.reviewerBotId === item.botId,
  );
}

export function localBrief(goal: string) {
  return (
    /(?:仅|只)(?:限|使用|读取|核对|检查|查看|依据|用)(?:于)?(?:本地|当前目录|本目录|项目目录)|local[- ]only\b/iu.test(
      goal,
    ) && /(?:不联网|禁止联网|不得联网|离线|no network|offline)/iu.test(goal)
  );
}

// Only an explicit local-only brief narrows both roles to the receipt tool.
// This never grants access, and an agent's submitted evidence cannot select the scope.
export function deliveryScope(item: OrgWorkItem): DeliveryScope | undefined {
  if (!item.reviewerBotId && !item.reviewForRunId) return undefined;
  if (localBrief(item.goal)) return "local";
  return item.reviewForRunId ? "review" : "worker";
}

export function deliverySession(store: Ledger, threadId: ThreadId, instanceId: ProviderInstanceId) {
  if (!store || !threadId.startsWith("org-")) return Effect.undefined;
  return store.read.pipe(
    Effect.map(({ workItems }) => {
      const item = workItems.find((row) => row.threadId === threadId);
      if (!item) return undefined;
      const scope = deliveryScope(item);
      if (!scope) return undefined;
      const approved =
        !item.awaitingPredecessor &&
        item.allowLocalReceipt &&
        item.workerModel?.instanceId === instanceId &&
        (item.status === "running" || item.status === "queued") &&
        currentReview(workItems, item);
      return {
        deliveryScope: scope,
        ...(approved && item.workerModel ? { localReceiptModel: item.workerModel.model } : {}),
      } as const;
    }),
  );
}
