import { describe, expect, it } from "vite-plus/test";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import {
  stateBarModel,
  hasResults,
  botReceipts,
  taskTitle,
  budgetAlerts,
  matchesTask,
  chiefItems,
  chooseRole,
  finishedWork,
  recordsFor,
  taskPhase,
} from "./chiefDeskLogic";
const data = sampleOrgSnapshot();
const worker = data.bots.find((b) => b.id === "bot-release")!;
const reviewer = data.bots.find((b) => b.id === "bot-radar")!;
const parent = {
  ...data.workItems[0]!,
  id: "ticket",
  botId: worker.id,
  reviewerBotId: reviewer.id,
  parentItemId: null,
  threadId: "source",
  reviewThreadId: "review",
};
const child = {
  ...parent,
  id: "check",
  botId: reviewer.id,
  threadId: "review",
  reviewForRunId: "turn",
  parentItemId: parent.id,
};
const snapshot = { ...data, workItems: [child, parent] };
describe("chief task desk", () => {
  it("shows a desk job once to the chief, worker and reviewer without requiring an origin chat", () => {
    const job = {
      ...parent,
      status: "reviewing" as const,
      title: "c",
      goal: "Original brief\n\nChange\nc",
      priorVersions: [{ goal: "Original brief", threadId: "old", changedAt: parent.createdAt }],
    };
    const state = { ...snapshot, workItems: [child, job] };
    for (const bot of [worker, reviewer, data.bots.find((b) => b.isChief)!]) {
      expect(botReceipts(state, bot, "another-chat")).toEqual([job]);
    }
    expect(
      botReceipts(
        state,
        data.bots.find((b) => b.id === "bot-media")!,
        "another-chat",
      ),
    ).toEqual([]);
    expect(taskTitle(job)).toBe("Original brief");
  });
  it("shows one delivery to both participants, never two items for an independent review", () => {
    for (const b of [worker, reviewer, undefined])
      expect(chiefItems(snapshot, b)).toEqual([parent]);
    expect(
      chiefItems(
        snapshot,
        data.bots.find((b) => b.id === "bot-media"),
      ),
    ).toHaveLength(0);
  });
  it("keeps completed review rounds in the history when a new review starts", () => {
    const rounds = ["source", "unrelated", "review", "review2"].map((threadId, i) => ({
      ...data.rounds[0]!,
      id: threadId,
      threadId,
      reportedAt: new Date(1000 * i).toISOString(),
    }));
    expect(
      recordsFor({ ...snapshot, rounds }, { ...parent, reviewThreadId: "review2" }).map(
        (r) => r.threadId,
      ),
    ).toEqual(["review2", "review", "source"]);
  });
  it("uses explicit role, suggests a specialist, leaves ambiguous goals unassigned", () => {
    expect(chooseRole(data.bots, "测试版升级")?.id).toBe(worker.id);
    expect(chooseRole(data.bots, "写文章", reviewer)).toBe(reviewer);
    expect(chooseRole(data.bots, "明天的安排")).toBeNull();
  });
  it("does not count review or manual approval as completed", () => {
    expect(finishedWork({ ...parent, status: "waiting_user" })).toBe(false);
    expect(taskPhase({ ...parent, status: "reviewing" })).toBe("In review");
    expect(taskPhase({ ...parent, status: "running", revisionCount: 1 })).toBe("Revising");
    expect(finishedWork({ ...parent, status: "cancelled" })).toBe(true);
  });
});

it("finds a task by project, reviewer and previous evidence, with no match outside the task", () => {
  const job = {
    ...parent,
    priorVersions: [{ goal: "first", threadId: "old", changedAt: "2026", evidence: "DRAFT-927" }],
  };
  expect(matchesTask(job, reviewer.name + " site draft-927", data, "Site")).toBe(true);
  expect(matchesTask(job, "different-931", data, "Site")).toBe(false);
  expect(taskPhase({ ...job, status: "queued", awaitingPredecessor: true })).not.toBe(
    taskPhase({ ...job, status: "queued" }),
  );
});
it("reports only roles with a configured daily budget nearing or at the limit", () => {
  const usage = [{ botId: worker.id, usdToday: 8, usdOvernight: 0 }];
  const alerts = (cap: number | null) =>
    budgetAlerts({ ...data, bots: [{ ...worker, dailyBudgetUsd: cap }], usage });
  expect(alerts(null)).toHaveLength(0);
  expect(alerts(11)).toHaveLength(0);
  expect(alerts(10)).toHaveLength(1);
  expect(alerts(8)).toHaveLength(1);
});

it("follows child, review and dependency links while keeping unrelated work out", () => {
  const media = data.bots.find((b) => b.id === "bot-media")!;
  const sub = {
    ...parent,
    id: "sub",
    parentItemId: parent.id,
    threadId: "sub-chat",
    botId: media.id,
  };
  const next = {
    ...parent,
    id: "next",
    threadId: "next-chat",
    dependsOn: { itemId: sub.id, expectedThreadId: sub.threadId },
  };
  const other = { ...parent, id: "other", threadId: "other-chat" };
  const state = { ...snapshot, workItems: [parent, child, sub, next, other] };
  for (const b of [worker, reviewer, media, data.bots.find((b) => b.isChief)!]) {
    expect(chiefItems(state, b)).toContain(parent);
    expect(botReceipts(state, b, "direct")).toContain(sub);
    expect(chiefItems(state, b)).toContain(next);
    expect(chiefItems(state, b)).not.toContain(child);
  }
  expect(chiefItems(state, media)).not.toContain(other);
  expect(
    taskTitle({
      ...parent,
      title: "c",
      goal: "c",
      priorVersions: [
        { threadId: "v1", goal: "Initial", changedAt: parent.createdAt },
        { threadId: "v2", goal: "edit", changedAt: parent.createdAt },
      ],
    }),
  ).toBe("Initial");
});

it("limits the strip to blocked, decision and prerequisite states", () => {
  for (const status of ["running", "reviewing", "queued", "done", "cancelled"] as const)
    expect(
      stateBarModel({ ...parent, status, awaitingPredecessor: false }, undefined, 0, ""),
    ).toBeNull();
  expect(
    stateBarModel(
      { ...parent, status: "queued", awaitingPredecessor: true },
      undefined,
      0,
      "",
      parent,
    )?.kind,
  ).toBe("prior");
  expect(stateBarModel({ ...parent, status: "blocked" }, undefined, 0, "")?.kind).toBe("blocked");
  const waiting = { ...parent, status: "waiting_user" as const };
  expect(stateBarModel(waiting, undefined, 0, "")?.kind).toBe("reply");
  const decision = {
    ...data.decisions[0]!,
    id: "decision",
    options: [{ id: "accept", label: "OK", impact: null }],
  };
  expect(stateBarModel(waiting, decision, 2, "")?.kind).toBe("answer");
  expect(stateBarModel(waiting, { ...decision, id: "org-accept:test" }, 1, "")?.kind).toBe(
    "accept",
  );
  expect(hasResults({ ...parent, evidence: "proof" })).toBe(true);
});
