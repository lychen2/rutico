import {
  CommandId,
  MessageId,
  ThreadId,
  type OrgDecision,
  type OrgError,
  type OrgRoundStatus,
  type RunId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Tasks from "../scheduledTasks/ScheduledTaskService.ts";
import * as Delivery from "./OrganizationDelivery.ts";
import * as Ownership from "./OrganizationOwnership.ts";
import * as Prompts from "./OrganizationPrompts.ts";
import * as Store from "./OrganizationStore.ts";

interface RunEnd {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly completedAt: string;
  readonly failure?: string;
}

export class OrganizationClosure extends Context.Service<
  OrganizationClosure,
  { readonly complete: (run: RunEnd) => Effect.Effect<void, OrgError> }
>()("t3/organization/OrganizationClosure") {}

const timestamp = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const make = Effect.gen(function* () {
  const store = yield* Store.OrganizationStore;
  const threads = yield* Threads.ThreadManagementService;
  const prependRules = yield* Prompts.PrependRules;
  const serial = store.mutations;
  const handoff = yield* Delivery.makeDelivery;

  const complete = Effect.fn("OrganizationClosure.complete")(function* (ended: RunEnd) {
    const { threadId, runId, completedAt } = ended;
    const state = yield* store.read;
    if (ended.failure && !Ownership.ownerInLedger(state.workItems, threadId)) return;
    const owner = yield* Ownership.ownerFrom(state.workItems, threadId, threads);
    if (owner === null || owner.awaitingPredecessor || owner.status === "cancelled") return;
    const mark = state.closures.find((row) => row.threadId === threadId);
    const reminder = mark?.reminder ?? null;
    const report = state.rounds.find((row) => row.threadId === threadId && row.runId === runId);
    const remember = (mark: Store.ClosureCheck) =>
      store.update((latest) => [
        undefined,
        {
          ...latest,
          closures: [...latest.closures.filter((row) => row.threadId !== threadId), mark],
        },
      ]);
    const checked = { threadId, lastRunId: runId, completedAt, reminder: null };
    if (
      reminder?.runId !== runId &&
      ((mark && completedAt < mark.completedAt) ||
        (mark?.lastRunId === runId && reminder?.sourceRunId !== runId))
    )
      return;
    if (Delivery.managed(owner)) {
      if (owner.threadId !== threadId || owner.status === "done") return;
      if (!report && ["running", "queued"].includes(owner.status)) {
        const missing: OrgRoundStatus = {
          id: "org-round:" + runId,
          botId: owner.botId,
          threadId,
          runId,
          completed: [],
          started: [],
          nextWake: null,
          decisionIds: [],
          costUsd: 0,
          missing: true,
          reportedAt: completedAt,
        };
        yield* store.update((latest) => [
          undefined,
          latest.rounds.some((row) => row.id === missing.id)
            ? latest
            : { ...latest, rounds: [missing, ...latest.rounds] },
        ]);
      }
      let failure = ended.failure;
      if (failure === failureReason("failed")) {
        const last = yield* threads
          .getThreadRecords(threadId, ["turnItems"], { turnItemTypes: ["error"] })
          .pipe(
            Effect.map((records) =>
              records.turnItems?.findLast((row) => row.runId === runId && row.type === "error"),
            ),
            Effect.orElseSucceed(() => undefined),
          );
        if (last?.type === "error") {
          const detail = last.failure;
          failure =
            detail.retryable === false ||
            detail.class === "usage_limit" ||
            detail.class === "permission_error" ||
            detail.class === "validation_error"
              ? "不可重试：" + detail.message
              : detail.class + " " + detail.message;
        }
      }
      yield* handoff.settle(owner, runId, report, failure);
      if (owner.reviewForRunId) yield* handoff.releaseReady();
      yield* remember(checked);
      return;
    }
    if (ended.failure) return;
    if (report) {
      yield* remember(checked);
      return;
    }
    if (reminder?.runId === runId) {
      const reportedAt = yield* timestamp;
      const decision: OrgDecision = {
        id: `org-missing:${runId}`,
        botId: owner.botId,
        kind: "help",
        workItemId: owner.threadId === threadId ? owner.id : null,
        threadId,
        question: "Bot 没有交本轮状态",
        background: "补问后仍未收到轮次报告。",
        evidence: null,
        options: [],
        recommendedOptionId: null,
        status: "open",
        answer: null,
        createdAt: reportedAt,
      };
      const round: OrgRoundStatus = {
        id: `org-round:${runId}`,
        botId: owner.botId,
        threadId,
        runId,
        completed: [],
        started: [],
        nextWake: null,
        decisionIds: [decision.id],
        costUsd: 0,
        missing: true,
        reportedAt,
      };
      yield* store.update((latest) => {
        if (latest.rounds.some((row) => row.id === round.id)) return [undefined, latest];
        return [
          undefined,
          {
            ...latest,
            closures: [...latest.closures.filter((row) => row.threadId !== threadId), checked],
            rounds: [round, ...latest.rounds],
            decisions: [...latest.decisions, decision],
            workItems: latest.workItems.map((row) =>
              row.id === decision.workItemId && row.status !== "cancelled"
                ? { ...row, status: "waiting_user", updatedAt: reportedAt }
                : row,
            ),
            duties: latest.duties.map((row) =>
              row.threadId === threadId
                ? {
                    ...row,
                    roundCount: row.roundCount + 1,
                    lastRoundAt: reportedAt,
                    lastRoundSummary: decision.question,
                    updatedAt: reportedAt,
                  }
                : row,
            ),
          },
        ];
      });
      return;
    }
    if (reminder && (reminder.sourceRunId !== runId || reminder.runId !== null)) return;
    const thread = yield* threads.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));
    if (!thread || thread.archivedAt !== null) return;

    const pending = { sourceRunId: runId, runId: null };
    if (!reminder) yield* remember({ ...checked, reminder: pending });
    const command = `org-reminder:${runId}`;
    const delivery = yield* threads
      .sendToThread({
        projectId: thread.projectId,
        commandId: CommandId.make(command),
        threadId,
        messageId: MessageId.make(command),
        text: yield* prependRules(Prompts.reportReminder),
        attachments: [],
        mode: "queue",
        createdBy: "system",
        creationSource: "server",
      })
      .pipe(Effect.option);
    if (delivery._tag === "Some") {
      yield* remember({ ...checked, reminder: { ...pending, runId: delivery.value.run.id } });
    } else {
      yield* Effect.logWarning("Could not send the organization round reminder", {
        threadId,
        runId,
      });
    }
  }, serial.withPermit);

  return OrganizationClosure.of({ complete });
});

