import * as Context from "effect/Context";
import type { ProjectId, OrchestrationV2ThreadProjection as Projection } from "@t3tools/contracts";

export const ChiefRouting = Context.Reference<boolean>("muteki/ChiefRouting", {
  defaultValue: () =>
    process.env.MUTEKI_CHIEF_ROUTING !== "0" && process.env.STARDUST_CHIEF_ROUTING !== "0",
});

// A local dispatch capability. A wire client cannot set this symbol on a command.
// The resulting thread.created event persists the destination for replay.
const destination = Symbol("chief delegation destination");
export const routeToProject = (projectId: ProjectId) => ({ [destination]: projectId });
export function routedProject(command: object): ProjectId | undefined {
  return (command as { readonly [destination]?: ProjectId })[destination];
}

// Like project routing, attribution must originate at the validated local MCP boundary.
const assignment = Symbol("chief assistant assignment");
export const assignBot = (id: string, profile: NonNullable<Message["assistantProfile"]>) => ({
  [assignment]: { id, profile },
});
export const assignedBot = (command: object) =>
  (command as Partial<ReturnType<typeof assignBot>>)[assignment];

type Message = Projection["messages"][number];
type Run = Projection["runs"][number];
export function personal(m: Message) {
  return (
    m.role === "user" &&
    m.createdBy === "user" &&
    m.creationSource === "web" &&
    !m.context?.guest &&
    !m.scheduledTaskId &&
    !m.senderThreadId &&
    !m.linkedSender &&
    !m.notification &&
    !m.delegatedCompletion &&
    !String(m.id).startsWith("async-answer:")
  );
}

// Workdesk stores bot -> thread locally. Never infer identity from titles or text.
// Follow the server's actual wake chain so a scheduled/guest run cannot borrow an older marker.
export function chiefTurn(p: Pick<Projection, "thread" | "runs" | "messages">, current: Run) {
  if (p.thread.lineage.parentThreadId !== null) return false;
  let run: Run | undefined = current;
  const seen = new Set<string>();
  while (run && !seen.has(run.id)) {
    seen.add(run.id);
    const id: string = run.userMessageId;
    const m: Message | undefined = p.messages.find((x) => x.id === id);
    if (
      !m ||
      m.role !== "user" ||
      m.context?.guest ||
      m.scheduledTaskId ||
      m.senderThreadId ||
      m.linkedSender ||
      m.notification
    )
      return false;
    if (personal(m))
      return (
        m.context?.chiefConversation === true ||
        p.messages.some(
          (x) =>
            personal(x) &&
            x.context?.chiefConversation &&
            p.runs.some(
              (r) =>
                r.userMessageId === x.id && r.ordinal < run!.ordinal && r.status !== "rolled_back",
            ),
        )
      );
    if (m.createdBy !== "agent" || m.creationSource !== "server") return false;
    const source: string | undefined =
      run.restartContinuationOfRunId ?? m.delegatedCompletion?.parentRunId;
    run = p.runs.find((r): boolean => r.id === source);
  }
  return false;
}
