import { Atom } from "effect/reactivity";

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
