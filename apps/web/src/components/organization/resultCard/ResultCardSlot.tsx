import type { OrgSnapshot } from "@t3tools/contracts";
import { useMemo } from "react";

import {
  useOrgLiveSnapshot,
  useOrgSnapshot,
  useOrgSnapshotOverride,
} from "../../../state/organization";
import { useOpenWorkThread } from "../../workdesk/useWorkdesk";
import { ResultCard } from "./ResultCard";
import { resultCardAnchors, threadResultItems, type AnchorRow } from "./resultCardModel";

const NONE: ReadonlyMap<string, readonly string[]> = new Map();

// The timeline re-renders only when this conversation's cards move, not on every team update.
function cardList(snapshot: OrgSnapshot | null, threadId: string | undefined): string {
  if (!snapshot || !threadId) return "";
  return threadResultItems(snapshot, threadId)
    .map((item) =>
      [item.id, item.createdAt, item.status === "done" || item.status === "cancelled" ? 0 : 1].join(
        "\n",
      ),
    )
    .join("\n\n");
}

/** Row id → the tasks whose cards hang under it, for one conversation. */
export function useResultCardAnchors<Row>(
  threadId: string | undefined,
  rows: readonly Row[],
  describe: (row: Row) => AnchorRow,
): ReadonlyMap<string, readonly string[]> {
  const override = useOrgSnapshotOverride((state) =>
    state.snapshot ? cardList(state.snapshot, threadId) : null,
  );
  const live = useOrgLiveSnapshot((state) => cardList(state.snapshot, threadId));
  const list = override ?? live;
  const items = useMemo(
    () =>
      list
        ? list.split("\n\n").map((entry) => {
            const [id, createdAt, open] = entry.split("\n");
            return { id: id!, createdAt: createdAt!, open: open === "1" };
          })
        : [],
    [list],
  );
  return items.length === 0 ? NONE : resultCardAnchors(rows.map(describe), items);
}

export function ResultCardSlot({ itemIds }: { readonly itemIds: readonly string[] }) {
  const { snapshot } = useOrgSnapshot();
  const openThread = useOpenWorkThread();
  return itemIds.map((id) => {
    const item = snapshot.workItems.find((candidate) => candidate.id === id);
    return item ? <ResultCard key={id} item={item} onOpenThread={openThread} /> : null;
  });
}
