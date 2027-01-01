import { assert, it } from "@effect/vitest";
import { CommandId, MessageId, ProjectId, type ProviderTurnId } from "@t3tools/contracts";
import { Quiescence } from "@t3tools/shared/Quiescence";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import { vi } from "vite-plus/test";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { OrchestrationEffectWorkerV2 } from "./EffectWorker.ts";
import { EventSinkV2 } from "./EventSink.ts";
import { OrchestratorV2 } from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as Calls from "./story/Calls.ts";
import { ProviderEvents } from "./story/ProviderEvents.ts";
import * as StubAdapter from "./story/StubAdapter.ts";
import { type CommandContext, Thread } from "./story/ThreadCommands.ts";
import { layerWithRegistry } from "./testkit/ProviderReplayHarness.ts";
import { ThreadCommandExecutor } from "./ThreadCommandExecutor.ts";

it.effect("lets Stop commit while the first running provider turn waits for its thread lock", () =>
  Effect.gen(function* () {
    const threadId = Thread.ref("stop-before-turn");
    const turns = new Map<typeof threadId, StubAdapter.StubTurn>();
    const interrupted = yield* Deferred.make<ProviderTurnId>();
    const adapter = StubAdapter.make({
      key: "codex",
      config: {},
      turns,
      calls: { ...Calls.make(yield* Quiescence), suspend: () => Effect.undefined },
    });
    const registry = ProviderAdapterRegistry.layerSingle({
      ...adapter,
      openSession: (input) =>
        adapter.openSession(input).pipe(
          Effect.map((session) => ({
            ...session,
            interruptTurn: ({ providerTurnId }) =>
              Deferred.succeed(interrupted, providerTurnId).pipe(Effect.asVoid),
          })),
        ),
    });
    const databaseLayer = SqlitePersistence.layerMemory;
    const runtime = layerWithRegistry({ name: "stop-before-turn" }, registry, {
      databaseLayer,
      runEffectWorker: false,
    });
    yield* Effect.gen(function* () {
      const orchestrator = yield* OrchestratorV2;
      const worker = yield* OrchestrationEffectWorkerV2;
      const sink = yield* EventSinkV2;
      const executor = yield* ThreadCommandExecutor;
      const sql = yield* SqlClient.SqlClient;
      const ctx: CommandContext = {
        orchestrator,
        defaultModel: { instanceId: adapter.instanceId, model: "test-model" },
        defaultProjectId: ProjectId.make("stop-before-turn"),
        nextCommandId: (prefix) => CommandId.make(prefix),
        nextMessageId: (prefix) => MessageId.make(prefix),
      };
      for (const command of [Thread.create(threadId), Thread.send(threadId, "start")]) {
        if (command.peerId !== undefined) assert.fail("expected a single-thread command");
        yield* orchestrator.dispatch(yield* command.build(ctx, threadId));
      }
      yield* worker.drain();
      const turn = turns.get(threadId);
      assert.isDefined(turn);
      const running = yield* ProviderEvents.turnRunning(threadId).build(turn, ctx);
      const lockRequested = yield* Deferred.make<boolean>();
      const { withLock } = executor;
      const { commitCommand } = sink;
      // Stop has planned without a stored turn and still owns the lock. Deliver the first
      // snapshot now, before Stop waits for pending writes to this same thread.
      const commitSpy = vi.spyOn(sink, "commitCommand").mockImplementation((input) =>
        Effect.gen(function* () {
          if (input.commandType === "thread.stop") {
            const observeLock: typeof withLock = (key, effect) =>
              Effect.gen(function* () {
                if (key === threadId) {
                  const transaction = yield* Effect.serviceOption(sql.transactionService);
                  yield* Deferred.succeed(lockRequested, Option.isSome(transaction));
                }
                return yield* withLock(key, effect);
              });
            const lockSpy = vi.spyOn(executor, "withLock").mockImplementation(observeLock);
            yield* Queue.offerAll(
              turn.session,
              running.events.map((event) => ({ ...event, threadId })),
            );
            const inTransaction = yield* Deferred.await(lockRequested).pipe(
              Effect.ensuring(Effect.sync(() => lockSpy.mockRestore())),
            );
            // Fail before entering a circular wait, so the broken path also releases the lock.
            assert.isFalse(
              inTransaction,
              "provider waited for the thread lock inside a transaction",
            );
          }
          return yield* commitCommand(input);
        }),
      );
      yield* orchestrator
        .dispatch({ type: "thread.stop", threadId, commandId: CommandId.make("stop") })
        .pipe(Effect.ensuring(Effect.sync(() => commitSpy.mockRestore())));
      assert.equal(yield* Deferred.await(interrupted), turn.providerTurnId);
      const projection = yield* orchestrator.getThreadProjection(threadId);
      assert.equal(projection.runs[0]?.status, "interrupted");
      assert.equal(projection.providerTurns[0]?.id, turn.providerTurnId);
    }).pipe(
      Effect.provide(Layer.merge(databaseLayer, runtime)),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown({ T3CODE_PROVIDER_COMMIT_BATCHING: true }),
      ),
    );
  }),
);
