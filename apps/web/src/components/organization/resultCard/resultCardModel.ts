import type { OrgDecision, OrgResultCard, OrgSnapshot, OrgWorkItem } from "@t3tools/contracts";

/** The one unchecked line the user has to look at; it sits beside the square thumbnail. */
export const SQUARE_TITLE_NOTE = "小图里的标题全不全，要你看一眼";

/** A task whose outcome is shown by a result card instead of the generic acceptance card. */
export function resultItemForDecision(
  decision: OrgDecision,
  snapshot: OrgSnapshot,
): OrgWorkItem | null {
  if (!decision.id.startsWith("org-accept:")) return null;
  const item = snapshot.workItems.find((candidate) => candidate.id === decision.workItemId);
  return item?.resultVersion === undefined ? null : item;
}

export function threadResultItems(snapshot: OrgSnapshot, threadId: string): OrgWorkItem[] {
  return snapshot.workItems.filter(
    (item) => item.originThreadId === threadId && item.resultVersion !== undefined,
  );
}

/** Suppress only the settled plan for the turn that actually handed out this card.
 * Legacy cards have no run ID. Without a proven match keep the summary. */
export function hasResultCardForTurn(
  items: readonly Pick<OrgWorkItem, "originThreadId" | "originRunId" | "resultVersion">[],
  threadId: string,
  runId: string | undefined | null,
): boolean {
  return (
    !!runId &&
    items.some(
      (item) =>
        item.resultVersion !== undefined &&
        item.originThreadId === threadId &&
        item.originRunId === runId,
    )
  );
}

export interface AnchorRow {
  readonly id: string;
  readonly createdAt: string | null;
  /** A message from the user's side: the next one closes the turn before it. */
  readonly userMessage: boolean;
  /** 「正在工作」 rows come and go; a card never hangs under one. */
  readonly live: boolean;
}

export interface AnchorItem {
  readonly id: string;
  readonly createdAt: string;
  /** Still needs eyes: shown at the end if its own place is not loaded. */
  readonly open: boolean;
}

/**
 * Each card sits at the end of the turn that handed the task out: just before the next thing the
 * user said, or at the end of the conversation while nothing came after.
 */
export function resultCardAnchors(
  rows: readonly AnchorRow[],
  items: readonly AnchorItem[],
): ReadonlyMap<string, readonly string[]> {
  const anchors = new Map<string, string[]>();
  const settled = rows.filter((row) => !row.live);
  const last = settled.at(-1);
  if (!last) return anchors;
  for (const item of items.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const at = Date.parse(item.createdAt);
    const after = (row: AnchorRow) => row.createdAt !== null && Date.parse(row.createdAt) > at;
    const next = settled.findIndex((row) => row.userMessage && after(row));
    const target = after(settled[0]!)
      ? item.open
        ? last
        : undefined
      : settled[(next < 0 ? settled.length : next) - 1];
    if (!target) continue;
    anchors.set(target.id, [...(anchors.get(target.id) ?? []), item.id]);
  }
  return anchors;
}

export type ResultState =
  | "checking"
  | "offline"
  | "unreadable"
  | "making"
  | "reviewing"
  | "redoing"
  | "revising"
  | "ready"
  | "failed"
  | "unverifiable"
  | "filesChanged"
  | "sourceChanged"
  | "blocked"
  | "cancelled"
  | "adopted"
  | "adoptedChanged";

/**
 * What the card may say. Only a reply the server gave to this showing of the card (`verified`)
 * can produce 「好了」 or 「已采用」.
 */
export function resultState(
  item: OrgWorkItem,
  card: OrgResultCard | null,
  options: { verified: boolean; connected: boolean; loadFailed: boolean },
): ResultState {
  if (!options.connected) return "offline";
  if (options.loadFailed) return "unreadable";
  if (!options.verified || !card) return "checking";
  const busyAgain = item.status === "running" || item.status === "reviewing";
  const redoing = busyAgain && (item.revisionCount ?? 0) > 0;
  switch (card.status) {
    case "working":
      if (item.status === "cancelled") return "cancelled";
      if (item.status === "blocked") return "blocked";
      if (redoing) return "redoing";
      // The task has finished but this reply is from just before: stay on the quiet line.
      if (item.status === "waiting_user" || item.status === "done") return "reviewing";
      if (card.version > 1) return "revising";
      return item.status === "reviewing" ? "reviewing" : "making";
    case "failed":
      return busyAgain ? "redoing" : "failed";
    case "unchecked":
      return busyAgain ? "redoing" : "unverifiable";
    case "ready":
    case "undone":
      return "ready";
    case "stale":
      if (card.receipt?.sourceChanged) return "sourceChanged";
      return card.adoptedHash ? "adoptedChanged" : "filesChanged";
    case "blocked":
      return item.status === "cancelled" ? "cancelled" : "blocked";
    case "adopted":
      return "adopted";
  }
}

/**
 * Whether the task reached the user as passed. Only then does a card that has not heard from the
 * server yet hold room for pictures.
 */
export function expectsPictures(item: OrgWorkItem, decisions: readonly OrgDecision[]): boolean {
  return decisions.some(
    (decision) =>
      decision.workItemId === item.id &&
      decision.status === "open" &&
      decision.options.some((option) => option.id === "accept"),
  );
}

/** The room to hold before the first reply, so the card never grows from nothing. */
export function resultShape(item: OrgWorkItem): "line" | "full" | "slim" {
  if (item.status === "done") return "slim";
  return item.status === "waiting_user" ? "full" : "line";
}
