import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTaskUpsertInput,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as Projections from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Projects from "../project/ProjectService.ts";
import * as Providers from "../provider/ProviderInstanceRegistry.ts";
import * as Tasks from "../scheduledTasks/ScheduledTaskService.ts";
import * as Settings from "../serverSettings.ts";
import * as Usage from "../usage/UsageService.ts";
import * as Prompts from "./OrganizationPrompts.ts";
import * as Org from "./OrganizationService.ts";
import * as Store from "./OrganizationStore.ts";

const timestamp = "2026-12-04T07:30:00.000Z";

it.effect(
  "uses the available duty model immediately, prepends local rules, and schedules it in the same thread",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const orgRulesFile = yield* fs.makeTempFileScoped();
      yield* fs.writeFileString(orgRulesFile, "Synthetic fixture text.");
      const launched: ThreadLaunch.ThreadLaunchInput[] = [];
      const scheduled: ScheduledTaskUpsertInput[] = [];
      const layerSettings = Layer.mock(Settings.ServerSettingsService)({
        getSettings: Effect.succeed({ ...DEFAULT_SERVER_SETTINGS, orgRulesFile }),
      });
      const services = Layer.mergeAll(
        Store.layerMemory,
        Layer.mock(Projections.ProjectionStoreV2)({ getThreadShell: () => Effect.succeed(null) }),
        Layer.mock(ThreadLaunch.ThreadLaunchService)({
          launch: (input) =>
            Effect.sync(() => {
              launched.push(input);
              return { threadId: input.threadId!, resumed: false, projection: {} as never };
            }),
        }),
        Layer.mock(Threads.ThreadManagementService)({}),
        Layer.mock(Projects.ProjectService)({
          getById: () => Effect.succeedSome({ defaultModelSelection: null } as never),
        }),
        Layer.mock(Providers.ProviderInstanceRegistry)({ listInstances: Effect.succeed([]) }),
        Layer.mock(Usage.UsageService)({}),
        Layer.mock(Tasks.ScheduledTaskService)({
          upsert: (input) =>
            Effect.sync(() => {
              scheduled.push(input);
              const { gateScript: _gateScript, ...rest } = input;
              return {
                task: {
                  ...rest,
                  id: input.id ?? ScheduledTaskId.make("fixture-schedule"),
                  threadId: input.threadId ?? null,
                  createdBy: input.createdBy ?? "system",
                  creationSource: input.creationSource ?? "server",
                  schedule: { type: "fixed_time", timeOfDay: "07:30" },
                  nextRunAt: timestamp,
                  createdAt: timestamp,
                  updatedAt: timestamp,
                  lastRunAt: null,
                  lastRunStatus: "never",
                  lastRunError: null,
                  runCount: 0,
                },
              };
            }),
        }),
      );
      const { result, botPrompt, regularPrompt } = yield* Effect.gen(function* () {
        const org = yield* Org.OrganizationService;
        const prepareTurn = yield* Prompts.PrepareBotTurn;
        const result = yield* org.dispatch({
          botId: "bot-chief",
          projectId: ProjectId.make("test-project"),
          text: "每天 07:30 检查工作进度",
          modelSelection: null,
          kind: null,
        });
        const botPrompt = yield* prepareTurn(
          ThreadId.make(result.threadId),
          "Follow up on the checks.",
        );
        const regularPrompt = yield* prepareTurn(ThreadId.make("ordinary-thread"), "Unaffiliated.");
        return { result, botPrompt, regularPrompt };
      }).pipe(
        Effect.provide(
          Layer.merge(Org.layer, Prompts.layerForProvider).pipe(
            Layer.provideMerge(Prompts.layer),
            Layer.provideMerge(services),
            Layer.provideMerge(layerSettings),
          ),
        ),
      );

      expect(result.interpretedKind).toBe("duty");
      expect(result.workItem.status).toBe("running");
      expect(result.duty?.nextWakeAt).toBe(timestamp);
      expect(launched[0]?.threadId).toBe(result.threadId);
      expect(launched[0]?.modelSelection.model).toBe("claude-sonnet-5-5");
      expect(launched[0]?.initialMessage?.text).toMatch(/^Synthetic fixture text\./);
      expect(launched[0]?.initialMessage?.text).toContain("长期职责：每天 07:30 检查工作进度");
      expect(launched[0]?.initialMessage?.text).toContain("org_report_round");
      expect(scheduled[0]?.threadId).toBe(result.threadId);
      expect(scheduled[0]?.modelSelection.model).toBe("claude-sonnet-5-5");
      expect(scheduled[0]?.prompt).not.toContain("Synthetic fixture text.");
      expect(botPrompt).toMatch(/^Synthetic fixture text\.\n\nFollow up on the checks\./);
      expect(botPrompt).toContain("org_report_round");
      expect(regularPrompt).toBe("Unaffiliated.");
    }).pipe(Effect.provide(NodeServices.layer)),
);

