import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS, ProviderInstanceId } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";

import * as HostProcess from "@t3tools/shared/HostProcess";
import * as ProviderLatestVersions from "@t3tools/provider-core/server/ProviderLatestVersions";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";
import type { PiSettings } from "../settings.ts";
import { OmpDriver, PiDriver } from "./driver.ts";

const layerTest = Layer.mergeAll(
  TestProviderHost.layer({
    cwd: "/machine",
    settings: { ...DEFAULT_SERVER_SETTINGS, enableProviderUpdateChecks: false },
    runBackgroundWork: false,
  }),
  IdAllocator.layer,
  McpProviderSessions.layer,
  ProviderLatestVersions.layer,
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(() => Effect.die("Unexpected HTTP")),
  ),
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const decodeRequest = Schema.decodeSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
const encoder = new TextEncoder();
const personalSkill = {
  name: "skill:personal",
  source: "skill",
  sourceInfo: { scope: "user", path: "/home/.pi/agent/skills/personal/SKILL.md" },
};

const makePiSpawner = Effect.fnUntraced(function* (
  discovery: { readonly state?: unknown; readonly models?: ReadonlyArray<unknown> } = {},
) {
  const pendingCommand = yield* Deferred.make<void>();
  const releaseCommand = yield* Deferred.make<void>();
  let failNextCommand = true;
  const launches: Array<ChildProcess.StandardCommand> = [];
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      assert.isTrue(ChildProcess.isStandardCommand(command));
      if (!ChildProcess.isStandardCommand(command)) return yield* Effect.die("Unexpected pipeline");
      launches.push(command);
      const version = command.args.includes("--version");
      const isOmpRpcUi = command.args.includes("rpc-ui");
      const stdout = yield* Queue.unbounded<Uint8Array>();
      if (isOmpRpcUi) {
        yield* Queue.offer(stdout, encoder.encode(`${JSON.stringify({ type: "ready" })}\n`));
      }
      const cwd = command.options.cwd;
      return ChildProcessSpawner.makeHandle({
        // Outside the valid PID range, so transport cleanup cannot signal a real process.
        pid: ChildProcessSpawner.ProcessId(999_999_999),
        exitCode: version ? Effect.succeed(ChildProcessSpawner.ExitCode(0)) : Effect.never,
        exitStatus: version
          ? Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) })
          : Effect.never,
        isRunning: Effect.succeed(!version),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.forEach((chunk: Uint8Array) => {
          const request = decodeRequest(new TextDecoder().decode(chunk).trim());
          const isCommands =
            request.type === (isOmpRpcUi ? "get_available_commands" : "get_commands");
          const failed = isCommands && cwd === "/failed" && failNextCommand;
          if (failed) failNextCommand = false;
          const data = isCommands
            ? {
                commands: [
                  personalSkill,
                  ...(cwd?.endsWith(isOmpRpcUi ? "omp-status-probe" : "pi-status-probe")
                    ? []
                    : [
                        {
                          name: `skill:${cwd?.slice(1)}`,
                          source: "skill",
                          sourceInfo: {
                            scope: "project",
                            path: `${cwd}/.agents/skills/SKILL.md`,
                          },
                        },
                        { name: `prompt-${cwd?.slice(1)}`, source: "prompt" },
                      ]),
                ],
              }
            : request.type === "get_available_models"
              ? {
                  models: cwd?.endsWith("omp-status-probe")
                    ? []
                    : (discovery.models ?? [{ provider: "test", id: "model" }]),
                }
              : request.type === "get_state"
                ? (discovery.state ?? {})
                : {};
          const reply = Queue.offer(
            stdout,
            encoder.encode(
              `${JSON.stringify({ type: "response", id: request.id, success: !failed, data, ...(failed ? { error: "commands unavailable" } : {}) })}\n`,
            ),
          ).pipe(Effect.asVoid);
          return isCommands && cwd === "/pending"
            ? Deferred.succeed(pendingCommand, undefined).pipe(
                Effect.andThen(Deferred.await(releaseCommand)),
                Effect.andThen(reply),
              )
            : reply;
        }),
        stdout: version ? Stream.succeed(encoder.encode("pi 1.0.2\n")) : Stream.fromQueue(stdout),
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      });
    }),
  );
  return { spawner, launches, pendingCommand, releaseCommand };
});

