import { expect, it } from "vite-plus/test";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { makeChiefPlan } from "./chiefPlan";
const seed = sampleOrgSnapshot();
const s = { ...seed, bots: seed.bots.map((b) => ({ ...b, projectIds: [] })), workItems: [] };
const projects = ["拾光记账", "山海官网", "青禾周报"].map((title, i) => ({ id: String(i), title }));
const text =
  "给拾光记账做测试版构建检查，给山海官网做首页巡检，给青禾周报写一份宣传文案。三项各自归档，只做草稿，不发布。";
it("separates named projects while retaining shared limits and the chat source", () => {
  const plan = makeChiefPlan(text, projects, s, "chief-chat")!;
  expect(plan.rows.map((r) => r.input.botId)).toEqual(["bot-release", "bot-radar", "bot-media"]);
  for (const [i, row] of plan.rows.entries()) {
    expect(row.input.projectId).toBe(String(i));
    expect(row.input.originThreadId).toBe("chief-chat");
    expect(row.input.text).toContain("不发布");
    expect(row.input.text).not.toContain(projects[(i + 1) % 3]!.title);
    expect(row.input.reviewerBotId).not.toBe(row.input.botId);
  }
});
it("leaves discussion and commands alone and refuses ambiguous targets", () => {
  for (const t of ["给山海官网做首页巡检合适吗？", "先别做，讨论一下构建", "/plan 构建", "早上好"])
    expect(makeChiefPlan(t, projects, s, "chat")).toBeNull();
  expect(
    makeChiefPlan(text, [...projects, { id: "dup", title: "青禾周报" }], s, "chat")?.issue,
  ).toBe("project");
  expect(makeChiefPlan("青禾周报改为 815", projects, s, "chat")?.issue).toBe("target");
});
it("selects exactly one open assignment, including its optimistic concurrency token", () => {
  const v = {
    ...sampleOrgSnapshot().workItems[0]!,
    id: "job",
    threadId: "old",
    parentItemId: null,
    dutyId: null,
    botId: "bot-media",
    reviewerBotId: "bot-radar",
    projectId: "2",
    status: "running" as const,
    workerModel: { instanceId: "a", model: "a" },
    reviewerModel: { instanceId: "b", model: "b" },
    goal: "写 614，不发布",
  } as unknown as ReturnType<typeof sampleOrgSnapshot>["workItems"][number];
  const input = "青禾周报改为 815";
  const plan = makeChiefPlan(input, projects, { ...s, workItems: [v] }, "chat")!;
  expect(plan.rows[0]?.input.amend).toEqual({ itemId: "job", expectedThreadId: "old" });
  expect(plan.rows[0]?.input.text).toContain("不发布");
  expect(plan.rows[0]?.input.text.endsWith(input)).toBe(true);
  expect(
    makeChiefPlan(input, projects, { ...s, workItems: [v, { ...v, id: "two" }] }, "chat")?.issue,
  ).toBe("target");
});

it("does not assign outside project scope", () => {
  expect(makeChiefPlan(text, projects, seed, "chat")?.issue).toBe("role");
});

it("does not silently lose the shorter named project or dispatch a duplicate", () => {
  const overlapping = [
    { id: "app", title: "星尘" },
    { id: "site", title: "星尘官网" },
  ];
  const plan = makeChiefPlan("给星尘做构建，给星尘官网做巡检", overlapping, s, "chat")!;
  expect(plan.rows.map((r) => r.project.id)).toEqual(["app", "site"]);
  const goal = "给拾光记账做测试版构建检查";
  const existing = {
    ...seed.workItems[0]!,
    parentItemId: null,
    projectId: "0",
    goal,
    status: "running" as const,
  };
  expect(
    makeChiefPlan(goal, projects, { ...s, workItems: [existing] }, "chat")?.rows[0]?.existing,
  ).toBe(existing);
});

it("keeps a shared paragraph together through punctuation and stops at a named project", () => {
  const plan = makeChiefPlan(
    "给拾光记账做构建，给山海官网做首页巡检，给青禾周报写文案，编号 614。三项均只读，本轮执行人只读 data.txt。仅系统另起的独立复核会话读 audit.txt，把复核码写进证据。\n山海官网只看首页，记录状态码。",
    projects,
    s,
    "chat",
  )!;
  expect(plan.rows.map((r) => r.input.botId)).toEqual(["bot-release", "bot-radar", "bot-media"]);
  for (const { input } of plan.rows) {
    for (const part of [
      "三项均只读",
      "本轮执行人只读 data.txt",
      "独立复核会话读 audit.txt",
      "把复核码写进证据",
    ]) {
      expect(input.text.split(part)).toHaveLength(2);
    }
    expect(input.text.includes("记录状态码")).toBe(input.projectId === "1");
    expect(input.text.includes("编号 614")).toBe(input.projectId === "2");
  }
});

