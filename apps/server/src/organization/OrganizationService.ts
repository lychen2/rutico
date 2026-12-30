import {
  orgSensitive,
  CommandId,
  isProviderAvailable,
  MessageId,
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  OrgError,
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskId,
  ThreadId,
  ModelSelection,
  OrgAssignment,
  OrgTaskFiles,
  type OrgAck,
  type OrgAnswerDecisionInput,
  type OrgResultCard,
  type OrgResultCardInput,
  OrgArticleBrief,
  type OrgCancelWorkItemInput,
  type OrgConvertWorkItemInput,
  type OrgDispatchInput,
  type OrgDispatchResult,
  type OrgDuty,
  type OrgDutySchedule,
  type OrgRevokeDutyInput,
  type OrgSetDutyActiveInput,
  type OrgWorkItem,
  type ServerProvider,
} from "@t3tools/contracts";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import * as DateTime from "effect/DateTime";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Projects from "../project/ProjectService.ts";
import * as Providers from "../provider/ProviderInstanceRegistry.ts";
import * as ScheduledTasks from "../scheduledTasks/ScheduledTaskService.ts";
import * as ServerSettings from "../serverSettings.ts";
import { classifyTurnIntent } from "../textGeneration/TurnIntentClassification.ts";
import * as Usage from "../usage/UsageService.ts";
import { articleActions } from "./ArticleActions.ts";
import { articleTitle, beginArticle, local, replaceCard } from "./ArticleRecord.ts";
import * as ServerConfig from "../config.ts";
import { findArticle, resolveOriginal, type ArticleSource } from "./ArticleSource.ts";
import { ChiefArticleAccess, type ChiefDispatch } from "./ChiefArticle.ts";
import { digest } from "./ArticleFiles.ts";
import * as Delivery from "./OrganizationDelivery.ts";
import * as Prompts from "./OrganizationPrompts.ts";
import * as Schema from "effect/Schema";
import { assignmentModels } from "./OrganizationRouting.ts";
import { previewFiles, taskMaterial } from "./OrganizationFiles.ts";
import * as Store from "./OrganizationStore.ts";

const sameAssignment = Schema.toEquivalence(OrgAssignment);
const sameModel = Schema.toEquivalence(ModelSelection);
const sameFiles = Schema.toEquivalence(OrgTaskFiles);
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const SONNET = { instanceId: CLAUDE, model: "claude-sonnet-5-5" } satisfies ModelSelection;
const ack = { ok: true } as const;
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const scheduledId = (dutyId: string) =>
  ScheduledTaskId.make(`${Prompts.ORG_DUTY_TASK_PREFIX}${dutyId}`);
const missing = (what: string) => new OrgError({ reason: "notFound", message: `${what}不存在。` });
const launchFailed = (message: string) => new OrgError({ reason: "launchFailed", message });
const invalid = (message: string) => new OrgError({ reason: "invalid", message });
// Mentions of duties or scheduling in feedback are not permission to start a timer.
export const explicitCadence = (text: string) =>
  /^(?:请(?:帮我)?|帮我|从今天开始)?\s*(?:每天|每晚|每周|每星期|每个?月|每隔?\s*\d+\s*(?:分钟|小时|天|周)|(?:every|daily|weekly|monthly)\b)/i.test(
    text.trim(),
  ) && !/[?？]|不要|取消|停用|关闭|如何|怎么|为什么|\b(?:stop|cancel|disable)\b/i.test(text);

export const launchSummary = (error: { readonly _tag: string; readonly operation?: string }) => {
  const stage = error._tag === "ThreadLaunchError" ? error.operation : undefined;
  const label = stage && /^[a-z-]{1,40}$/.test(stage) ? stage : error._tag;
  return "会话启动失败（" + label.slice(0, 60) + "）。";
};
const closed = (item: OrgWorkItem) => item.status === "done" || item.status === "cancelled";
const monthly = /每个?月|每隔?\s*\d+\s*个?月|\b(?:every (?:\d+ )?months?|monthly)\b/i;
const visualWork = /视觉|动画|配色|排版|原型|审美|视觉设计|\b(?:ui|ux|design|animation)\b/i;
const technicalWork = /代码|重构|修复|单元测试|编译|调研|\b(?:bug|refactor|typecheck|research)\b/i;
const lightweightModel = /haiku|mini|flash|luna|nano|lite|instant/i;

const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const intervalDays = /^(?:天|days?)$/i;
const intervalWeeks = /^(?:周|weeks?)$/i;
const intervalHours = /^(?:小时|hours?)$/i;

export function dutySchedule(text: string): OrgDutySchedule {
  const interval = /(?:每隔?|every)\s*(\d+)\s*(分钟|小时|天|周|minutes?|hours?|days?|weeks?)/i.exec(
    text,
  );
  if (interval) {
    const unit = interval[2]!;
    const minutes = intervalWeeks.test(unit)
      ? 10_080
      : intervalDays.test(unit)
        ? 1_440
        : intervalHours.test(unit)
          ? 60
          : 1;
    const everyMs = Number(interval[1]) * minutes * 60_000;
    if (Number.isSafeInteger(everyMs) && everyMs >= MIN_SCHEDULED_TASK_INTERVAL_MS) {
      return { type: "interval", everyMs };
    }
  }
  const fixed = /(?:^|\D)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)/.exec(text);
  let timeOfDay = "09:00";
  if (fixed) {
    const before = text.slice(0, fixed.index + fixed[0].indexOf(fixed[1]!)).trimEnd();
    const after = text.slice(fixed.index + fixed[0].length).trimStart();
    let hour = Number(fixed[1]);
    if (hour < 12 && (/(?:下午|晚上|中午)$/.test(before) || /^pm\b/i.test(after))) hour += 12;
    if (hour === 12 && (/(?:凌晨|上午|早上)$/.test(before) || /^am\b/i.test(after))) hour = 0;
    timeOfDay = `${String(hour).padStart(2, "0")}:${fixed[2]}`;
  }
  const day = /每(?:周|星期)([日天一二三四五六])/.exec(text)?.[1]?.replace("天", "日");
  const englishDay = /\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(
    text,
  )?.[1];
  const weekday =
    day !== undefined
      ? "日一二三四五六".indexOf(day)
      : englishDay !== undefined
        ? weekdays.indexOf(englishDay.toLowerCase())
        : 1;
  const weekly = englishDay !== undefined || /每(?:周|星期)|\b(?:weekly|every week)\b/i.test(text);
  return { type: "fixed_time", timeOfDay, ...(weekly ? { weekdays: [weekday] } : {}) };
}

