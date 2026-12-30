import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  NodeId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type OrgWorkItem,
  type OrchestratorMcpDelegateTaskInput,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpScope from "../mcp/McpInvocationContext.ts";
import * as Orchestrator from "../mcp/OrchestratorMcpService.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import { reportRound } from "./OrganizationRounds.ts";
import * as Store from "./OrganizationStore.ts";

const threadId = ThreadId.make("bot-thread");
const childThreadId = ThreadId.make("child-thread");
const runId = RunId.make("run");
const projectId = ProjectId.make("project");
const instanceId = ProviderInstanceId.make("codex");
const timestamp = "2026-12-04T00:00:00.000Z";

const item: OrgWorkItem = {
  id: "work",
  botId: "bot-chief",
  title: "Work",
  goal: "Work goal",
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
  createdAt: timestamp,
  updatedAt: timestamp,
};

const identity = {
  environmentId: EnvironmentId.make("fixture"),
  capabilities: new Set(["orchestration"] as const),
  issuedAt: 0,
  requestNamespace: "fixture",
  thread: { threadId, providerInstanceId: instanceId, providerSessionId: "session" },
  client: undefined,
  orgBotThread: true,
};

it.effect(
  "stores one report and launches its work once, blocking only the work that owns the decision",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.OrganizationStore;
      yield* store.update((state) => [undefined, { ...state, workItems: [item] }]);
      const release = (yield* store.read).bots.find((row) => row.id === "bot-release")!;
      yield* store.upsertBot({
        ...release,
        modelSelection: { instanceId, model: "fixture-model" },
      });
      const calls: OrchestratorMcpDelegateTaskInput[] = [];
      const services = Layer.mergeAll(
        Layer.mock(Threads.ThreadManagementService)({
          getThreadRecords: () =>
            Effect.succeed({
              thread: { title: "Fixture", projectId },
              runs: [{ id: runId, ordinal: 1, status: "running", providerInstanceId: instanceId }],
            } as never),
          getThreadShell: () => Effect.succeed(null),
        }),
        Layer.mock(Orchestrator.OrchestratorMcpService)({
          delegateTask: (_, input) =>
            Effect.sync(() => {
              calls.push(input);
              return {
                taskId: NodeId.make("child"),
                childThreadId,
                childRunId: RunId.make("child-run"),
                childNodeId: NodeId.make("child-node"),
                status: "running" as const,
                workState: "working" as const,
                hasPendingChildRuns: false,
                latestTerminalRunId: null,
                latestTerminalStatus: null,
                latestTerminalSummary: null,
                latestTerminalResultContextTransferId: null,
                providerInstanceId: instanceId,
                model: "fixture-model",
                summary: null,
                resultContextTransferId: null,
                hasPendingQuestion: false,
                pendingApproval: null,
                waitTimedOut: false,
              };
            }),
        }),
        Layer.succeed(McpScope.McpInvocationContext, identity),
      );
      const input = {
        completed: ["Wrote a fixture"],
        started: [
          { title: "Check output", goal: "Validate the fixture", workerHint: release.name },
        ],
        decisions: [
          { kind: "decision" as const, question: "Proceed?", background: "Fixture", options: [] },
        ],
      };
      const invalid = { ...input, started: [{ ...input.started[0]!, workerHint: "unknown-bot" }] };
      expect(yield* Effect.flip(reportRound(invalid).pipe(Effect.provide(services)))).toMatchObject(
        { code: "invalid_request" },
      );
      expect(calls).toHaveLength(0);
      const round = yield* reportRound(input).pipe(Effect.provide(services));
      const replay = yield* reportRound(input).pipe(Effect.provide(services));
      expect(replay.id).toBe(round.id);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.target).toMatchObject({
        providerInstanceId: instanceId,
        model: "fixture-model",
      });
      expect(calls[0]?.task).toContain(release.name);
      const snapshot = yield* store.getSnapshot;
      expect(snapshot.rounds).toHaveLength(1);
      expect(snapshot.decisions[0]?.workItemId).toBe(item.id);
      expect(snapshot.workItems.find((work) => work.id === item.id)?.status).toBe("waiting_user");
      expect(
        snapshot.workItems.find((work) => work.id === round.started[0]?.workItemId),
      ).toMatchObject({
        botId: release.id,
        parentItemId: item.id,
        status: "running",
        threadId: childThreadId,
      });
      const foreignScope = {
        ...identity,
        thread: { ...identity.thread, threadId: ThreadId.make("ordinary") },
      };
      const rejected = yield* reportRound(input).pipe(
        Effect.provideService(McpScope.McpInvocationContext, foreignScope),
        Effect.provide(services),
        Effect.flip,
      );
      expect(rejected.code).toBe("invalid_request");
    }).pipe(Effect.provide(Store.layerToolAccess.pipe(Layer.provideMerge(Store.layerMemory)))),
);

it.effect("advertises the round tool only in a Bot thread", () =>
  Effect.gen(function* () {
    expect(McpScope.hiddenOutsideOrgBotThreads()).toBe(true);
    yield* Effect.sync(() => expect(McpScope.hiddenOutsideOrgBotThreads()).toBe(false)).pipe(
      Effect.provideService(McpScope.McpInvocationContext, { ...identity, orgBotThread: false }),
    );
  }).pipe(Effect.provideService(McpScope.McpInvocationContext, identity)),
);
