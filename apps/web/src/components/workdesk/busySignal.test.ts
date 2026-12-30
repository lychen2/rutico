import { describe, expect, it } from "vite-plus/test";

import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { assistantMascotStates } from "./assistantMascotState";
import type { WorkThread } from "./workdeskLogic";

const now = Date.parse("2026-12-09T10:00:00Z");
const base = sampleOrgSnapshot(now).workItems[0]!;
const empty = { decisions: [], duties: [], workItems: [] };
const running = { status: "running" } as WorkThread["runtime"];

function thread(id: string, patch: Partial<WorkThread> = {}): WorkThread {
  return {
    environmentId: "env",
    id,
    deletedAt: null,
    archivedAt: null,
    pendingBackgroundTasks: [],
    lineage: { relationshipToParent: null, parentThreadId: null },
    ...patch,
  } as unknown as WorkThread;
}
const owners = new Map([
  ["env:chief", "bot-chief"],
  ["env:worker", "bot-release"],
]);
const item = (patch: Record<string, unknown> = {}) =>
  ({
    ...base,
    id: "item",
    botId: "bot-release",
    threadId: "worker",
    originThreadId: "chief",
    parentItemId: null,
    status: "running",
    ...patch,
  }) as typeof base;
const states = (threads: WorkThread[], workItems: (typeof base)[] = []) =>
  assistantMascotStates({ ...empty, workItems }, threads, owners, now);
const child = (patch: Partial<WorkThread> = {}) =>
  thread("sub", {
    lineage: { relationshipToParent: "subagent", parentThreadId: "chief" },
    ...patch,
  } as Partial<WorkThread>);

describe("who is busy", () => {
  it("counts a direct run", () => {
    expect(states([thread("chief", { runtime: running })]).get("bot-chief")).toBe("working");
  });

  it("counts the assistant that handed work to another assistant", () => {
    const result = states([thread("chief"), thread("worker", { runtime: running })], [item()]);
    expect(result.get("bot-release")).toBe("working");
    expect(result.get("bot-chief")).toBe("working");
  });

  it("counts the dispatcher while the review of its work order runs", () => {
    const review = item({
      id: "review",
      botId: "bot-media",
      threadId: "review",
      originThreadId: undefined,
      parentItemId: "item",
      reviewForRunId: "run",
    });
    const result = states(
      [thread("chief"), thread("worker"), thread("review", { runtime: running })],
      [item({ status: "reviewing" }), review],
    );
    expect(result.get("bot-chief")).toBe("working");
    expect(result.get("bot-release")).toBeUndefined();
  });

  it("counts a running subtask for its parent", () => {
    expect(states([thread("chief"), child({ runtime: running })]).get("bot-chief")).toBe("working");
  });

  it.each(["completed", "failed", "cancelled", "interrupted", "idle"])(
    "stops once the dispatched run is %s, even if the work order still says running",
    (status) => {
      const runtime = { status } as WorkThread["runtime"];
      const result = states([thread("chief"), thread("worker", { runtime })], [item()]);
      expect(result.get("bot-release")).toBeUndefined();
      expect(result.get("bot-chief")).toBeUndefined();
    },
  );

  it("ignores archived and deleted subtasks", () => {
    for (const gone of [{ archivedAt: "2026-12-09T09:00:00Z" }, { deletedAt: "2026-12-09T09:00:00Z" }]) {
      const result = states(
        [thread("chief"), thread("worker", { ...gone, runtime: running } as Partial<WorkThread>)],
        [item()],
      );
      expect(result.size).toBe(0);
    }
  });

  it("keeps waiting above working, including a subtask that asks", () => {
    expect(
      states([thread("chief", { runtime: running, hasPendingApprovals: true })]).get("bot-chief"),
    ).toBe("waiting");
    const parent = thread("chief", {
      pendingBackgroundTasks: [{ taskId: "d", kind: "subagent" }],
    } as Partial<WorkThread>);
    expect(states([parent, child({ hasPendingUserInput: true })]).get("bot-chief")).toBe("waiting");
  });

  it("does not count a pull request watch as work", () => {
    const watching = thread("chief", {
      pendingBackgroundTasks: [
        { taskId: "pull-request-watch:github.com/a/b#1", kind: "monitor", awaited: true },
      ],
    } as Partial<WorkThread>);
    expect(states([watching]).get("bot-chief")).toBeUndefined();
  });
});