export const layer = Layer.effect(OrganizationClosure, make);

const failureReason = (status: string) => {
  switch (status) {
    case "failed":
      return "本轮执行失败，未通过验收。";
    case "interrupted":
      return "本轮被中断，未通过验收。";
    case "cancelled":
      return "本轮已取消，未通过验收。";
    case "rolled_back":
      return "本轮已回滚，未通过验收。";
    default:
      return undefined;
  }
};

export const layerWorker = Layer.effectDiscard(
  Effect.gen(function* () {
    const closure = yield* OrganizationClosure;
    const handoff = yield* Delivery.makeDelivery;
    const threads = yield* Threads.ThreadManagementService;
    const store = yield* Store.OrganizationStore;
    const tasks = yield* Tasks.ScheduledTaskService;
    const events = yield* EventSink.EventSinkV2;
    const sequence = yield* events.latestSequence();
    const onEnd = (run: RunEnd) =>
      closure.complete(run).pipe(
        Effect.catch((error) =>
          Effect.logWarning("Could not record an organization round", {
            threadId: run.threadId,
            reason: error.reason,
          }),
        ),
      );
    yield* Effect.gen(function* () {
      const state = yield* store.read;
      for (const item of state.workItems) {
        if (item.threadId === null || item.awaitingPredecessor || item.status === "cancelled")
          continue;
        if (Delivery.managed(item) && !["running", "queued"].includes(item.status)) continue;
        const threadId = ThreadId.make(item.threadId);
        const runRecords = yield* threads.getThreadRecords(threadId, ["runs"]).pipe(Effect.option);
        if (runRecords._tag === "None") {
          if (Delivery.managed(item))
            yield* handoff.block(item, "无法读取原会话，交付尚未核实。").pipe(Effect.ignore);
          continue;
        }
        if (Delivery.managed(item)) {
          const last = Threads.latestRun(runRecords.value);
          const marker = state.closures.find((row) => row.threadId === threadId);
          if (!last || marker?.lastRunId === last.id) {
            yield* handoff.block(item, "未找到待执行的轮次，请查看原会话。").pipe(Effect.ignore);
            continue;
          }
          const failure = failureReason(last.status);
          if (last.status === "completed" || failure)
            yield* onEnd({
              threadId,
              runId: last.id,
              completedAt: last.completedAt
                ? DateTime.formatIso(last.completedAt)
                : yield* timestamp,
              ...(failure ? { failure } : {}),
            });
          continue;
        }
        const runs = runRecords.value.runs.filter(
          (run) => run.status === "completed" && run.completedAt !== null,
        );
        const marker = state.closures.find((row) => row.threadId === threadId);
        const preferred = marker?.reminder?.runId ?? marker?.reminder?.sourceRunId;
        const run =
          runs.find((row) => row.id === preferred) ??
          runs.toSorted((a, b) => b.ordinal - a.ordinal)[0];
        if (run?.completedAt) {
          yield* onEnd({
            threadId,
            runId: run.id,
            completedAt: DateTime.formatIso(run.completedAt),
          });
        }
      }

      // Catch a crash after acceptance committed but before the next task was claimed.
      yield* store.mutations
        .withPermit(handoff.releaseReady())
        .pipe(
          Effect.catch(() => Effect.logWarning("Could not restore waiting organization tasks")),
        );
      yield* events.stream({ afterSequence: sequence, eventType: "run.updated" }).pipe(
        Stream.runForEach(({ event }) =>
          event.type === "run.updated" &&
          (event.payload.status === "completed" || failureReason(event.payload.status))
            ? Effect.gen(function* () {
                const failure = failureReason(event.payload.status);
                yield* onEnd({
                  threadId: event.threadId,
                  runId: event.payload.id,
                  completedAt: event.payload.completedAt
                    ? DateTime.formatIso(event.payload.completedAt)
                    : yield* timestamp,
                  ...(failure ? { failure } : {}),
                });
              })
            : Effect.void,
        ),
        Effect.catch(() => Effect.logWarning("Organization round completion stream stopped")),
      );
    }).pipe(Effect.forkScoped);

    yield* tasks.subscribeList().pipe(
      Stream.runForEach(({ tasks }) =>
        store.update((state) => {
          const scheduledById = new Map(tasks.map((task) => [task.id, task]));
          let changed = false;
          const duties = state.duties.map((duty) => {
            const schedule = scheduledById.get(
              `${Prompts.ORG_DUTY_TASK_PREFIX}${duty.id}` as (typeof tasks)[number]["id"],
            );
            if (
              !schedule ||
              (schedule.nextRunAt === duty.nextWakeAt && schedule.enabled === duty.active)
            )
              return duty;
            changed = true;
            return { ...duty, active: schedule.enabled, nextWakeAt: schedule.nextRunAt };
          });
          return [undefined, changed ? { ...state, duties } : state];
        }),
      ),
      Effect.catch(() => Effect.logWarning("Organization duty schedule stream stopped")),
      Effect.forkScoped,
    );
  }),
).pipe(Layer.provide(layer));
