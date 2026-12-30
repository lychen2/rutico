import type { OrgWorkItem } from "@t3tools/contracts";

import { useOpenWorkThread } from "../../workdesk/useWorkdesk";
import { revealResultCard } from "./resultCardStore";

/**
 * Where a generic acceptance card would be: a result card is judged by looking at the product,
 * so every other entry only leads to it.
 */
export function useShowResult(item: OrgWorkItem | null): () => void {
  const openThread = useOpenWorkThread();
  return () => {
    const threadId = item?.originThreadId ?? item?.threadId;
    if (!item || !threadId) return;
    revealResultCard(item.id);
    openThread(threadId);
  };
}
