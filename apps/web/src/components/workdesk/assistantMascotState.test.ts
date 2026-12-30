import { describe, expect, it } from "vite-plus/test";

import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { assistantMascotStates, mascotId } from "./assistantMascotState";
import type { WorkThread } from "./workdeskLogic";

const now = Date.parse("2026-12-09T10:00:00Z");
const snapshot = sampleOrgSnapshot(now);
const empty = { decisions: [], duties: [], workItems: [] };

function thread(patch: Partial<WorkThread> = {}): WorkThread {
  return {
    environmentId: "env",
    id: "assistant-thread",
    deletedAt: null,
    archivedAt: null,
    pendingBackgroundTasks: [],
    ...patch,
  } as WorkThread;
}
const owners = new Map([["env:assistant-thread", "bot-release"]]);
const passedMinutes = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const completed = (at: string) =>
  ({ status: "completed", completedAt: at }) as WorkThread["latestRun"];

describe("assistant mascots", () => {
  it("credits the assigned assistant and chief independently, including descendant work", () => {
    const child = thread({
      id: "child" as never,
      lineage: {
        parentThreadId: "assistant-thread",
        rootThreadId: "assistant-thread",
        relationshipToParent: "subagent",
        assignedBotId: "info",
      } as WorkThread["lineage"],
    });
    const running = { status: "running" } as WorkThread["runtime"];
    const states = (...rows: WorkThread[]) =>
      assistantMascotStates(empty, [thread(), ...rows], owners, now);
    expect(states({ ...child, runtime: running }).get("info")).toBe("working");
    expect(states({ ...child, hasPendingApprovals: true }).get("info")).toBe("waiting");
    expect(states({ ...child, latestRun: completed(passedMinutes(1)) }).get("info")).toBe("done");
    const nested = thread({
      id: "nested" as never,
      runtime: running,
      lineage: { ...child.lineage, assignedBotId: undefined, parentThreadId: child.id },
    });
    expect(states(child, nested).get("info")).toBe("working");
    expect(states(child, nested).get("bot-release")).toBe("working");
  });

  it("matches stable IDs and gives renamed chiefs and new bots an avatar", () => {
    expect(snapshot.bots.map(mascotId)).toEqual(["xingbao", "fabanguan", "zhubian", "xunjian"]);
    expect(mascotId({ id: "new-id", isChief: false })).toBe("default");
    expect(mascotId({ id: "new-chief-id", isChief: true })).toBe("xingbao");
  });

  it("changes through live waiting, working, done and idle with the same assistant ID", () => {
    const get = (entry: WorkThread) =>
      assistantMascotStates(empty, [entry], owners, now).get("bot-release") ?? "idle";
    const runtime = { status: "running" } as WorkThread["runtime"];
    expect(get(thread({ hasPendingUserInput: true, runtime }))).toBe("waiting");
    expect(get(thread({ hasPendingApprovals: true, runtime }))).toBe("waiting");
    expect(get(thread({ runtime, latestRun: completed(passedMinutes(1)) }))).toBe("working");
    expect(get(thread({ latestRun: completed(passedMinutes(9)) }))).toBe("done");
    expect(get(thread({ latestRun: completed(passedMinutes(10)) }))).toBe("idle");
    expect(get(thread({ archivedAt: passedMinutes(1), runtime }))).toBe("idle");
  });

  it("uses organization decisions and active work before recent completions", () => {
    const item = snapshot.workItems[0]!;
    const workItems = [
      { ...item, botId: "bot-media", status: "done" as const, updatedAt: passedMinutes(2) },
      { ...item, botId: "bot-release", status: "reviewing" as const },
    ];
    const decisions = [
      { ...snapshot.decisions[0]!, botId: "bot-release", status: "open" as const },
    ];
    expect(assistantMascotStates({ ...empty, workItems, decisions }, [], owners, now)).toEqual(
      new Map([
        ["bot-media", "done"],
        ["bot-release", "waiting"],
      ]),
    );
  });
});
