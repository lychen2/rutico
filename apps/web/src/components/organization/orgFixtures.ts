import type {
  OrgBot,
  OrgDecision,
  OrgDuty,
  OrgRoundStatus,
  OrgSnapshot,
  OrgWorkItem,
} from "@t3tools/contracts";

/**
 * A sample organization shaped like the approved mockups, for tests and screenshots only.
 * Times are relative to `now` so lanes that read "today" stay stable.
 */
export function sampleOrgSnapshot(now = Date.parse("2026-12-03T08:20:00")): OrgSnapshot {
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const tonight = new Date(now);
  tonight.setDate(tonight.getDate() + 1);
  tonight.setHours(1, 0, 0, 0);
  const morning = new Date(now);
  morning.setHours(9, 30, 0, 0);
  const sunday = new Date(now);
  sunday.setDate(sunday.getDate() + ((7 - sunday.getDay()) % 7 || 7));
  sunday.setHours(10, 0, 0, 0);

  const bot = (input: Partial<OrgBot> & Pick<OrgBot, "id" | "name" | "avatar">): OrgBot => ({
    accent: "violet",
    isChief: false,
    role: "",
    soul: "示例准则",
    memory: "示例记忆",
    modelSelection: null,
    authority: "可改代码、本地提交；不发布、不删数据",
    dailyBudgetUsd: null,
    projectIds: ["proj-stardust"],
    createdAt: at(10_000),
    updatedAt: at(10_000),
    ...input,
  });
  const bots: OrgBot[] = [
    bot({
      id: "bot-chief",
      name: "星尘总管家",
      avatar: "星",
      isChief: true,
      role: "统筹全局、拆任务、派岗位 Bot、验收、只在关键处找你",
      modelSelection: { instanceId: "claudeAgent" as never, model: "claude-opus-5-5" },
      dailyBudgetUsd: 5,
    }),
    bot({ id: "bot-release", name: "星尘发版官", avatar: "发", accent: "blue" }),
    bot({ id: "bot-media", name: "自媒体主编", avatar: "媒", accent: "orange" }),
    bot({ id: "bot-radar", name: "巡检与雷达", avatar: "巡", accent: "green" }),
  ];

  const duty = (input: Partial<OrgDuty> & Pick<OrgDuty, "id" | "botId" | "title">): OrgDuty => ({
    goal: `${input.title}（示例目标）`,
    active: true,
    schedule: { type: "fixed_time", timeOfDay: "01:00" },
    threadId: null,
    roundCount: 0,
    lastRoundSummary: null,
    lastRoundAt: null,
    nextWakeAt: null,
    budgetUsdPerRound: null,
    createdAt: at(5_000),
    updatedAt: at(60),
    ...input,
  });
  const duties: OrgDuty[] = [
    duty({
      id: "duty-demo",
      botId: "bot-chief",
      title: "持续整理示例图库",
      goal: "从今天开始，你负责持续整理示例图库",
      threadId: "thread-duty-demo",
      roundCount: 2,
      lastRoundSummary: "修 1 项、提 1 个方向质疑",
      lastRoundAt: at(400),
      nextWakeAt: tonight.toISOString(),
      budgetUsdPerRound: 5,
    }),
    duty({
      id: "duty-github",
      botId: "bot-radar",
      title: "GitHub 晨检",
      schedule: { type: "fixed_time", timeOfDay: "09:30" },
      nextWakeAt: morning.toISOString(),
    }),
    duty({
      id: "duty-radar",
      botId: "bot-media",
      title: "竞品雷达",
      schedule: { type: "interval", everyMs: 7 * 24 * 3_600_000 },
      nextWakeAt: sunday.toISOString(),
    }),
  ];

  const item = (
    input: Partial<OrgWorkItem> & Pick<OrgWorkItem, "id" | "title" | "status">,
  ): OrgWorkItem => ({
    botId: "bot-chief",
    goal: input.title,
    source: "user",
    dutyId: null,
    parentItemId: null,
    projectId: "proj-stardust",
    threadId: null,
    workerLabel: null,
    acceptance: null,
    resultSummary: null,
    progress: null,
    costUsd: 0,
    createdAt: at(300),
    updatedAt: at(30),
    ...input,
  });
  const workItems: OrgWorkItem[] = [
    item({
      id: "wi-jitter",
      title: "样稿标尺跳动",
      status: "running",
      source: "duty",
      dutyId: "duty-demo",
      parentItemId: "wi-duty-round",
      threadId: "thread-jitter",
      workerLabel: "Sonnet 5.5 → 复核 Codex",
      progress: { done: 2, total: 3 },
      updatedAt: at(5),
    }),
    item({
      id: "wi-demo-board",
      title: "样例看板 是否作为正式方向",
      status: "waiting_user",
      source: "bot",
      updatedAt: at(20),
    }),
    item({
      id: "wi-dispatch",
      title: "派发按钮直接执行（第一阶段）",
      status: "running",
      threadId: "thread-dispatch",
      workerLabel: "Codex · Sonnet 界面",
      progress: { done: 1, total: 3 },
      updatedAt: at(10),
    }),
    item({
      id: "wi-dispatch-a",
      title: "派发接口",
      status: "running",
      parentItemId: "wi-dispatch",
      source: "bot",
    }),
    item({
      id: "wi-dispatch-b",
      title: "派发回执",
      status: "queued",
      parentItemId: "wi-dispatch",
      source: "bot",
    }),
    item({
      id: "wi-dispatch-c",
      title: "派发测试",
      status: "queued",
      parentItemId: "wi-dispatch",
      source: "bot",
    }),
    item({
      id: "wi-badges",
      title: "样例列表图标被裁",
      status: "reviewing",
      source: "duty",
      dutyId: "duty-demo",
      parentItemId: "wi-duty-round",
      threadId: "thread-badges",
      workerLabel: "Codex 修 → Sonnet 复核",
      updatedAt: at(4),
    }),
    item({
      id: "wi-badges-done",
      title: "样例列表图标被裁已修复",
      status: "done",
      source: "duty",
      dutyId: "duty-demo",
      workerLabel: "Codex → 复核 Sonnet",
      acceptance: "测试 12/12",
      resultSummary: "测试 12/12 · 分支 demo-review",
      updatedAt: at(40),
    }),
    item({
      id: "wi-commits",
      title: "样例看板 示例改动已提交",
      status: "done",
      resultSummary: "未推送",
      updatedAt: at(90),
    }),
    item({
      id: "wi-gh",
      title: "GitHub 晨检：新增反馈 2 条",
      status: "done",
      botId: "bot-radar",
      source: "duty",
      dutyId: "duty-github",
      resultSummary: "回复草稿待你过目",
      updatedAt: at(120),
    }),
  ];

  const decision = (
    input: Partial<OrgDecision> & Pick<OrgDecision, "id" | "kind" | "question">,
  ): OrgDecision => ({
    botId: "bot-chief",
    workItemId: null,
    threadId: null,
    background: null,
    evidence: null,
    options: [],
    recommendedOptionId: null,
    status: "open",
    answer: null,
    createdAt: at(25),
    ...input,
  });
  const decisions: OrgDecision[] = [
    decision({
      id: "dec-demo-board",
      kind: "decision",
      workItemId: "wi-demo-board",
      threadId: "thread-duty-demo",
      question: "样例看板 要不要作为下一版正式方向？",
      background: "示例看板还需要测试",
      options: [
        { id: "opt-rec", label: "先做完第一阶段，体验一周再定", impact: null },
        { id: "opt-now", label: "现在并入", impact: "选「是」会开始整理移植到正式版，约半天" },
        { id: "opt-no", label: "否", impact: null },
      ],
      recommendedOptionId: "opt-rec",
    }),
    decision({
      id: "dec-chat",
      kind: "challenge",
      question: "首页是否应展示待办清单",
      background: "在首页展示待办清单",
      evidence: "示例用户希望快速查看进度",
      createdAt: at(60),
    }),
    decision({
      id: "dec-swap",
      kind: "help",
      botId: "bot-release",
      question: "示例包准备就绪，请选择安装时间",
      background: "正在运行时无法安装",
      options: [
        { id: "opt-swap-now", label: "现在换包", impact: null },
        { id: "opt-swap-tonight", label: "今晚自动换", impact: null },
      ],
      recommendedOptionId: "opt-swap-now",
    }),
  ];

  const rounds: OrgRoundStatus[] = [
    {
      id: "round-2",
      botId: "bot-chief",
      threadId: "thread-duty-demo",
      runId: null,
      completed: ["确认安装状态；35 个改动分 6 次提交"],
      started: [
        { title: "样例列表图标被裁", workItemId: "wi-badges" },
        { title: "样稿标尺跳动", workItemId: "wi-jitter" },
      ],
      nextWake: "子任务完成后自动叫醒我验收；没完成的写进台账，今晚 01:00 继续",
      decisionIds: ["dec-demo-board"],
      costUsd: 0.82,
      missing: false,
      reportedAt: at(15),
    },
  ];

  return {
    bots,
    duties,
    workItems,
    decisions,
    rounds,
    usage: [
      { botId: "bot-chief", usdToday: 1.4, usdOvernight: 2.1 },
      { botId: "bot-release", usdToday: 0.3, usdOvernight: 0.3 },
      { botId: "bot-radar", usdToday: 3.2, usdOvernight: 0.8 },
    ],
    userUsdToday: 2.1,
    totalBotBudgetUsd: 10,
    generatedAt: new Date(now).toISOString(),
  };
}
