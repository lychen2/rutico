import {
  OrgError,
  OrchestratorMcpFailure,
  type OrgDecision,
  type OrgReportRoundInput,
  type OrgRoundStatus,
  type OrgWorkItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as McpScope from "../mcp/McpInvocationContext.ts";
import * as Orchestrator from "../mcp/OrchestratorMcpService.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Ownership from "./OrganizationOwnership.ts";
import * as Prompts from "./OrganizationPrompts.ts";
import * as Store from "./OrganizationStore.ts";
import { currentReview } from "./OrganizationRuntime.ts";

const notAvailable = () =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message: "org_report_round is available only in an organization Bot's active run.",
  });

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const checkInput = (input: OrgReportRoundInput): OrgError | undefined => {
  for (const work of input.started) {
    if (!work.title.trim() || !work.goal.trim()) {
      return new OrgError({
        reason: "invalid",
        message: "Started work requires a title and a goal.",
      });
    }
  }
  for (const decision of input.decisions) {
    const options = new Set(decision.options.map((option) => option.id));
    if (
      !decision.question.trim() ||
      options.size !== decision.options.length ||
      (decision.recommendedOptionId !== undefined && !options.has(decision.recommendedOptionId))
    ) {
      return new OrgError({ reason: "invalid", message: "Invalid decision question or options." });
    }
  }
};

const roundFailure = (error: OrgError) =>
  new OrchestratorMcpFailure({
    code: error.reason === "invalid" ? "invalid_request" : "orchestration_error",
    message: error.message,
  });