export class OrganizationService extends Context.Service<
  OrganizationService,
  {
    readonly previewAssignment: (input: OrgDispatchInput) => Effect.Effect<OrgAssignment, OrgError>;
    readonly dispatch: (input: OrgDispatchInput) => Effect.Effect<OrgDispatchResult, OrgError>;
    readonly chiefArticle: ChiefDispatch;
    readonly resultCard: (input: OrgResultCardInput) => Effect.Effect<OrgResultCard, OrgError>;
    readonly answerDecision: (input: OrgAnswerDecisionInput) => Effect.Effect<OrgAck, OrgError>;
    readonly setDutyActive: (input: OrgSetDutyActiveInput) => Effect.Effect<OrgAck, OrgError>;
    readonly revokeDuty: (input: OrgRevokeDutyInput) => Effect.Effect<OrgAck, OrgError>;
    readonly convertWorkItem: (input: OrgConvertWorkItemInput) => Effect.Effect<OrgAck, OrgError>;
    readonly cancelWorkItem: (input: OrgCancelWorkItemInput) => Effect.Effect<OrgAck, OrgError>;
  }
>()("t3/organization/OrganizationService") {}

const make = Effect.gen(function* () {
  const store = yield* Store.OrganizationStore;
  const launch = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* Threads.ThreadManagementService;
  const projects = yield* Projects.ProjectService;
  const providers = yield* Providers.ProviderInstanceRegistry;
  const tasks = yield* ScheduledTasks.ScheduledTaskService;
  const settings = yield* ServerSettings.ServerSettingsService;
  const usage = yield* Usage.UsageService;
  const fs = yield* FileSystem.FileSystem;
  const prependRules = yield* Prompts.PrependRules;
  const mutations = store.mutations;
  const delivery = yield* Delivery.makeDelivery;

  const updateItem = (id: string, patch: Partial<OrgWorkItem>) =>
    store.update((state) => [
      undefined,
      {
        ...state,
        workItems: state.workItems.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      },
    ]);

  const saveSchedule = Effect.fn("OrganizationService.saveSchedule")(function* (
    item: OrgWorkItem,
    duty: OrgDuty,
    model: ModelSelection,
  ) {
    const threadId = ThreadId.make(duty.threadId ?? item.threadId!);
    const state = yield* store.read;
    const bot = state.bots.find((candidate) => candidate.id === item.botId);
    if (!bot) return yield* missing("Bot");
    const { task } = yield* tasks
      .upsert({
        id: scheduledId(duty.id),
        title: duty.title,
        prompt: Prompts.workPrompt(bot, "duty", duty.goal),
        enabled: duty.active,
        schedule: duty.schedule,
        projectId: ProjectId.make(item.projectId),
        threadId,
        threadMode: "continue",
        workspaceStrategy: { type: "root" },
        modelSelection: { ...SONNET, instanceId: model.instanceId },
        runtimeMode: "approval-required",
        interactionMode: "default",
        createdBy: "system",
        creationSource: "server",
      })
      .pipe(Effect.mapError(() => launchFailed("无法保存长期职责的定时任务。")));
    return { ...duty, nextWakeAt: task.nextRunAt };
  });

  const classify = Effect.fn("OrganizationService.classify")(function* (
    text: string,
    snapshots: readonly ServerProvider[],
  ) {
    if (!explicitCadence(text)) return "task" as const;
    if (!snapshots.length) return "duty" as const;
    const kind = yield* classifyTurnIntent(
      {
        text,
        modelSelection: null,
        intents: [
          "A one-off task with an end state.",
          "A recurring or standing duty that should repeat independently.",
        ],
      },
      snapshots,
      providers,
      usage,
    ).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.timeout("5 seconds"),
      Effect.orElseSucceed(() => null),
    );
    return kind?.intentIndex === 1 ? ("duty" as const) : ("task" as const);
  });

  const getProviders = providers.listInstances.pipe(
    Effect.flatMap((instances) =>
      Effect.forEach(instances, (instance) => instance.snapshot.getSnapshot),
    ),
  );

  const resolveDefaultWorker = (
    snapshots: readonly ServerProvider[],
    at = Date.now(),
  ): ModelSelection => {
    const claude = snapshots.find(
      (provider) => provider.instanceId === CLAUDE && isProviderAvailable(provider),
    );
    if (claude) return { ...SONNET, instanceId: claude.instanceId };
    const claudeByDriver = snapshots.find(
      (provider) => provider.driver === "claudeAgent" && isProviderAvailable(provider),
    );
    if (claudeByDriver) return { ...SONNET, instanceId: claudeByDriver.instanceId };
    const available = snapshots.flatMap((provider) =>
      provider.enabled && provider.status === "ready" && isProviderAvailable(provider)
        ? provider.models
            .filter((model) => !model.isLegacy && !exhaustedUsageWindow(provider, at, model.slug))
            .map((model) => ({
              driver: provider.driver,
              instanceId: provider.instanceId,
              model: model.slug,
            }))
        : [],
    );
    const preferredDriverOrder = ["codex", "antigravity", "omp", "pi", "grok"];
    for (const driver of preferredDriverOrder) {
      const match =
        available.find((c) => c.driver === driver && !lightweightModel.test(c.model)) ??
        available.find((c) => c.driver === driver);
      if (match) return { instanceId: match.instanceId, model: match.model };
    }
    const first = available[0];
    return first
      ? { instanceId: first.instanceId, model: first.model }
      : { ...SONNET, instanceId: CLAUDE };
  };
  const resolveSonnet = resolveDefaultWorker;

  const buildDuty = (item: OrgWorkItem, id: string, timestamp: string): OrgDuty => ({
    id,
    botId: item.botId,
    title: item.title,
    goal: item.goal,
    active: true,
    schedule: dutySchedule(item.goal),
    threadId: item.threadId,
    roundCount: 0,
    lastRoundSummary: null,
    lastRoundAt: null,
    nextWakeAt: null,
    budgetUsdPerRound: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  const projectProviders = (projectId: ProjectId) =>
    getProviders.pipe(
      Effect.flatMap((snapshots) =>
        Effect.filter(snapshots, (provider) =>
          threads.isProviderInstanceEnabledForProject({
            projectId,
            instanceId: provider.instanceId,
          }),
        ),
      ),
    );

  // Preview is read-only. A confirmed assignment must still match the project catalog,
  // pins and budget when dispatched. Existing callers without a preview retain their route.
  const previewAssignment = Effect.fn("OrganizationService.previewAssignment")(function* (
    input: OrgDispatchInput,
  ) {
    const state = yield* store.read;
    const bot = state.bots.find((b) => b.id === input.botId);
    const review = state.bots.find((b) => b.id === input.reviewerBotId);
    const previous = input.amend
      ? state.workItems.find((w) => w.id === input.amend?.itemId)
      : undefined;
    if (
      !bot ||
      !review ||
      bot.id === review.id ||
      input.kind !== "task" ||
      !input.text.trim() ||
      (input.amend &&
        (!previous ||
          previous.threadId !== input.amend.expectedThreadId ||
          previous.projectId !== input.projectId ||
          previous.botId !== bot.id ||
          previous.reviewerBotId !== review.id ||
          closed(previous)))
    )
      return yield* invalid("请核对任务和岗位。");
    const projectId = ProjectId.make(input.projectId);
    const project = yield* projects
      .getById(projectId)
      .pipe(Effect.mapError(() => launchFailed("无法读取项目。")));
    if (Option.isNone(project)) return yield* missing("项目");
    const config = yield* settings.getSettings.pipe(
      Effect.mapError(() => launchFailed("无法读取模型设置。")),
    );
    const models = assignmentModels(
      input.text.trim(),
      yield* projectProviders(projectId),
      DateTime.toEpochMillis(yield* DateTime.now),
      project.value.defaultModelSelection ?? config.defaultModelSelection,
      previous?.workerModel ?? input.modelSelection ?? bot.modelSelection,
      previous?.reviewerModel ?? input.reviewerModel ?? review.modelSelection,
      !!input.article,
    );
    if (
      !models ||
      !(yield* delivery.available(bot.id, projectId, models.worker)) ||
      !(yield* delivery.available(review.id, projectId, models.reviewer))
    )
      return yield* invalid(
        input.article && !models && !input.modelSelection && !bot.modelSelection
          ? "暂时没有可用的封面制作助手，请启用能生图的模型并检查复核岗位的额度。"
          : "请检查岗位、指定模型或可用额度。",
      );
    const files = previous
      ? undefined
      : yield* previewFiles(input.text.trim(), project.value.workspaceRoot);
    return files ? { ...models, files } : models;
  });

  const dispatch = Effect.fn("OrganizationService.dispatch")(function* (
    input: OrgDispatchInput,
    source?: ArticleSource,
    originRunId?: string,
  ): Effect.fn.Return<OrgDispatchResult, OrgError> {
    const goal = input.text.trim();
    if (!goal) return yield* invalid("请输入派发目标。");
    const state = yield* store.read;
    const previous = input.amend
      ? state.workItems.find((w) => w.id === input.amend?.itemId)
      : undefined;
    if (
      previous?.resultVersion ||
      (input.article &&
        (input.amend ||
          input.dependsOn ||
          input.kind !== "task" ||
          !input.reviewerBotId ||
          orgSensitive(goal, input.acceptance)))
    )
      return yield* invalid("结果卡仅支持独立复核的本地单次任务，修改请用「改一下」。");
    const confirmed = input.assignment;
    if (
      (orgSensitive(goal, previous?.acceptance ?? input.acceptance) ||
        (previous && orgSensitive(previous.goal))) &&
      (!input.confirmedSensitive ||
        !confirmed ||
        !input.dispatchKey ||
        input.dispatchKey.startsWith("chat-"))
    )
      return yield* invalid("重要操作需要人工确认派单，执行前还需单独授权。");
    if (confirmed && !input.dispatchKey) return yield* invalid("请先确认本次派单。");
    if (input.allowLocalReceipt && !input.dispatchKey)
      return yield* invalid("请先确认本次任务的回执权限。");
    if (input.dispatchKey) {
      const existing = state.workItems.find((w) => w.dispatchKey === input.dispatchKey);
      if (existing) {
        if (
          !existing.threadId ||
          existing.goal !== goal ||
          !!input.article !== !!existing.resultVersion ||
          (input.article &&
            !state.articles?.some(
              (c) =>
                c.id === existing.id &&
                Schema.toEquivalence(OrgArticleBrief)(c.brief, input.article!),
            )) ||
          existing.dependsOn?.itemId !== (input.dependsOn ?? previous?.dependsOn)?.itemId ||
          existing.dependsOn?.expectedThreadId !==
            (input.dependsOn ?? previous?.dependsOn)?.expectedThreadId ||
          existing.projectId !== input.projectId ||
          existing.botId !== input.botId ||
          existing.reviewerBotId !== input.reviewerBotId ||
          !!existing.taskFiles !== !!confirmed?.files ||
          (confirmed?.files &&
            existing.taskFiles &&
            !sameFiles(confirmed.files, existing.taskFiles)) ||
          (confirmed &&
            (!existing.workerModel ||
              !existing.reviewerModel ||
              !sameModel(confirmed.worker, existing.workerModel) ||
              !sameModel(confirmed.reviewer, existing.reviewerModel))) ||
          !!existing.allowLocalReceipt !== !!input.allowLocalReceipt ||
          existing.originThreadId !== (input.originThreadId ?? previous?.originThreadId) ||
          (input.amend && input.amend.itemId !== existing.id)
        )
          return yield* invalid("交办记录与本次要求不一致，请刷新。");
        return {
          workItem: existing,
          threadId: existing.threadId,
          duty: null,
          interpretedKind: "task" as const,
          modelLabel: existing.workerLabel ?? "",
        };
      }
      if (
        state.workItems.some((w) =>
          w.priorVersions?.some((v) => v.dispatchKey === input.dispatchKey),
        )
      )
        return yield* invalid("此交办已被新版本替代。");
    }
    if (input.dependsOn) {
      const prior = state.workItems.find((w) => w.id === input.dependsOn?.itemId);
      if (
        !confirmed ||
        !input.dispatchKey ||
        input.amend ||
        !prior?.threadId ||
        prior.resultVersion !== undefined ||
        prior.threadId !== input.dependsOn.expectedThreadId ||
        prior.parentItemId ||
        prior.dutyId ||
        !prior.reviewerBotId ||
        prior.status === "cancelled" ||
        prior.status === "blocked"
      ) {
        return yield* invalid("前一项已变化或不可用，请重新确认分工。");
      }
    }
    if (
      (input.dispatchKey || input.originThreadId || input.amend) &&
      (input.kind !== "task" || !input.reviewerBotId)
    )
      return yield* invalid("需要有独立复核的单次任务。");
    if (
      input.amend &&
      (!previous?.threadId ||
        closed(previous) ||
        previous.awaitingPredecessor ||
        previous.parentItemId !== null ||
        !previous.reviewerBotId ||
        !previous.workerModel ||
        !previous.reviewerModel ||
        previous.threadId !== input.amend.expectedThreadId ||
        previous.projectId !== input.projectId ||
        previous.botId !== input.botId ||
        previous.reviewerBotId !== input.reviewerBotId ||
        (previous.originThreadId &&
          input.originThreadId &&
          previous.originThreadId !== input.originThreadId))
    )
      return yield* invalid("任务已变更，请刷新后重新核对。");
    if (input.originThreadId) {
      const origin = yield* threads
        .getThreadShell(ThreadId.make(input.originThreadId))
        .pipe(Effect.mapError(() => launchFailed("无法核对交办会话。")));
      if (!origin || origin.archivedAt || origin.deletedAt) return yield* missing("交办会话");
    }
    const bot = state.bots.find((candidate) => candidate.id === input.botId);
    if (!bot) return yield* missing("Bot");
    const spentToday = state.usage.find((entry) => entry.botId === bot.id)?.usdToday ?? 0;
    if (bot.dailyBudgetUsd !== null && bot.dailyBudgetUsd <= spentToday) {
      return yield* new OrgError({
        reason: "budgetExceeded",
        message: "该 Bot 的每日预算已用完。",
      });
    }

    const projectId = ProjectId.make(input.projectId);
    const project = yield* projects
      .getById(projectId)
      .pipe(Effect.mapError(() => launchFailed("无法读取目标项目。")));
    if (Option.isNone(project)) return yield* missing("项目");

    const snapshots = yield* projectProviders(projectId);
    const reviewer = state.bots.find((candidate) => candidate.id === input.reviewerBotId);
    if (input.reviewerBotId && !reviewer) return yield* missing("复核岗位");
    if (!reviewer && (input.acceptance !== undefined || input.reviewerModel))
      return yield* invalid("请指定复核岗位。");
    if (
      reviewer &&
      (reviewer.id === bot.id || input.kind === "duty" || !input.acceptance?.trim())
    ) {
      return yield* invalid("需选择不同的执行与复核岗位，并填写单次任务的验收要求。");
    }
    const kind = reviewer ? "task" : (input.kind ?? (yield* classify(goal, snapshots)));
    if (kind === "duty" && monthly.test(goal)) {
      return yield* invalid("当前支持每天、每周或固定间隔。请为这项职责指定支持的频率。");
    }
    if (confirmed) {
      const current = yield* previewAssignment(input);
      const { files: _files, ...withoutFiles } = current;
      if (!sameAssignment(confirmed, confirmed.files ? current : withoutFiles))
        return yield* invalid("分工或资料范围已变，请重新确认。");
    }
    const sonnet = resolveSonnet(snapshots);
    const at = DateTime.toEpochMillis(yield* DateTime.now);
    const choices = snapshots
      .filter(
        (provider) =>
          provider.enabled && provider.status === "ready" && isProviderAvailable(provider),
      )
      .flatMap((provider) =>
        provider.models
          .filter((model) => !model.isLegacy && !exhaustedUsageWindow(provider, at, model.slug))
          .map((model) => ({
            instanceId: provider.instanceId,
            model: model.slug,
            driver: provider.driver,
          })),
      );
    const config = yield* settings.getSettings.pipe(
      Effect.mapError(() => launchFailed("无法读取模型设置。")),
    );
    const defaults = [project.value.defaultModelSelection, config.defaultModelSelection, sonnet];
    const configured = defaults.find(
      (candidate) =>
        candidate &&
        choices.some(
          (available) =>
            available.instanceId === candidate.instanceId && available.model === candidate.model,
        ),
    );
    const fallbackFamily = (drivers: readonly string[]) => {
      for (const driver of drivers) {
        const match =
          choices.find((c) => c.driver === driver && !lightweightModel.test(c.model)) ??
          choices.find((c) => c.driver === driver);
        if (match) return match;
      }
      return undefined;
    };
    const defaultTaskModel = visualWork.test(goal)
      ? (choices.find(({ driver, model }) => driver === "claudeAgent" && /sonnet/.test(model)) ??
        fallbackFamily(["antigravity", "omp", "pi"]))
      : technicalWork.test(goal)
        ? (choices.find(
            ({ driver, model }) => driver === "codex" && !lightweightModel.test(model),
          ) ?? fallbackFamily(["omp", "antigravity", "pi"]))
        : goal.length <= 40
          ? choices.find(({ model }) => lightweightModel.test(model))
          : undefined;
    const automatic =
      kind === "duty"
        ? (configured ??
          fallbackFamily(["claudeAgent", "codex", "antigravity", "omp", "pi", "grok"]) ??
          choices[0] ??
          sonnet)
        : (defaultTaskModel ?? configured ?? choices[0] ?? null);
    const pinnedDefault = project.value.defaultModelSelection ?? config.defaultModelSelection;
    const articleRoute = input.article && !confirmed ? yield* previewAssignment(input) : undefined;
    const model =
      confirmed?.worker ??
      articleRoute?.worker ??
      previous?.workerModel ??
      input.modelSelection ??
      bot.modelSelection ??
      (reviewer ? (pinnedDefault ?? automatic) : automatic);
    if (model === null) return yield* invalid("当前项目没有可自动选择的模型。");
    const reviewerModel =
      confirmed?.reviewer ??
      articleRoute?.reviewer ??
      previous?.reviewerModel ??
      input.reviewerModel ??
      reviewer?.modelSelection ??
      pinnedDefault ??
      model;
    if (
      reviewer &&
      (!(yield* delivery.available(bot.id, projectId, model)) ||
        !(yield* delivery.available(reviewer.id, projectId, reviewerModel)))
    ) {
      return yield* invalid("执行或复核岗位的项目、指定模型或额度不可用，未切换账号。");
    }
    const attemptId = yield* randomUuidV4;
    const id = previous?.id ?? attemptId;
    const threadId = ThreadId.make(`org-${attemptId}`);
    const timestamp = yield* now;
    // Keep the task's identity across revisions. Old clients used the last line
    // of the amendment (sometimes a single option letter) as its title.
    const title = input.article
      ? articleTitle(input.article.title)
      : (previous?.priorVersions?.[0]?.goal ?? previous?.goal ?? goal)
          .split(/\r?\n/, 1)[0]!
          .slice(0, 100);
    const dutyId = kind === "duty" ? id : null;
    const history = previous?.threadId
      ? [
          ...(previous.priorVersions ?? []),
          {
            goal: previous.goal,
            ...(previous.resultSummary ? { resultSummary: previous.resultSummary } : {}),
            ...(previous.reviewSummary ? { reviewSummary: previous.reviewSummary } : {}),
            threadId: previous.threadId,
            changedAt: timestamp,
            ...(previous.reviewThreadId ? { reviewThreadId: previous.reviewThreadId } : {}),
            ...(previous.dispatchKey ? { dispatchKey: previous.dispatchKey } : {}),
            ...(previous.evidence ? { evidence: previous.evidence } : {}),
            ...(previous.reviewEvidence ? { reviewEvidence: previous.reviewEvidence } : {}),
          },
        ]
      : undefined;
    const originThreadId = previous?.originThreadId ?? input.originThreadId;
    const article = input.article
      ? yield* local(() => beginArticle(project.value.workspaceRoot, id, input.article!, source))
      : undefined;
    const item: OrgWorkItem = {
      ...(article ? { resultVersion: 1 } : {}),
      id,
      ...(history ? { priorVersions: history } : {}),
      ...(input.dependsOn
        ? { dependsOn: input.dependsOn, awaitingPredecessor: true }
        : previous?.dependsOn
          ? {
              dependsOn: previous.dependsOn,
              ...(previous.acceptedSummary ? { acceptedSummary: previous.acceptedSummary } : {}),
            }
          : {}),
      ...(confirmed?.files ? { taskFiles: confirmed.files } : {}),
      ...(input.allowLocalReceipt ? { allowLocalReceipt: true } : {}),
      ...(originThreadId ? { originThreadId } : {}),
      ...(originRunId ? { originRunId } : {}),
      ...(input.dispatchKey ? { dispatchKey: input.dispatchKey } : {}),
      botId: bot.id,
      title,
      goal,
      source: "user",
      status: "queued",
      projectId,
      threadId,
      dutyId,
      parentItemId: null,
      workerLabel: model.model,
      acceptance: previous?.acceptance ?? input.acceptance?.trim() ?? null,
      ...(reviewer
        ? { reviewerBotId: reviewer.id, workerModel: model, reviewerModel, revisionCount: 0 }
        : {}),
      resultSummary: null,
      progress: null,
      costUsd: previous?.costUsd ?? 0,
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const candidate = dutyId === null ? null : buildDuty(item, dutyId, timestamp);
    const material =
      item.taskFiles && !item.awaitingPredecessor
        ? yield* taskMaterial(goal, project.value.workspaceRoot, item.taskFiles, "worker")
        : "";
    const prompt = yield* prependRules(
      Prompts.workPrompt(
        bot,
        kind,
        goal,
        reviewer
          ? [Prompts.deliveryInstructions(item, state.bots), material].filter(Boolean).join("\n\n")
          : undefined,
      ),
    );
    // A replacement and its obsolete decisions change in a single SQLite write.
    // Completion, cancellation, and dispatch share the store's mutation permit.
    yield* store.update((latest) => {
      if (!previous)
        return [
          undefined,
          {
            ...latest,
            ...(article ? { articles: replaceCard(latest.articles, article) } : {}),
            workItems: [...latest.workItems, item],
            duties: candidate ? [...latest.duties, { ...candidate, active: false }] : latest.duties,
          },
        ];
      const current = latest.workItems.find((w) => w.id === previous.id);
      if (!current || closed(current) || current.threadId !== previous.threadId)
        throw invalid("任务版本已变化。");
      return [
        undefined,
        {
          ...latest,
          workItems: latest.workItems.map((w) =>
            w.id === id
              ? item
              : w.parentItemId === id && w.reviewForRunId && !closed(w)
                ? { ...w, status: "cancelled" as const, updatedAt: timestamp }
                : w,
          ),
          decisions: latest.decisions.map((d) =>
            d.status === "open" && d.workItemId === id ? { ...d, status: "dismissed" as const } : d,
          ),
        },
      ];
    });
    if (item.awaitingPredecessor || previous) yield* delivery.releaseReady();
    if (item.awaitingPredecessor) {
      const saved = (yield* store.read).workItems.find((w) => w.id === id)!;
      return {
        workItem: saved,
        duty: null,
        threadId,
        interpretedKind: "task" as const,
        modelLabel: model.model,
      };
    }
    if (previous) {
      const obsolete =
        previous.status === "reviewing" ? previous.reviewThreadId : previous.threadId;
      if (obsolete && previous.status !== "blocked") {
        const oldId = ThreadId.make(obsolete);
        const stopped = yield* threads.getThreadRecords(oldId, ["runs"]).pipe(
          Effect.flatMap((records) =>
            Effect.forEach(
              records.runs.filter(
                (run) => !["completed", "failed", "interrupted", "cancelled"].includes(run.status),
              ),
              (run) =>
                threads.interruptThread({
                  projectId,
                  threadId: oldId,
                  runId: run.id,
                  commandId: CommandId.make("org-replace:" + attemptId + ":" + run.id),
                }),
            ),
          ),
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        );
        if (!stopped) {
          yield* delivery.block(item, "最新要求已保存，旧会话未确认停止，暂不启动新版。");
          return yield* launchFailed("请先核对旧会话状态。");
        }
      }
    }
    yield* launch
      .launch({
        commandId: CommandId.make(`org-dispatch:${attemptId}`),
        threadId,
        projectId,
        title,
        modelSelection: model,
        runtimeMode: "approval-required",
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: { text: prompt, attachments: [] },
        createdBy: "user",
        creationSource: "server",
      })
      .pipe(
        Effect.catch((error) => {
          const summary = launchSummary(error);
          return updateItem(id, { status: "blocked", resultSummary: summary }).pipe(
            Effect.andThen(Effect.fail(launchFailed(summary))),
          );
        }),
      );
    yield* store.update((latest) => [
      undefined,
      {
        ...latest,
        workItems: latest.workItems.map((work) =>
          work.id === id && work.status === "queued" ? { ...work, status: "running" } : work,
        ),
      },
    ]);

    let duty: OrgDuty | null = null;
    if (candidate) {
      duty = yield* saveSchedule(item, candidate, sonnet).pipe(
        Effect.orElseSucceed(() => ({
          ...candidate,
          active: false,
          lastRoundSummary: "定时任务创建失败，可重新启用职责。",
        })),
      );
      const saved = duty;
      yield* store.update((latest) => [
        undefined,
        {
          ...latest,
          duties: latest.duties.map((row) =>
            row.id === saved.id
              ? {
                  ...row,
                  active: saved.active,
                  nextWakeAt: saved.nextWakeAt,
                  lastRoundSummary: row.lastRoundSummary ?? saved.lastRoundSummary,
                }
              : row,
          ),
        },
      ]);
    }
    const latest = yield* store.read;
    return {
      workItem: latest.workItems.find((work) => work.id === id)!,
      duty: latest.duties.find((row) => row.id === dutyId) ?? null,
      threadId,
      interpretedKind: kind,
      modelLabel: model.model,
    };
  }, mutations.withPermit);

  const setDutyActive = Effect.fn("OrganizationService.setDutyActive")(function* (
    input: OrgSetDutyActiveInput,
  ) {
    const state = yield* store.read;
    const duty = state.duties.find((candidate) => candidate.id === input.dutyId);
    if (!duty) return yield* missing("职责");
    const item = state.workItems.find(
      (candidate) => candidate.dutyId === duty.id && candidate.threadId === duty.threadId,
    );
    if (!item?.threadId) return yield* missing("职责会话");
    const next = input.active
      ? yield* saveSchedule(item, { ...duty, active: true }, resolveSonnet(yield* getProviders))
      : yield* tasks.setEnabled({ id: scheduledId(duty.id), enabled: false }).pipe(
          Effect.map(() => ({ ...duty, active: false, nextWakeAt: null })),
          Effect.mapError(() => launchFailed("无法暂停职责。")),
        );
    yield* store.update((latest) => [
      undefined,
      {
        ...latest,
        duties: latest.duties.map((candidate) =>
          candidate.id === duty.id
            ? { ...candidate, active: next.active, nextWakeAt: next.nextWakeAt }
            : candidate,
        ),
      },
    ]);
    return ack;
  }, mutations.withPermit);

  const removeDuty = Effect.fn("OrganizationService.removeDuty")(function* (id: string) {
    const { tasks: scheduled } = yield* tasks
      .list()
      .pipe(Effect.mapError(() => launchFailed("无法读取职责的定时任务。")));
    const taskId = scheduledId(id);
    if (scheduled.some((task) => task.id === taskId)) {
      yield* tasks
        .delete({ id: taskId })
        .pipe(Effect.mapError(() => launchFailed("无法撤销职责的定时任务。")));
    }
  });

  const revokeDuty = Effect.fn("OrganizationService.revokeDuty")(function* (
    input: OrgRevokeDutyInput,
  ) {
    const state = yield* store.read;
    if (!state.duties.some((duty) => duty.id === input.dutyId)) return yield* missing("职责");
    yield* removeDuty(input.dutyId);
    const timestamp = yield* now;
    yield* store.update((latest) => [
      ack,
      {
        ...latest,
        duties: latest.duties.filter((duty) => duty.id !== input.dutyId),
        workItems: latest.workItems.map((item) =>
          item.dutyId !== input.dutyId
            ? item
            : {
                ...item,
                dutyId: null,
                status: item.parentItemId === null && !closed(item) ? "cancelled" : item.status,
                updatedAt: timestamp,
              },
        ),
      },
    ]);
    return ack;
  }, mutations.withPermit);

  const convertWorkItem = Effect.fn("OrganizationService.convertWorkItem")(function* (
    input: OrgConvertWorkItemInput,
  ) {
    const state = yield* store.read;
    const item = state.workItems.find((candidate) => candidate.id === input.workItemId);
    if (!item?.threadId) return yield* missing("工作项会话");
    if (Delivery.managed(item) || item.parentItemId !== null || item.status === "cancelled")
      return yield* invalid("该工作项无法转换类型。");
    if ((item.dutyId === null) === (input.kind === "task")) return ack;
    if (input.kind === "duty" && monthly.test(item.goal)) {
      return yield* invalid("当前支持每天、每周或固定间隔。请为这项职责指定支持的频率。");
    }
    const timestamp = yield* now;
    const duty =
      input.kind === "duty"
        ? yield* saveSchedule(
            item,
            buildDuty(item, item.id, timestamp),
            resolveSonnet(yield* getProviders),
          )
        : null;
    if (duty === null && item.dutyId !== null) yield* removeDuty(item.dutyId);
    return yield* store.update((latest) => [
      ack,
      {
        ...latest,
        duties: duty
          ? [...latest.duties, duty]
          : latest.duties.filter((row) => row.id !== item.dutyId),
        workItems: latest.workItems.map((row) =>
          row.id === item.id
            ? { ...row, dutyId: duty?.id ?? null, updatedAt: timestamp }
            : item.dutyId !== null && row.dutyId === item.dutyId
              ? { ...row, dutyId: null }
              : row,
        ),
      },
    ]);
  }, mutations.withPermit);

  const cancelWorkItem = Effect.fn("OrganizationService.cancelWorkItem")(function* (
    input: OrgCancelWorkItemInput,
  ) {
    const state = yield* store.read;
    const requested = state.workItems.find((candidate) => candidate.id === input.workItemId);
    if (!requested) return yield* missing("工作项");
    if (requested.status === "cancelled" || (Delivery.managed(requested) && closed(requested)))
      return ack;
    const item = requested.reviewForRunId
      ? state.workItems.find(
          (row) => row.id === requested.parentItemId && row.reviewThreadId === requested.threadId,
        )
      : requested;
    if (!item || (closed(item) && Delivery.managed(item))) return ack;
    const target =
      item.status === "reviewing" && item.reviewerBotId
        ? state.workItems.find(
            (row) => row.parentItemId === item.id && row.threadId === item.reviewThreadId,
          )
        : item;
    if (item.dutyId !== null && item.parentItemId === null) yield* removeDuty(item.dutyId);
    if (
      target?.threadId &&
      !target.awaitingPredecessor &&
      !closed(target) &&
      target.status !== "blocked" &&
      !(Delivery.managed(target) && target.status === "waiting_user")
    ) {
      const queued = Delivery.managed(target)
        ? yield* threads.getThreadRecords(ThreadId.make(target.threadId), ["runs"]).pipe(
            Effect.map((records) =>
              records.runs.find(
                (run) => run.status === "queued" && run.userMessageId.startsWith("org-"),
              ),
            ),
            Effect.mapError(() => launchFailed("无法确认工作项是否仍在执行，请稍后再试。")),
          )
        : undefined;
      yield* threads
        .interruptThread({
          projectId: ProjectId.make(target.projectId),
          threadId: ThreadId.make(target.threadId),
          commandId: CommandId.make(`org-cancel:${target.id}`),
          ...(queued ? { runId: queued.id } : {}),
        })
        .pipe(Effect.mapError(() => launchFailed("无法停止工作项的会话。")));
    }
    const timestamp = yield* now;
    yield* store.update((latest) => [
      ack,
      {
        ...latest,
        duties:
          item.parentItemId === null
            ? latest.duties.filter((duty) => duty.id !== item.dutyId)
            : latest.duties,
        workItems: latest.workItems.map((row) =>
          row.id === item.id || (row.reviewForRunId && row.parentItemId === item.id && !closed(row))
            ? { ...row, dutyId: null, status: "cancelled", updatedAt: timestamp }
            : item.parentItemId === null && item.dutyId !== null && row.dutyId === item.dutyId
              ? { ...row, dutyId: null }
              : row,
        ),
        decisions: latest.decisions.map((decision) =>
          decision.workItemId === item.id && decision.status === "open"
            ? { ...decision, status: "dismissed" }
            : decision,
        ),
      },
    ]);
    yield* delivery.releaseReady();
    return ack;
  }, mutations.withPermit);

  const answerDecision = Effect.fn("OrganizationService.answerDecision")(function* (
    input: OrgAnswerDecisionInput,
  ) {
    const state = yield* store.read;
    const decision = state.decisions.find((candidate) => candidate.id === input.decisionId);
    if (!decision?.threadId) return yield* missing("决策会话");
    if (
      decision.id.startsWith("org-accept:") &&
      state.workItems.some((w) => w.id === decision.workItemId && w.resultVersion)
    )
      return yield* invalid("请在结果卡中核对版本后操作。");
    if (decision.status === "answered") return ack;
    if (decision.status !== "open") return yield* invalid("该决策已经关闭。");
    const option = decision.options.find((candidate) => candidate.id === input.optionId);
    if (input.optionId !== null && option === undefined) return yield* invalid("该选项不可用。");
    if (decision.id.startsWith("org-accept:")) {
      yield* delivery.answer(decision, input);
      if (input.optionId === "accept") yield* delivery.releaseReady();
      return ack;
    }
    const assigned = state.workItems.find(
      (row) => row.id === decision.workItemId && row.reviewerBotId,
    );
    if (
      assigned &&
      (!assigned.workerModel ||
        !(yield* delivery.available(assigned.botId, assigned.projectId, assigned.workerModel)))
    ) {
      return yield* invalid("原执行岗位或模型暂不可用，未切换账号。");
    }
    const reply = [option?.label, input.text?.trim()].filter(Boolean).join("\n");
    if (!reply) return yield* invalid("请选择选项或填写回答。");
    const threadId = ThreadId.make(decision.threadId);
    const thread = yield* threads
      .getThreadShell(threadId)
      .pipe(Effect.mapError(() => launchFailed("无法读取决策会话。")));
    if (!thread) return yield* missing("决策会话");

    yield* threads
      .sendToThread({
        commandId: CommandId.make(`org-answer:${decision.id}`),
        messageId: MessageId.make(`org-answer:${decision.id}`),
        projectId: thread.projectId,
        threadId,
        ...(assigned?.workerModel ? { modelSelection: assigned.workerModel } : {}),
        text: yield* prependRules(
          `决策回复\n\n问题：${decision.question}\n回答：${reply}\n\n${assigned ? Prompts.deliveryInstructions(assigned, state.bots) + "\n\n" : ""}${Prompts.reportReminder}`,
        ),
        attachments: [],
        mode: "queue",
        createdBy: "user",
        creationSource: "server",
      })
      .pipe(Effect.mapError(() => launchFailed("无法把决策回复发回 Bot 会话。")));

    const at = yield* now;
    return yield* store.update((latest) => [
      ack,
      {
        ...latest,
        decisions: latest.decisions.map((row) =>
          row.id === decision.id
            ? {
                ...row,
                status: "answered",
                answer: { optionId: input.optionId, text: input.text, at },
              }
            : row,
        ),
        workItems: latest.workItems.map((item) =>
          item.id === decision.workItemId &&
          item.status === "waiting_user" &&
          !latest.decisions.some(
            (other) =>
              other.id !== decision.id && other.workItemId === item.id && other.status === "open",
          )
            ? { ...item, status: "running", updatedAt: at }
            : item,
        ),
      },
    ]);
  }, mutations.withPermit);

  const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const chiefArticle: ChiefDispatch = Effect.fn("OrganizationService.chiefArticle")(
    function* (locator, message, thread, run) {
      const project = yield* projects
        .getById(thread.projectId)
        .pipe(Effect.mapError(() => invalid("无法读取项目。")));
      if (Option.isNone(project) || project.value.archivedAt || project.value.deletedAt)
        return yield* missing("项目");
      const original = yield* local(() =>
        locator.kind === "title"
          ? findArticle(locator, message, project.value.workspaceRoot)
          : resolveOriginal(
              locator,
              message,
              project.value.workspaceRoot,
              Option.getOrUndefined(config)?.attachmentsDir,
            ),
      );
      if ("status" in original) return original;
      const dispatchKey = yield* local(() =>
        digest(
          JSON.stringify([
            thread.id,
            run.id,
            message.id,
            original.source.kind,
            original.source.file?.relative,
          ]),
        ),
      );
      const request: OrgDispatchInput = {
        kind: "task",
        projectId: thread.projectId,
        originThreadId: thread.id,
        botId: "bot-media",
        reviewerBotId: "bot-radar",
        text: "制作公众号封面、方形小图和排版稿，以本版 original.txt 为准。",
        acceptance: "正文逐字不改，按固定清单核对后等我采用。",
        modelSelection: null,
        article: original.brief,
        dispatchKey: "article-" + dispatchKey,
      };
      const assignment = yield* previewAssignment(request);
      const active = yield* threads
        .getThreadShell(thread.id)
        .pipe(Effect.mapError(() => invalid("无法核对交办会话。")));
      if (
        !active ||
        active.activeRunId !== run.id ||
        active.providerInstanceId !== run.providerInstanceId ||
        active.projectId !== thread.projectId ||
        active.archivedAt ||
        active.deletedAt ||
        active.interactionMode !== "default"
      )
        return yield* invalid("交办会话已变化，请重新交办。");
      const result = yield* dispatch({ ...request, assignment }, original.source, run.id);
      return { itemId: result.workItem.id, version: result.workItem.resultVersion! };
    },
  );
  return OrganizationService.of({
    chiefArticle,
    resultCard: articleActions(store, projects, delivery),
    previewAssignment,
    dispatch: Effect.fnUntraced(function* (input: OrgDispatchInput) {
      return yield* dispatch(input);
    }),
    answerDecision,
    setDutyActive,
    revokeDuty,
    convertWorkItem,
    cancelWorkItem,
  });
});

export const layer = Layer.effect(
  ChiefArticleAccess,
  Effect.map(OrganizationService, (s) => s.chiefArticle),
).pipe(Layer.provideMerge(Layer.effect(OrganizationService, make)));