const create = (config: Partial<PiSettings> = {}, enabled = true) =>
  PiDriver.create({
    instanceId: ProviderInstanceId.make("pi-workspace-test"),
    displayName: "My Pi",
    accentColor: "#abcdef",
    environment: [{ name: "PI_CODING_AGENT_DIR", value: "/isolated-pi", sensitive: false }],
    enabled,
    config: { ...PiDriver.defaultConfig(), binaryPath: "custom-pi", ...config },
  });

it.layer(layerTest)("PiDriver workspace discovery", (it) => {
  it.effect("keeps each workspace's skills and commands separate from the machine catalog", () =>
    Effect.gen(function* () {
      const { spawner, launches } = yield* makePiSpawner();
      const instance = yield* create({ launchArgs: '--approve --skill "extra skill"' }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      );
      yield* instance.snapshot.refresh;
      assert.isDefined(instance.snapshotForCwd);
      const [first, second] = yield* Effect.all(
        [instance.snapshotForCwd!("/first"), instance.snapshotForCwd!("/second")],
        { concurrency: "unbounded" },
      );
      assert.deepEqual(
        first.skills.map((skill) => skill.name),
        ["personal", "first"],
      );
      assert.deepEqual(
        second.skills.map((skill) => skill.name),
        ["personal", "second"],
      );
      assert.deepEqual(
        first.slashCommands.map((command) => command.name),
        ["compact", "prompt-first"],
      );
      const machine = yield* instance.snapshot.getSnapshot;
      assert.deepEqual(
        machine.skills.map((skill) => skill.name),
        ["personal"],
      );
      assert.deepEqual(
        machine.slashCommands.map((command) => command.name),
        ["compact"],
      );
      assert.equal(first.instanceId, instance.instanceId);
      assert.equal(first.displayName, "My Pi");
      assert.equal(first.accentColor, "#abcdef");
      assert.deepEqual(first.models, machine.models);
      const workspaceLaunch = launches.find((launch) => launch.options.cwd === "/first");
      assert.isDefined(workspaceLaunch);
      assert.equal(workspaceLaunch!.command, "custom-pi");
      assert.includeMembers(
        [...workspaceLaunch!.args],
        ["--approve", "--skill", "extra skill", "--no-session"],
      );
      assert.equal(workspaceLaunch!.options.env?.PI_CODING_AGENT_DIR, "/isolated-pi");
      // Discovery processes are stopped as soon as they answer, so neither may start Pi's
      // network refresh at launch.
      assert.isFalse(launches.some((launch) => launch.options.cwd === "/machine"));
      for (const isLaunch of [
        (cwd: string | undefined) => cwd?.endsWith("/pi-status-probe") === true,
        (cwd: string | undefined) => cwd === "/first",
      ]) {
        const discovery = launches.find(
          (launch) => isLaunch(launch.options.cwd) && launch.args.includes("--mode"),
        );
        assert.deepEqual(
          discovery?.args.filter((arg) => arg === "--offline"),
          ["--offline"],
        );
      }
    }),
  );

  it.effect.each([true])(
    "limits discovered thinking defaults to the known active model, known=%s",
    (known) =>
      Effect.gen(function* () {
        const { spawner } = yield* makePiSpawner({
          state: {
            thinkingLevel: "high",
            ...(known ? { model: { provider: "test", id: "model" } } : {}),
          },
          models: [
            { provider: "test", id: "model", reasoning: true },
            { provider: "other", id: "model", reasoning: true },
            { provider: "test", id: "other", reasoning: true },
          ],
        });
        const instance = yield* create().pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        );
        yield* instance.snapshot.refresh;
        const snapshot = yield* instance.snapshot.getSnapshot;
        assert.deepEqual(
          snapshot.models.map((model) => [
            model.slug,
            (model.capabilities?.optionDescriptors ?? []).flatMap((descriptor) =>
              descriptor.type === "select"
                ? descriptor.options.filter((option) => option.isDefault).map((option) => option.id)
                : [],
            ),
          ]),
          [
            ["default", []],
            ["test/model", known ? ["high"] : []],
            ["other/model", []],
            ["test/other", []],
          ],
        );
      }),
  );
});

