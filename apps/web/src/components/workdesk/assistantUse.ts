import { Atom } from "effect/reactivity";
import type { OrgSnapshot } from "@t3tools/contracts";

/**
 * Whether this computer has used assistants, judged only from server data so a phone that never
 * opened one agrees with the desktop: any recorded assistant work, or a conversation titled with
 * an assistant's name (how an assistant's own conversation is created).
 */
export function hasUsedAssistants(
  snapshot: Pick<OrgSnapshot, "bots" | "workItems" | "duties" | "decisions" | "rounds">,
  threads: readonly AssistantThread[],
  primaryEnvironmentId: string | null,
): boolean {
  if (
    snapshot.workItems.length ||
    snapshot.duties.length ||
    snapshot.decisions.length ||
    snapshot.rounds.length
  )
    return true;
  const names = new Set(snapshot.bots.map((bot) => bot.name));
  return threads.some(
    (thread) =>
      thread.environmentId === primaryEnvironmentId &&
      !isAssistantTask(thread) &&
      names.has(thread.title.trim()),
  );
}

interface AssistantThread {
  readonly environmentId: string;
  readonly title: string;
  readonly lineage?: {
    readonly relationshipToParent?: string | null;
    readonly assignedBotId?: string | undefined;
  };
  readonly delegatedFrom?: unknown;
}

export function isAssistantTask(thread: Pick<AssistantThread, "lineage" | "delegatedFrom">) {
  return (
    thread.lineage?.relationshipToParent === "subagent" ||
    thread.lineage?.assignedBotId !== undefined ||
    thread.delegatedFrom != null
  );
}

type Ref = { readonly environmentId: string; readonly threadId: string };

export function findAssistantConversation<
  T extends AssistantThread & {
    readonly id: string;
    readonly deletedAt?: unknown;
    readonly archivedAt?: unknown;
  },
>(
  threads: readonly T[],
  name: string,
  saved: readonly Ref[],
  available: (ref: Ref) => boolean,
): T | undefined {
  const eligible = (thread: T) =>
    !thread.deletedAt &&
    !thread.archivedAt &&
    !isAssistantTask(thread) &&
    available({ environmentId: thread.environmentId, threadId: thread.id });
  for (const ref of saved) {
    const existing = threads.find(
      (t) => t.id === ref.threadId && t.environmentId === ref.environmentId && eligible(t),
    );
    if (existing) return existing;
  }
  // A user-renamed conversation still counts when neither store has a usable reference.
  return threads.find((t) => t.title?.trim() === name && eligible(t));
}

export function assistantOwnerAtom(
  saved: ReadonlyMap<string, string>,
  shellFor: (
    key: string,
  ) => Atom.Atom<Pick<AssistantThread, "lineage" | "delegatedFrom"> | null> | null,
) {
  // Only a remembered thread becoming (or ceasing to be) a task changes ownership.
  const checks = Array.from(saved.keys(), (key) => {
    const shell = shellFor(key);
    return [
      key,
      shell && Atom.map(shell, (thread) => thread !== null && isAssistantTask(thread)),
    ] as const;
  });
  return Atom.make((get) => {
    const owners = new Map(saved);
    for (const [key, task] of checks) {
      if (task && get(task)) owners.delete(key);
    }
    return owners;
  });
}