export const reportRound = Effect.fn("OrganizationRounds.reportRound")(function* (
  input: OrgReportRoundInput,
) {
  const store = yield* Store.ToolStore;
  if (!store) return yield* notAvailable();
  const delegate = yield* Orchestrator.OrchestratorMcpService;
  const threads = yield* Threads.ThreadManagementService;
  const scope = yield* McpScope.McpInvocationContext;
  const prependRules = yield* Prompts.PrependRules;
  if (!scope.thread || !scope.capabilities.has("orchestration")) return yield* notAvailable();
  const threadId = scope.thread.threadId;
  const state = yield* store.read;
  const owner = yield* Ownership.ownerFrom(state.workItems, threadId, threads);
  if (!owner || owner.awaitingPredecessor || owner.status === "cancelled")
    return yield* notAvailable();
  const records = yield* threads
    .getThreadRecords(threadId, ["runs"])
    .pipe(Effect.mapError(() => notAvailable()));
  const run = Threads.latestActiveRun(records);
  if (!run || run.providerInstanceId !== scope.thread.providerInstanceId) {
    return yield* notAvailable();
  }

  const inputError = checkInput(input);
  if (inputError) return yield* roundFailure(inputError);
  const bot = state.bots.find((candidate) => candidate.id === owner.botId);
  if (!bot) return yield* notAvailable();
  const managed = owner.reviewerBotId !== undefined || owner.reviewForRunId !== undefined;
  // A fresh receipt from the original worker may resume a blocked item. A stale
  // receipt, a review thread and a descendant thread cannot reopen the job.
  const manualResume =
    managed &&
    owner.status === "blocked" &&
    owner.threadId === threadId &&
    run.restartContinuationOfRunId === undefined &&
    !!owner.reviewerBotId &&
    (yield* threads
      .getThreadRecords(threadId, ["messages"], { messageIds: [run.userMessageId] })
      .pipe(
        Effect.map(({ messages }) =>
          messages.some(
            (message) =>
              message.id === run.userMessageId &&
              message.createdBy === "user" &&
              message.scheduledTaskId === undefined &&
              !message.notification &&
              !message.delegatedCompletion,
          ),
        ),
        Effect.orElseSucceed(() => false),
      ));
  const canReport = (item: OrgWorkItem) =>
    ["running", "queued"].includes(item.status) ||
    (item.status === "blocked" &&
      manualResume &&
      !state.rounds.some((row) => row.runId === run.id));
  if (
    managed &&
    (run.restartContinuationOfRunId !== undefined ||
      run.status !== "running" ||
      owner.threadId !== threadId ||
      records.thread.projectId !== owner.projectId ||
      !currentReview(state.workItems, owner) ||
      !canReport(owner))
  ) {
    return yield* notAvailable();
  }
  if (
    managed &&
    (owner.workerModel?.instanceId !== run.providerInstanceId ||
      owner.workerModel?.model !== run.modelSelection.model)
  ) {
    return yield* roundFailure(
      new OrgError({ reason: "invalid", message: "交付模型与指定模型不一致，无法确认本轮回执。" }),
    );
  }
  if (
    owner.reviewerBotId &&
    !owner.reviewForRunId &&
    (input.verdict === "pass" || input.verdict === "return")
  ) {
    return yield* roundFailure(
      new OrgError({
        reason: "invalid",
        message: "本轮是执行任务。请省略 verdict 后重新提交，只有独立复核人可判定通过或退回。",
      }),
    );
  }
  if (managed && input.started.length) {
    return yield* roundFailure(
      new OrgError({
        reason: "invalid",
        message: "该岗位只交付本轮结果。请将 started 留空，需要变更分工时交给用户决定。",
      }),
    );
  }
  if (managed && input.decisions.length > 1) {
    return yield* roundFailure(
      new OrgError({ reason: "invalid", message: "本轮需要用户答复的问题请合并为一项决策。" }),
    );
  }
  if (owner.reviewForRunId && input.decisions.length) {
    return yield* roundFailure(
      new OrgError({
        reason: "invalid",
        message: "复核问题请写入 completed，并将 verdict 设为 return 或 blocked。",
      }),
    );
  }
  const timestamp = yield* now;
  const roundId = `org-round:${run.id}`;
  if (managed) {
    const current = yield* threads
      .getThreadRecords(threadId, ["runs"])
      .pipe(Effect.mapError(() => notAvailable()));
    const active = Threads.latestActiveRun(current);
    if (
      active?.id !== run.id ||
      active.status !== "running" ||
      active.activeAttemptId !== run.activeAttemptId
    )
      return yield* notAvailable();
  }
  const round = yield* store
    .update((latest) => {
      const existing = latest.rounds.find((row) => row.id === roundId);
      if (existing) return [existing, latest];
      const direct = Ownership.ownerInLedger(latest.workItems, threadId);
      // A report can be in flight while a new version supersedes this worker.
      if (
        managed &&
        (!direct ||
          direct.id !== owner.id ||
          !currentReview(latest.workItems, direct) ||
          !canReport(direct))
      ) {
        throw new OrgError({ reason: "invalid", message: "该执行版本已经失效。" });
      }
      const parent = direct ?? {
        ...owner,
        id: `org-work:${threadId}`,
        threadId,
        parentItemId: owner.id,
        title: records.thread.title.slice(0, 2_000),
        source: "bot" as const,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      if (parent.status === "cancelled" || (managed && !canReport(parent))) {
        throw new OrgError({ reason: "invalid", message: "该工作项已停止或正在等待处理。" });
      }
      const started = input.started.map((entry, index): OrgWorkItem => {
        const hint = entry.workerHint?.trim();
        const targets = latest.bots.filter((candidate) =>
          entry.botId
            ? candidate.id === entry.botId
            : candidate.id === hint || candidate.name === hint,
        );
        if ((hint || entry.botId) && targets.length !== 1) {
          throw new OrgError({
            reason: "invalid",
            message: "找不到唯一的执行岗位，请用 botId 指定。",
          });
        }
        const worker = targets[0] ?? bot;
        if (worker.projectIds.length && !worker.projectIds.includes(records.thread.projectId)) {
          throw new OrgError({ reason: "invalid", message: "执行岗位不属于当前项目。" });
        }
        if (
          worker.dailyBudgetUsd !== null &&
          (latest.usage.find((row) => row.botId === worker.id)?.usdToday ?? 0) >=
            worker.dailyBudgetUsd
        ) {
          throw new OrgError({ reason: "budgetExceeded", message: "该岗位今日预算已用完。" });
        }
        return {
          id: `${roundId}:work:${index}`,
          botId: worker.id,
          ...(targets.length && worker.modelSelection
            ? { workerModel: worker.modelSelection }
            : {}),
          title: entry.title,
          goal: entry.goal,
          source: "bot",
          status: "queued",
          dutyId: parent.dutyId,
          parentItemId: parent.id,
          projectId: records.thread.projectId,
          threadId: null,
          workerLabel: targets[0]?.name ?? null,
          acceptance: null,
          resultSummary: null,
          progress: null,
          costUsd: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
      });
      const decisions = input.decisions.map((entry, index): OrgDecision => ({
        ...entry,
        evidence: entry.evidence ?? null,
        recommendedOptionId: entry.recommendedOptionId ?? null,
        id: `${roundId}:decision:${index}`,
        botId: bot.id,
        workItemId: parent.id,
        threadId,
        status: "open",
        answer: null,
        createdAt: timestamp,
      }));
      const round: OrgRoundStatus = {
        id: roundId,
        botId: bot.id,
        threadId,
        runId: run.id,
        completed: input.completed,
        ...(input.evidence?.trim() ? { evidence: input.evidence.trim() } : {}),
        ...(input.verdict ? { verdict: input.verdict } : {}),
        started: started.map((item) => ({ title: item.title, workItemId: item.id })),
        nextWake: input.nextWake ?? null,
        decisionIds: decisions.map((decision) => decision.id),
        costUsd: 0,
        missing: false,
        reportedAt: timestamp,
      };
      const duty = latest.duties.find((candidate) => candidate.threadId === threadId);
      const summary = input.completed.join("；").slice(0, 2_000) || null;
      const isWaiting =
        decisions.length > 0 ||
        latest.decisions.some((row) => row.workItemId === parent.id && row.status === "open");
      const hasChildren =
        started.length > 0 ||
        latest.workItems.some(
          (row) => row.parentItemId === parent.id && !["cancelled", "done"].includes(row.status),
        );
      const updated: OrgWorkItem = {
        ...parent,
        status: isWaiting ? "waiting_user" : managed || hasChildren || duty ? "running" : "done",
        resultSummary: managed ? parent.resultSummary : (summary ?? parent.resultSummary),
        updatedAt: timestamp,
      };
      return [
        round,
        {
          ...latest,
          workItems: [
            ...(direct
              ? latest.workItems.map((item) => (item.id === updated.id ? updated : item))
              : [...latest.workItems, updated]),
            ...started,
          ],
          decisions: [...latest.decisions, ...decisions],
          rounds: [round, ...latest.rounds],
          duties: latest.duties.map((row) =>
            row.id === duty?.id
              ? {
                  ...row,
                  roundCount: row.roundCount + 1,
                  lastRoundSummary: summary,
                  lastRoundAt: timestamp,
                  updatedAt: timestamp,
                }
              : row,
          ),
        },
      ];
    })
    .pipe(Effect.mapError(roundFailure));

  // An interrupted MCP call can replay its run's report and finish any queued delegations.
  for (const itemRef of round.started) {
    const current = yield* store.read;
    const item = current.workItems.find((candidate) => candidate.id === itemRef.workItemId);
    if (!item || item.status !== "queued") continue;
    const worker = current.bots.find((row) => row.id === item.botId);
    if (
      !worker ||
      current.workItems.some((row) => row.id === item.parentItemId && row.status === "cancelled")
    )
      continue;
    const task = Prompts.workPrompt(
      worker,
      "task",
      [item.goal, item.workerLabel ? `执行提示：${item.workerLabel}` : ""]
        .filter(Boolean)
        .join("\n\n"),
    );
    const launched = yield* delegate
      .delegateTask(scope, {
        title: item.title.slice(0, 512),
        ...(item.workerModel
          ? {
              target: {
                providerInstanceId: item.workerModel.instanceId,
                model: item.workerModel.model,
                options: item.workerModel.options ?? [],
              },
            }
          : {}),
        task: yield* prependRules(task),
        clientRequestId: item.id,
        mode: "async",
      })
      .pipe(Effect.option);
    const child = launched._tag === "Some" ? launched.value.childThreadId : null;
    yield* store
      .update((latest) => [
        undefined,
        {
          ...latest,
          workItems: latest.workItems.map((row) =>
            row.id === item.id && row.status === "queued"
              ? {
                  ...row,
                  threadId: child,
                  status: child === null ? "blocked" : "running",
                  resultSummary: child === null ? "无法启动委派子任务。" : null,
                  workerLabel:
                    launched._tag === "Some"
                      ? (launched.value.model ?? row.workerLabel)
                      : row.workerLabel,
                  updatedAt: timestamp,
                }
              : row,
          ),
        },
      ])
      .pipe(Effect.mapError(roundFailure));
  }
  return round;
});