it.layer(layerTest)("PiDriver maintenance", (it) => {
  // Arch-style packages ship Pi's standalone release under /usr/lib and launch it from a
  // /usr/bin wrapper script; that build refuses `pi update --self`.
  it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "does not offer `pi update --self` for a package-managed standalone release behind a wrapper",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-pi-package-" });
        const releaseDir = path.join(root, "usr", "lib", "pi-coding-agent");
        const releaseBinary = path.join(releaseDir, "pi");
        yield* fileSystem.makeDirectory(path.join(releaseDir, "export-html"), { recursive: true });
        yield* fileSystem.writeFileString(releaseBinary, "#!/bin/sh\n");
        yield* fileSystem.chmod(releaseBinary, 0o755);
        const wrapper = path.join(root, "usr", "bin", "pi");
        yield* fileSystem.makeDirectory(path.dirname(wrapper), { recursive: true });
        yield* fileSystem.writeFileString(
          wrapper,
          `#!/bin/sh\nexport PI_SKIP_VERSION_CHECK=1\nexec ${releaseBinary} "$@"\n`,
        );
        yield* fileSystem.chmod(wrapper, 0o755);
        const { spawner } = yield* makePiSpawner();
        const instance = yield* create({ binaryPath: wrapper }).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        );

        const capabilities = yield* instance.snapshot.resolveMaintenance();

        assert.isNull(capabilities.update);
      }).pipe(Effect.scoped),
  );
});

const createOmp = Effect.fn("createOmp")(function* () {
  const fixture = yield* makePiSpawner();
  const instance = yield* OmpDriver.create({
    instanceId: ProviderInstanceId.make("omp-workspace-test"),
    displayName: "My OMP",
    accentColor: "#abcdef",
    environment: [],
    enabled: true,
    config: {
      ...OmpDriver.defaultConfig(),
      binaryPath: "custom-omp",
      customModels: ["local/alias"],
    },
  }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, fixture.spawner));
  return { ...fixture, instance, scan: instance.snapshotForCwd! };
});

it.layer(layerTest)("OmpDriver workspace discovery", (it) => {
  it.effect("returns pending during one slow probe and rescans with the full inventory", () =>
    Effect.gen(function* () {
      const { scan, launches, instance, pendingCommand, releaseCommand } = yield* createOmp();
      const requests = yield* Effect.all([scan("/pending"), scan("/pending")], {
        concurrency: "unbounded",
      }).pipe(Effect.forkChild);
      yield* Deferred.await(pendingCommand);
      yield* TestClock.adjust("500 millis");
      for (const pending of yield* Fiber.join(requests)) {
        assert.isTrue(pending.slashCommandsPending);
        assert.isTrue(pending.workspaceModelsPending);
      }
      yield* Deferred.succeed(releaseCommand, undefined);
      const cwd = yield* Stream.runHead(instance.workspaceRescans!);
      assert.deepEqual(cwd, Option.some("/pending"));
      const ready = yield* scan("/pending");
      assert.deepEqual(
        ready.workspaceModels?.map((model) => model.slug),
        ["default", "test/model", "local/alias"],
      );
      assert.deepEqual(
        ready.slashCommands.map((command) => command.name),
        ["prompt-pending"],
      );
      assert.deepEqual(
        ready.skills.map((skill) => skill.name),
        ["personal", "pending"],
      );
      assert.isUndefined(ready.slashCommandsPending);
      assert.isUndefined(ready.workspaceModelsPending);
      assert.lengthOf(
        launches.filter((cmd) => cmd.options.cwd === "/pending"),
        1,
      );
    }),
  );

  it.effect(
    "retries failures immediately and reuses successes only until invalidation or expiry",
    () =>
      Effect.gen(function* () {
        const { scan, instance, launches } = yield* createOmp();
        const failed = yield* scan("/failed");
        assert.isTrue(failed.slashCommandsPending);
        assert.isTrue(failed.workspaceModelsPending);
        const recovered = yield* scan("/failed");
        assert.deepEqual(
          recovered.slashCommands.map((command) => command.name),
          ["prompt-failed"],
        );
        const other = yield* scan("/other");
        assert.deepEqual(
          other.slashCommands.map((command) => command.name),
          ["prompt-other"],
        );
        yield* scan("/failed");
        assert.lengthOf(
          launches.filter((cmd) => cmd.options.cwd === "/failed"),
          2,
        );
        yield* instance.invalidateCaches!;
        yield* scan("/failed");
        assert.lengthOf(
          launches.filter((cmd) => cmd.options.cwd === "/failed"),
          3,
        );
        yield* TestClock.adjust("30 seconds");
        yield* scan("/failed");
        assert.lengthOf(
          launches.filter((cmd) => cmd.options.cwd === "/failed"),
          4,
        );
      }),
  );
});