it("preserves stated intervals, weekdays and afternoon times", () => {
  expect(Org.dutySchedule("每隔 2 小时检查一次")).toEqual({ type: "interval", everyMs: 7_200_000 });
  expect(Org.dutySchedule("every 2 weeks")).toEqual({ type: "interval", everyMs: 1_209_600_000 });
  expect(Org.dutySchedule("每周五下午 3:30 检查一次")).toEqual({
    type: "fixed_time",
    timeOfDay: "15:30",
    weekdays: [5],
  });
  expect(Org.dutySchedule("every Friday at 3:30 PM")).toEqual({
    type: "fixed_time",
    timeOfDay: "15:30",
    weekdays: [5],
  });
});

it.effect("sends a valid decision to the Bot thread once and resumes its work item", () =>
  Effect.gen(function* () {
    const store = yield* Store.OrganizationStore;
    const threadId = ThreadId.make("decision-thread");
    const projectId = ProjectId.make("decision-project");
    const sends: Threads.ThreadManagementSendInput[] = [];
    yield* store.update((state) => [
      undefined,
      {
        ...state,
        workItems: [
          {
            id: "work",
            botId: "bot-chief",
            title: "Fixture",
            goal: "Synthetic goal",
            source: "user",
            status: "waiting_user",
            dutyId: null,
            parentItemId: null,
            projectId,
            threadId,
            workerLabel: null,
            acceptance: null,
            resultSummary: null,
            progress: null,
            costUsd: 0,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ],
        decisions: [
          {
            id: "choice",
            botId: "bot-chief",
            kind: "decision",
            workItemId: "work",
            threadId,
            question: "Which check?",
            background: null,
            evidence: null,
            options: [{ id: "verify", label: "Verify output", impact: null }],
            recommendedOptionId: "verify",
            status: "open",
            answer: null,
            createdAt: timestamp,
          },
        ],
      },
    ]);
    const layer = Org.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.mock(ThreadLaunch.ThreadLaunchService)({}),
          Layer.mock(Threads.ThreadManagementService)({
            getThreadShell: () => Effect.succeed({ projectId } as never),
            sendToThread: (input) =>
              Effect.sync(() => {
                sends.push(input);
                return {} as never;
              }),
          }),
          Layer.mock(Projects.ProjectService)({}),
          Layer.mock(Providers.ProviderInstanceRegistry)({}),
          Layer.mock(Tasks.ScheduledTaskService)({}),
          Layer.mock(Settings.ServerSettingsService)({}),
          Layer.mock(Usage.UsageService)({}),
        ),
      ),
    );
    const reply = { decisionId: "choice", optionId: "verify", text: "Check the fixture." };
    yield* Effect.gen(function* () {
      const org = yield* Org.OrganizationService;
      yield* org.answerDecision(reply);
      yield* org.answerDecision(reply);
    }).pipe(Effect.provide(layer));
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ threadId, projectId, mode: "queue" });
    expect(sends[0]?.text).toContain("Verify output");
    const snapshot = yield* store.getSnapshot;
    expect(snapshot.decisions[0]).toMatchObject({
      status: "answered",
      answer: { optionId: "verify" },
    });
    expect(snapshot.workItems[0]?.status).toBe("running");
  }).pipe(Effect.provide(Store.layerMemory.pipe(Layer.provideMerge(NodeServices.layer)))),
);

it("does not schedule UI feedback, cancellation or questions", () => {
  for (const text of ["长期职责和定时任务两个入口重复", "请负责检查一次", "每天的提醒怎么关闭？", "不要每天检查", "every day?"]) {
    expect(Org.explicitCadence(text)).toBe(false);
  }
  expect(Org.explicitCadence("每天 07:30 检查工作进度")).toBe(true);
});

it("reports the failing stage without forwarding raw causes", () => {
  const error = { _tag: "ThreadLaunchError", operation: "create-thread", cause: "sensitive" };
  expect(Org.launchSummary(error)).toBe("会话启动失败（create-thread）。");
});
