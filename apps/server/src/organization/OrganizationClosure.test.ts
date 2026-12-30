import { expect, it } from "@effect/vitest";
import { ProjectId, RunId, ThreadId, type OrgWorkItem } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as Projects from "../project/ProjectService.ts";
import * as Launch from "../orchestration-v2/ThreadLaunchService.ts";
import * as Providers from "../provider/ProviderInstanceRegistry.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Closure from "./OrganizationClosure.ts";
import * as Store from "./OrganizationStore.ts";

it.effect(
  "sends one reminder and records a help decision only when the reminder run also misses its report",
  () =>
    Effect.gen(function* () {
      const projectId = ProjectId.make("test-project");
      const threadId = ThreadId.make("bot-thread");
      const sourceRun = RunId.make("original");
      const followup = RunId.make("reminder");
      const reportedAt = "2026-12-04T00:00:00.000Z";
      const item: OrgWorkItem = {
        id: "test-work",
        botId: "bot-chief",
        title: "Work",
        goal: "Goal",
        source: "user",
        status: "running",
        dutyId: null,
        parentItemId: null,
        projectId,
        threadId,
        workerLabel: null,
        acceptance: null,
        resultSummary: null,
        progress: null,
        costUsd: 0,
        createdAt: reportedAt,
        updatedAt: reportedAt,
      };
      const store = yield* Store.OrganizationStore;
      yield* store.update((state) => [undefined, { ...state, workItems: [item] }]);
      const reminders: Threads.ThreadManagementSendInput[] = [];
      const layer = Closure.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(Projects.ProjectService)({}),
            Layer.mock(Launch.ThreadLaunchService)({}),
            Layer.mock(Providers.ProviderInstanceRegistry)({}),
            Layer.mock(Threads.ThreadManagementService)({
              getThreadShell: (id) =>
                Effect.succeed(id === threadId ? ({ projectId, archivedAt: null } as never) : null),
              sendToThread: (input) =>
                Effect.sync(() => {
                  reminders.push(input);
                  return { run: { id: followup } } as never;
                }),
            }),
          ),
        ),
      );
      yield* Effect.gen(function* () {
        const closure = yield* Closure.OrganizationClosure;
        const first = { threadId, runId: sourceRun, completedAt: reportedAt };
        yield* closure.complete(first);
        yield* closure.complete(first);
        yield* closure.complete({
          threadId,
          runId: RunId.make("other"),
          completedAt: "2026-12-04T00:01:00.000Z",
        });
        expect((yield* store.getSnapshot).rounds).toEqual([]);
        const second = { threadId, runId: followup, completedAt: "2026-12-04T00:02:00.000Z" };
        yield* closure.complete(second);
        yield* closure.complete(second);
      }).pipe(Effect.provide(layer));
      expect(reminders).toHaveLength(1);
      expect(reminders[0]?.text).toContain("org_report_round");
      const snapshot = yield* store.getSnapshot;
      expect(snapshot.rounds).toHaveLength(1);
      expect(snapshot.rounds[0]).toMatchObject({ missing: true, runId: followup });
      expect(snapshot.decisions[0]).toMatchObject({
        kind: "help",
        workItemId: item.id,
        status: "open",
      });
      expect(snapshot.workItems[0]?.status).toBe("waiting_user");
    }).pipe(Effect.provide(Store.layerMemory)),
);
