import { expect, it } from "vite-plus/test";
import type { OrgAssignment, OrgWorkItem } from "@t3tools/contracts";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { makeChiefPlan } from "./chiefPlan";
import { automatic, creationBrief, provision, submitRoutine } from "./chiefAutonomy";
const seed = sampleOrgSnapshot();
const snapshot = { ...seed, bots: seed.bots.map((b) => ({ ...b, projectIds: [] })), workItems: [] };
const projects = Array.from({ length: 10 }, (_, i) => ({ id: String(i), title: "应用" + (i + 1) }));
const text = projects
  .map((p, i) => "给" + p.title + "设计" + (i < 5 ? "苹果" : "安卓") + "界面方案")
  .join("，");
const plan = makeChiefPlan(text, projects, snapshot, "main")!;
const route = {
  worker: { model: "a", instanceId: "a" },
  reviewer: { model: "b", instanceId: "b" },
} as unknown as OrgAssignment;
const running = {
  ...seed.workItems[0]!,
  parentItemId: null,
  dutyId: null,
  originThreadId: "main",
  botId: "bot-media",
  reviewerBotId: "bot-radar",
  workerModel: route.worker,
  reviewerModel: route.reviewer,
  status: "running",
} as OrgWorkItem;
it("preflights ten projects and replays partial responses by their original keys", async () => {
  expect(plan.rows).toHaveLength(10);
  const seen = new Map<string, string>();
  const run = () =>
    submitRoutine(
      plan,
      text,
      async () => route,
      async (input) => {
        const id = input.dispatchKey!;
        const prior = seen.get(id);
        if (prior) expect(prior).toBe(input.projectId);
        seen.set(id, input.projectId);
        expect(input.text.includes("苹果")).toBe(Number(input.projectId) < 5);
        expect(input.allowLocalReceipt).toBeUndefined();
        if (!prior && input.projectId === "3") throw new Error("lost reply");
        return running;
      },
      () => true,
    );
  await expect(run()).rejects.toThrow("lost reply");
  expect(await run()).toBe("sent");
  expect(seen.size).toBe(10);
});
it("requires clarification before files, authority changes, external actions and uncertain outcomes", async () => {
  for (const suffix of [
    "发布到网站",
    "请删除文件",
    "登录",
    "付费",
    "先别做",
    "可以吗？",
    "改权限",
    "https://example.org",
    "推送",
    "每天",
    "转账",
    "运行脚本",
  ]) {
    expect(automatic(plan, text + suffix)).toBe(false);
  }
  let writes = 0;
  const result = await submitRoutine(
    plan,
    text,
    async (input) => (input.projectId === "9" ? null : route),
    async () => {
      writes++;
      return running;
    },
    () => true,
  );
  expect(result).toBe("confirm");
  expect(
    await submitRoutine(
      plan,
      text,
      async () => route,
      async () => {
        writes++;
        return running;
      },
      () => false,
    ),
  ).toBe("cancel");
  expect(writes).toBe(0);
});
it("reopens only the three named versions after restart, with no other material", () => {
  const workItems = projects.map((p) => ({
    ...running,
    projectId: p.id,
    id: "work-" + p.id,
    threadId: "t-" + p.id,
    goal: p.title + "界面方案",
  }));
  const changed = "应用2、应用5和应用10统一改为深色界面方案";
  const update = makeChiefPlan(
    changed,
    projects,
    { ...snapshot, workItems: JSON.parse(JSON.stringify(workItems)) },
    "main",
  )!;
  expect(update.rows.map((r) => r.input.amend?.expectedThreadId)).toEqual(["t-1", "t-4", "t-9"]);
  expect(automatic(update, changed)).toBe(true);
  for (const row of update.rows) {
    expect(row.input.text.split("\n").at(-1)).toBe(row.project.title + " 改为深色界面方案");
  }
  const accepted = workItems.map((w) => ({
    ...w,
    status: "done" as const,
    reviewEvidence: "checked",
    evidence: "worker",
    resultSummary: "summary-" + w.id,
  }));
  const follow = makeChiefPlan(
    "继续应用5，写一份文案草稿",
    projects,
    { ...snapshot, workItems: accepted },
    "fresh",
  )!;
  expect(follow.rows[0]?.input.dependsOn).toEqual({ itemId: "work-4", expectedThreadId: "t-4" });
  expect(follow.rows[0]?.reference?.resultSummary).toBe("summary-work-4");
  expect(makeChiefPlan("继续应用5", projects, { ...snapshot, workItems }, "fresh")?.issue).toBe(
    "target",
  );
});
it("accepts explicit project lists only and preflights collisions before creating anything", async () => {
  expect(creationBrief("新建项目：拾光、青禾；设计首页方案")?.names).toEqual(["拾光", "青禾"]);
  for (const s of [
    "讨论新建项目：甲；设计方案",
    "新建项目：甲、甲；设计方案",
    "新建项目：../a；设计方案",
    "新建项目：青禾；发布文案",
    "新建项目：甲；写文案可以吗？",
  ])
    expect(creationBrief(s)).toBeNull();
  const writes: string[] = [];
  const add = async (title: string) => {
    writes.push(title);
    return { title, id: title };
  };
  expect(await provision(["甲", "乙"], [{ id: "1", title: "乙", archived: true }], add)).toBeNull();
  expect(writes).toHaveLength(0);
  const saved = await provision(["甲", "乙"], [], add);
  expect(await provision(["甲", "乙"], saved!, add)).toEqual(saved);
  expect(writes).toEqual(["甲", "乙"]);
});
it("maps counted briefs to individual platform drafts and rejects inconsistent totals", () => {
  const brief = creationBrief(
    "帮我做十款 APP，其中五款采用苹果的设计风格，另外五款采用安卓的设计风格。",
  )!;
  expect(brief.names).toHaveLength(10);
  for (const [i, title] of brief.names.entries()) {
    expect(title.startsWith(i < 5 ? "iOS" : "Android")).toBe(true);
    const next = makeChiefPlan(
      title + " " + brief.goal,
      [{ id: String(i), title }],
      snapshot,
      "main",
    )!;
    expect(next.rows).toHaveLength(1);
    expect(automatic(next, title + " " + brief.goal)).toBe(true);
  }
  expect(creationBrief("做10个APP，5个苹果，4个安卓")).toBeNull();
  expect(creationBrief("帮我做10个APP，5个苹果，5个安卓，发布到官网")).toBeNull();
});
it("resumes a partially delivered amendment after reading the new versions", async () => {
  const workItems = projects.slice(0, 3).map((p) => ({
    ...running,
    projectId: p.id,
    id: "work-" + p.id,
    threadId: "t-" + p.id,
    goal: p.title + "界面方案",
  }));
  const command = "应用1、应用2和应用3统一改为深色界面方案";
  const first = makeChiefPlan(command, projects, { ...snapshot, workItems }, "main")!;
  const refreshed = workItems.map((w, i) =>
    i === 1
      ? w
      : { ...w, goal: first.rows[i]!.input.text, dispatchKey: "chat-" + i, threadId: "new-" + i },
  );
  const retry = makeChiefPlan(command, projects, { ...snapshot, workItems: refreshed }, "main")!;
  const sent: string[] = [];
  expect(
    await submitRoutine(
      retry,
      command,
      async () => route,
      async (input) => {
        sent.push(input.projectId);
        return running;
      },
      () => true,
    ),
  ).toBe("sent");
  expect(sent).toEqual(["1"]);
});
it("never automatically starts an amendment after an interrupted run", () => {
  const paused = {
    ...running,
    goal: "应用1界面方案",
    status: "blocked" as const,
    projectId: "0",
    threadId: "old",
  };
  const change = "应用1改为深色界面方案";
  const plan = makeChiefPlan(change, projects, { ...snapshot, workItems: [paused] }, "main")!;
  expect(automatic(plan, change)).toBe(false);
});

it("checks each planned action even when the intake text looks ordinary", () => {
  for (const action of [
    "发布",
    "上传",
    "外发",
    "发给客户",
    "购买",
    "支付",
    "充值",
    "下单",
    "付费",
    "删除",
    "清空",
    "覆盖",
    "调整权限",
    "部署上线",
    "overwrite",
    "chmod",
    "send",
  ]) {
    const row = plan.rows[0]!;
    expect(
      automatic(
        { ...plan, rows: [{ ...row, input: { ...row.input, text: "整理方案 " + action } }] },
        text,
      ),
    ).toBe(false);
    expect(creationBrief("创建项目：甲；整理方案 " + action)).toBeNull();
  }
});