it("does not widen a project-local restriction into a shared paragraph", () => {
  const plan = makeChiefPlan(
    "给拾光记账做构建，给山海官网做巡检，只读，记录首页路径。给青禾周报写文案。",
    projects,
    s,
    "chat",
  )!;
  expect(
    plan.rows.filter((r) => r.input.text.includes("记录首页路径")).map((r) => r.project.id),
  ).toEqual(["1"]);
});

it("orders explicit steps within a project and leaves unrelated work parallel", () => {
  const plan = makeChiefPlan(
    "给拾光记账先做界面原型，验收后再做程序构建。两项均只读，不发布。",
    projects,
    s,
    "chat",
  )!;
  expect(plan.rows.map((r) => [r.project.id, r.input.botId, r.afterRow])).toEqual([
    ["0", "bot-media", undefined],
    ["0", "bot-release", 0],
  ]);
  expect(plan.rows.every((r) => r.input.text.endsWith("两项均只读，不发布"))).toBe(true);
  const across = makeChiefPlan(
    "给拾光记账做程序构建，验收后再给山海官网做首页巡检，给青禾周报写文案",
    projects,
    s,
  )!;
  expect(across.rows.map((x) => x.afterRow)).toEqual([undefined, 0, undefined]);
  expect(across.rows[1]?.input.text).not.toContain("拾光记账");
  expect(makeChiefPlan("给拾光记账先做界面原型，再做程序构建，不联网。", projects, s)?.issue).toBe(
    "target",
  );
});

const assigned = {
  ...seed.workItems[0]!,
  threadId: "version-a",
  parentItemId: null,
  dutyId: null,
  botId: "bot-media",
  reviewerBotId: "bot-radar",
  projectId: "0",
  status: "running" as const,
  goal: "私有甲",
  workerModel: { instanceId: "a", model: "a" },
  reviewerModel: { instanceId: "b", model: "b" },
} as unknown as ReturnType<typeof sampleOrgSnapshot>["workItems"][number];

it("previews one shared change per unambiguous project without carrying other projects' goals", () => {
  const second = { ...assigned, projectId: "1", id: "b", threadId: "version-b", goal: "私有乙" };
  const active = { ...s, workItems: [assigned, second] };
  const t = "拾光记账和山海官网统一改为浅色";
  const plan = makeChiefPlan(t, projects, active)!;
  expect(plan.rows.map((x) => x.input.amend?.expectedThreadId)).toEqual(["version-a", "version-b"]);
  expect(plan.rows[0]?.input.text).not.toMatch(/私有乙|山海官网/);
  expect(plan.rows[1]?.input.text).not.toMatch(/私有甲|拾光记账/);
  expect(makeChiefPlan("拾光记账改为浅色，山海官网改成深色", projects, active)?.issue).toBe(
    "target",
  );
  expect(makeChiefPlan(t, projects, { ...s, workItems: [assigned, assigned, second] })?.issue).toBe(
    "target",
  );
});

it("uses only the latest accepted project summary when explicitly requested", () => {
  const accepted = {
    ...assigned,
    status: "done" as const,
    resultSummary: "a",
    reviewEvidence: "checked",
    updatedAt: "2026-12-10",
  };
  const other = { ...accepted, projectId: "1", resultSummary: "b", updatedAt: "2026-12-11" };
  const state = { ...s, workItems: [other, accepted] };
  const t = "给拾光记账沿用上次验收的成果做界面设计";
  expect(makeChiefPlan(t, projects, state)?.rows[0]?.reference).toBe(accepted);
  expect(makeChiefPlan(t, projects, s)?.issue).toBe("target");
  expect(
    makeChiefPlan("给拾光记账做界面设计", projects, state)?.rows[0]?.reference,
  ).toBeUndefined();
});

it("keeps short answers in the worker conversation instead of replacing the assignment", () => {
  for (const text of [
    "a",
    "C",
    "1",
    "补充要求：改为蓝色",
    "给青禾周报做构建",
    "c",
    "选 C",
    "按 C 继续",
    "继续",
    "好",
    "谢谢",
    "这个数据哪里来的",
  ]) {
    expect(makeChiefPlan(text, projects, s, undefined, assigned)).toBeNull();
    expect(
      makeChiefPlan(text, projects, { ...s, workItems: [assigned] }, assigned.threadId!),
    ).toBeNull();
  }
});
it("recognizes a repeated amendment even when the first send used the manual dialog", () => {
  const change = "拾光记账改为蓝色";
  const goal = makeChiefPlan(change, projects, { ...s, workItems: [assigned] })!.rows[0]!.input
    .text;
  const previous = { ...assigned, dispatchKey: "dialog-0", goal };
  expect(makeChiefPlan(change, projects, { ...s, workItems: [previous] })?.rows[0]?.existing).toBe(
    previous,
  );
});
