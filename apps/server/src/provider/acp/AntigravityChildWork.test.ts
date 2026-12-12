import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  antigravitySubagentLaunches,
  describeAntigravitySubagentLaunches,
  readAntigravityChildrenAtWork,
  readAntigravityChildWork,
  readAntigravityDetachedChildrenAtWork,
  readAntigravityPendingReply,
  readAntigravityPromptBackgroundActivity,
  readAntigravitySubagentTranscript,
  transcriptToSubagentEntries,
} from "./AntigravityChildWork.ts";

const ROOT = "0a591388-d9d9-439d-a2a0-90932fd25b37";
const CHILD = "0a591388-d9d9-439d-a2a0-90932fd25b38";
const LAUNCH = { role: "Readme Explorer", prompt: "Read README.md and summarize it." };

const read = (
  profileDirectory: string,
  nativeTaskId: string,
  launch: { readonly title: string | null; readonly prompt: string } = {
    title: null,
    prompt: "Readme check",
  },
) =>
  readAntigravityChildWork({
    profileDirectory,
    rootSessionId: ROOT,
    nativeTaskId,
    launch,
    siblings: [],
  });

const makeDetachedChildProfile = Effect.fn("test.makeDetachedChildProfile")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-detached-transcript-" });
  const brain = path.join(profile, "antigravity-acp", "brain");
  const rootSubagents = path.join(brain, ROOT, ".system_generated", "subagents");
  const child = path.join(brain, CHILD, ".system_generated");
  const inbox = path.join(child, "messages");
  const logs = path.join(child, "logs");
  yield* fs.makeDirectory(rootSubagents, { recursive: true });
  yield* fs.makeDirectory(inbox, { recursive: true });
  yield* fs.makeDirectory(logs, { recursive: true });
  yield* fs.writeFileString(
    path.join(rootSubagents, `${CHILD}.json`),
    JSON.stringify({ conversationId: CHILD, subagentDescriptor: { role: LAUNCH.role } }),
  );
  yield* fs.writeFileString(
    path.join(inbox, "launch.json"),
    JSON.stringify({
      sender: ROOT,
      content: LAUNCH.prompt,
      sourceMetadata: {
        tool: { conversationId: ROOT, toolCall: { id: "call_detached", name: "invoke_subagent" } },
      },
    }),
  );
  return { fs, path, profile, transcriptPath: path.join(logs, "transcript.jsonl") };
});

// Shapes as agy 1.5.25 writes them when a server restart or the user's Stop ends a detached child.
const STOPPED_AT = "2026-12-06T23:14:17.452478Z";
const BEFORE_STOP = "2026-12-06T23:14:10Z";
const stopNotice = (reason: string) => ({
  id: "stop-notice",
  recipient: ROOT,
  sender: "system",
  priority: "MESSAGE_PRIORITY_LOW",
  timestamp: STOPPED_AT,
  content: `[Notice] All your subagents and background tasks have been stopped due to ${reason}. If you want a subagent to continue working, it needs to be revived by sending it a new message. If resuming work, please check on status and restart as needed.`,
});
const launchStep = {
  step_index: 0,
  source: "SYSTEM",
  type: "SYSTEM_MESSAGE",
  status: "DONE",
  created_at: "2026-12-06T23:13:53Z",
  content: "Run the task in the background and wait for it.",
};
const taskWake = {
  id: "task-wake",
  sender: `${CHILD}/task-2`,
  recipient: CHILD,
  priority: "MESSAGE_PRIORITY_HIGH",
  timestamp: "2026-12-06T23:14:10.120Z",
  content: "Background task task-2 finished.",
};
type StoppedCase = {
  readonly name: string;
  readonly reason: string;
  readonly lastStep: Readonly<Record<string, unknown>>;
  readonly childMessages?: ReadonlyArray<Readonly<Record<string, unknown>>>;
  readonly unread?: ReadonlyArray<string>;
};
// One row per stopped child seen live; per-shape checks missed each of them.
const STOPPED_CASES: ReadonlyArray<StoppedCase> = [
  {
    name: "a response waiting on the background task the stop killed",
    reason: "user force cancellation",
    lastStep: { step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", created_at: BEFORE_STOP },
    // agy reports the killed task after the notice, at low priority, without waking the child.
    childMessages: [
      {
        id: "task-killed",
        sender: `${CHILD}/task-2`,
        recipient: CHILD,
        priority: "MESSAGE_PRIORITY_LOW",
        timestamp: "2026-12-06T23:14:17.467040Z",
        content: "Background task task-2 was stopped.",
      },
    ],
    unread: ["task-killed"],
  },
  {
    name: "a tool call the stop cut off",
    reason: "user force cancellation",
    lastStep: { step_index: 1, type: "GENERIC", status: "CANCELED", created_at: BEFORE_STOP },
  },
  {
    name: "a response the stop cut off",
    reason: "user force cancellation",
    lastStep: {
      step_index: 1,
      type: "PLANNER_RESPONSE",
      status: "CANCELED",
      created_at: BEFORE_STOP,
    },
  },
  {
    name: "a dequeued wake it never answered",
    reason: "server restart",
    lastStep: {
      step_index: 1,
      source: "SYSTEM",
      type: "SYSTEM_MESSAGE",
      status: "DONE",
      created_at: BEFORE_STOP,
      content: `<SYSTEM_MESSAGE>[Message] sender=${CHILD}/task-2 priority=MESSAGE_PRIORITY_HIGH content=Background task task-2 finished.</SYSTEM_MESSAGE>`,
    },
    childMessages: [taskWake],
  },
];

/** A detached child launched by ROOT as `call_child`, with the given transcript tail and inboxes. */
const detachedChildProfile = (input: {
  readonly lastStep: Readonly<Record<string, unknown>>;
  readonly childMessages?: ReadonlyArray<Readonly<Record<string, unknown>>>;
  readonly unread?: ReadonlyArray<string>;
  readonly parentMessages?: ReadonlyArray<Readonly<Record<string, unknown>>>;
}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-stopped-" });
    const write = (segments: ReadonlyArray<string>, body: string) => {
      const file = path.join(profile, "antigravity-acp", "brain", ...segments);
      return fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, body)));
    };
    yield* write(
      [ROOT, ".system_generated", "subagents", `${CHILD}.json`],
      JSON.stringify({
        conversationId: CHILD,
        subagentDescriptor: { typeName: "self", role: "self" },
        state: "SUBAGENT_STATE_ALIVE",
      }),
    );
    const childMessages = [
      {
        id: "launch",
        sender: ROOT,
        recipient: CHILD,
        priority: "MESSAGE_PRIORITY_HIGH",
        timestamp: "2026-12-06T23:13:53.264Z",
        content: launchStep.content,
        sourceMetadata: {
          tool: {
            conversationId: ROOT,
            toolCall: {
              id: "call_child",
              name: "invoke_subagent",
              argumentsJson: JSON.stringify({ Role: "self", Prompt: launchStep.content }),
            },
          },
        },
      },
      ...(input.childMessages ?? []),
    ];
    for (const message of childMessages) {
      yield* write(
        [CHILD, ".system_generated", "messages", `${String(message.id)}.json`],
        JSON.stringify(message),
      );
    }
    const unread = new Set(input.unread ?? []);
    yield* write(
      [CHILD, ".system_generated", "messages", "read.json"],
      JSON.stringify(
        Object.fromEntries(
          childMessages.map((message) => [String(message.id), !unread.has(String(message.id))]),
        ),
      ),
    );
    yield* write(
      [CHILD, ".system_generated", "logs", "transcript.jsonl"],
      [launchStep, input.lastStep].map((step) => `${JSON.stringify(step)}\n`).join(""),
    );
    for (const message of input.parentMessages ?? []) {
      yield* write(
        [ROOT, ".system_generated", "messages", `${String(message.id)}.json`],
        JSON.stringify(message),
      );
    }
    return profile;
  });

/** The child's launch call ids each reader still counts as at work. */
const childAtWork = (profileDirectory: string) =>
  Effect.all([
    readAntigravityChildrenAtWork({
      profileDirectory,
      rootSessionId: ROOT,
      toolCallIds: ["call_child"],
    }),
    readAntigravityDetachedChildrenAtWork({ profileDirectory, rootSessionId: ROOT }).pipe(
      Effect.map((children) => children.map((child) => child.nativeTaskId)),
    ),
  ]);
const AT_WORK = [["call_child"], ["call_child"]];
const STOPPED = [[], []];

it.layer(NodeServices.layer)("AntigravityChildWork", (it) => {
  it.effect("parses flat and batched invoke_subagent launch inputs", () =>
    Effect.sync(() => {
      const single = antigravitySubagentLaunches({ Role: LAUNCH.role, Prompt: LAUNCH.prompt });
      expect(single).toEqual([LAUNCH]);
      expect(describeAntigravitySubagentLaunches(single!)).toEqual({
        title: LAUNCH.role,
        prompt: LAUNCH.prompt,
      });

      const batch = antigravitySubagentLaunches({
        Subagents: [
          { Role: LAUNCH.role, Prompt: LAUNCH.prompt },
          { Role: "Line Counter", Prompt: "Count lines in README.md" },
        ],
      });
      expect(describeAntigravitySubagentLaunches(batch!)).toEqual({
        title: "Readme Explorer, Line Counter",
        prompt: `${LAUNCH.role}\n${LAUNCH.prompt}\n\nLine Counter\nCount lines in README.md`,
      });
    }),
  );

  it.effect("reads detached agy 1.5 JSON subagent records without touching SQLite databases", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-detached-" });
      const sibling = "0a591388-d9d9-439d-a2a0-90932fd25b39";
      const writeJson = (segments: ReadonlyArray<string>, value: unknown) => {
        const file = path.join(profile, "antigravity-acp", "brain", ...segments);
        return fs
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(file, JSON.stringify(value))));
      };
      const writeTranscript = (conversationId: string, lines: ReadonlyArray<unknown>) => {
        const file = path.join(
          profile,
          "antigravity-acp",
          "brain",
          conversationId,
          ".system_generated",
          "logs",
          "transcript.jsonl",
        );
        return fs
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(
            Effect.andThen(
              fs.writeFileString(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`),
            ),
          );
      };

      yield* writeJson([ROOT, ".system_generated", "subagents", `${CHILD}.json`], {
        conversationId: CHILD,
        subagentDescriptor: { typeName: "research", role: LAUNCH.role },
      });
      yield* writeJson([CHILD, ".system_generated", "messages", "launch.json"], {
        sender: ROOT,
        content: LAUNCH.prompt,
        sourceMetadata: {
          tool: {
            conversationId: ROOT,
            toolCall: {
              id: "call_11340266277043349041",
              name: "invoke_subagent",
              argumentsJson: JSON.stringify({
                TypeName: "research",
                Role: LAUNCH.role,
                Prompt: LAUNCH.prompt,
              }),
            },
          },
        },
      });
      yield* writeJson([CHILD, ".system_generated", "messages", "read.json"], { launch: true });
      yield* writeTranscript(CHILD, [
        {
          step_index: 0,
          type: "SYSTEM_MESSAGE",
          status: "DONE",
          content: `<SYSTEM_MESSAGE>\n[Message] sender=${ROOT} content=${LAUNCH.prompt}\n</SYSTEM_MESSAGE>`,
        },
        {
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          tool_calls: [{ name: "read_file", args: { Path: '"/project/README.md"' } }],
        },
        {
          step_index: 2,
          type: "GENERIC",
          status: "DONE",
          content: "2: MAGIC_TOKEN=probe-38478-ok",
        },
      ]);

      yield* writeJson([ROOT, ".system_generated", "subagents", `${sibling}.json`], {
        conversationId: sibling,
        subagentDescriptor: { typeName: "research", role: "Line Counter" },
      });
      yield* writeJson([sibling, ".system_generated", "messages", "launch.json"], {
        sender: ROOT,
        content: "Count lines in README.md",
        sourceMetadata: {
          tool: {
            toolCall: { id: "call_22340266277043349042", name: "invoke_subagent" },
          },
        },
      });
      yield* writeJson([sibling, ".system_generated", "messages", "followup.json"], {
        sender: ROOT,
        content: "Also check LICENSE",
        sourceMetadata: {
          tool: {
            toolCall: { id: "call_followup", name: "send_message" },
          },
        },
      });

      const [first, ...firstRest] = yield* read(profile, "call_11340266277043349041", {
        title: LAUNCH.role,
        prompt: LAUNCH.prompt,
      });
      expect(firstRest).toEqual([]);
      expect(first).toMatchObject({
        conversationId: CHILD,
        role: LAUNCH.role,
        prompt: LAUNCH.prompt,
        truncated: false,
      });
      expect(first?.steps?.map((step) => step.text ?? step.toolCalls[0]?.name)).toEqual([
        "read_file",
        "2: MAGIC_TOKEN=probe-38478-ok",
      ]);
      expect(first?.steps?.[0]?.toolCalls[0]?.input).toBe('{"Path":"/project/README.md"}');

      const [second] = yield* read(profile, "call_22340266277043349042", {
        title: "Line Counter",
        prompt: "Count lines in README.md",
      });
      expect(second).toEqual({
        conversationId: sibling,
        role: "Line Counter",
        prompt: "Count lines in README.md",
        steps: null,
        truncated: false,
      });

      expect(yield* read(profile, "call_unknown")).toEqual([]);
      expect(yield* read(profile, "call_followup")).toEqual([]);

      yield* writeJson([sibling, ".system_generated", "messages", "dup.json"], {
        sender: ROOT,
        content: LAUNCH.prompt,
        sourceMetadata: {
          tool: {
            toolCall: { id: "call_11340266277043349041", name: "invoke_subagent" },
          },
        },
      });
      expect(yield* read(profile, "call_11340266277043349041")).toEqual([]);
    }),
  );

  it.effect("does not follow a child transcript symlink outside the profile", () =>
    Effect.gen(function* () {
      const { fs, path, profile, transcriptPath } = yield* makeDetachedChildProfile();
      const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-outside-" });
      const transcript = path.join(outside, "transcript.jsonl");
      yield* fs.writeFileString(
        transcript,
        JSON.stringify({ step_index: 0, type: "GENERIC", content: "outside" }) + "\n",
      );
      yield* fs.symlink(transcript, transcriptPath);

      const [child] = yield* read(profile, "call_detached");
      expect(child?.conversationId).toBe(CHILD);
      expect(child?.steps).toBeNull();
    }),
  );

  it.effect("reads only complete lines from the bounded detached transcript tail", () =>
    Effect.gen(function* () {
      const { fs, profile, transcriptPath } = yield* makeDetachedChildProfile();
      const filler = JSON.stringify({
        step_index: 0,
        type: "VIEW_FILE",
        status: "DONE",
        content: "x".repeat(10_000),
      });
      const lastLine =
        JSON.stringify({ step_index: 3, type: "GENERIC", content: "marker 4242 found" }) + "\n";
      yield* fs.writeFileString(
        transcriptPath,
        `${Array(40).fill(filler).join("\n")}\n${lastLine}`,
      );
      const [child] = yield* read(profile, "call_detached");
      expect(child?.truncated).toBe(true);
      expect(child?.steps?.length).toBeLessThan(40);
      expect(child?.steps?.at(-1)?.text).toBe("marker 4242 found");
      expect(child?.steps?.[0]?.text?.length).toBeLessThanOrEqual(4_001);

      const step = { step_index: 2, type: "VIEW_FILE", content: "" };
      const remaining = 256 * 1024 - Buffer.byteLength(JSON.stringify(step) + "\n" + lastLine);
      const firstLine = JSON.stringify({
        ...step,
        content: "é".repeat(Math.floor(remaining / 2)) + "x".repeat(remaining % 2),
      });
      yield* fs.writeFileString(transcriptPath, `${filler}\n${firstLine}\n${lastLine}`);
      const [alignedChild] = yield* read(profile, "call_detached");
      expect(alignedChild).toMatchObject({ truncated: true, steps: [{ index: 2 }, { index: 3 }] });

      const paddedLine = firstLine.padEnd(firstLine.length + Buffer.byteLength(lastLine) + 1);
      yield* fs.writeFileString(transcriptPath, filler + paddedLine);
      const [undelimitedChild] = yield* read(profile, "call_detached");
      expect(undelimitedChild).toMatchObject({ truncated: true, steps: [] });
    }),
  );

  it.effect("counts a detached child killed before it reported as no longer at work", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-killed-" });
      const killed = "0a591388-d9d9-439d-a2a0-90932fd25b39";
      const writeJson = (segments: ReadonlyArray<string>, value: unknown) => {
        const file = path.join(profile, "antigravity-acp", "brain", ...segments);
        return fs
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(file, JSON.stringify(value))));
      };
      const child = (conversationId: string, state: string, callId: string) =>
        Effect.all([
          writeJson([ROOT, ".system_generated", "subagents", `${conversationId}.json`], {
            conversationId,
            subagentDescriptor: { typeName: "research", role: LAUNCH.role },
            state,
          }),
          writeJson([conversationId, ".system_generated", "messages", "launch.json"], {
            sender: ROOT,
            content: LAUNCH.prompt,
            sourceMetadata: {
              tool: { conversationId: ROOT, toolCall: { id: callId, name: "invoke_subagent" } },
            },
          }),
        ]);

      yield* child(CHILD, "SUBAGENT_STATE_ALIVE", "call_alive");
      yield* child(killed, "SUBAGENT_STATE_KILLED", "call_killed");

      expect(
        yield* readAntigravityChildrenAtWork({
          profileDirectory: profile,
          rootSessionId: ROOT,
          toolCallIds: ["call_alive", "call_killed"],
        }),
      ).toEqual(["call_alive"]);
    }),
  );

  it.effect("counts a detached child the runtime reported idle as no longer at work", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-idle-" });
      const writeJson = (segments: ReadonlyArray<string>, value: unknown) => {
        const file = path.join(profile, "antigravity-acp", "brain", ...segments);
        return fs
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(file, JSON.stringify(value))));
      };

      // Shapes as agy 1.5.19 writes them when a `self` child ends its turn without send_message:
      // the record stays ALIVE and the parent's inbox gets a `system` notice naming the child.
      yield* writeJson([ROOT, ".system_generated", "subagents", `${CHILD}.json`], {
        conversationId: CHILD,
        subagentDescriptor: { typeName: "self", role: "self" },
        state: "SUBAGENT_STATE_ALIVE",
      });
      yield* writeJson([CHILD, ".system_generated", "messages", "launch.json"], {
        sender: ROOT,
        content: "Reply directly with PONG. Do not call send_message.",
        sourceMetadata: {
          tool: { conversationId: ROOT, toolCall: { id: "call_idle", name: "invoke_subagent" } },
        },
      });
      yield* writeJson([ROOT, ".system_generated", "messages", "idle.json"], {
        id: "idle",
        recipient: ROOT,
        sender: "system",
        priority: "MESSAGE_PRIORITY_HIGH",
        content: `Subagent ${CHILD} has gone idle. This was the subagent's most recent response: PONG`,
        sourceMetadata: {
          conversationId: CHILD,
          stepIndex: 1,
          rootConversationId: ROOT,
          contentKind: "CONTENT_KIND_CONVERSATION",
        },
      });

      expect(
        yield* readAntigravityChildrenAtWork({
          profileDirectory: profile,
          rootSessionId: ROOT,
          toolCallIds: ["call_idle"],
        }),
      ).toEqual([]);
    }),
  );

  it.effect(
    "reads legacy disk-backed swarm worker transcripts and tracks working vs parked or killed members",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-swarm-disk-" });
        const workerOne = "11111111-1111-4000-8000-111111111111";
        const workerTwo = "22222222-2222-4000-8000-222222222222";
        const workerKilled = "33333333-3333-4000-8000-333333333333";
        const writeFile = (segments: ReadonlyArray<string>, body: string) => {
          const file = path.join(profile, "antigravity-acp", "brain", ...segments);
          return fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(file, body)));
        };
        const writeWorker = (
          convId: string,
          name: string,
          callId: string,
          args: Record<string, unknown>,
          reply: string,
        ) =>
          Effect.all([
            writeFile(
              [ROOT, ".system_generated", "subagents", `${convId}.json`],
              JSON.stringify({
                conversationId: convId,
                subagentDescriptor: { typeName: "self", role: `Swarm Worker (${name})` },
                state: "SUBAGENT_STATE_ALIVE",
              }),
            ),
            writeFile(
              [convId, ".system_generated", "messages", "launch.json"],
              JSON.stringify({
                sender: ROOT,
                content: `Task for ${name}`,
                sourceMetadata: {
                  tool: {
                    conversationId: ROOT,
                    toolCall: { id: callId, name: "swarm", argumentsJson: JSON.stringify(args) },
                  },
                },
              }),
            ),
            writeFile(
              [convId, ".system_generated", "logs", "transcript.jsonl"],
              `${JSON.stringify({ step_index: 0, type: "PLANNER_RESPONSE", status: "DONE", content: reply })}\n`,
            ),
          ]);

        const batchArgs = {
          action: "add",
          name: "shard",
          brief: "Inspect shard",
          tasks: ["First shard", "Second shard"],
        };
        yield* writeWorker(workerOne, "shard-1", "call_batch", batchArgs, "shard-1 finished");
        yield* writeWorker(workerTwo, "shard-2", "call_batch", batchArgs, "shard-2 working");
        yield* writeWorker(
          workerKilled,
          "retired",
          "call_retired",
          { action: "add", name: "retired", brief: "Old task" },
          "stopped",
        );
        yield* writeFile(
          [ROOT, ".system_generated", "swarm", "members.json"],
          JSON.stringify({
            title: "Shard audit",
            members: {
              coordinator: { conversation_id: ROOT, role: "coordinator", wake_mode: "mentions" },
              "shard-1": { conversation_id: workerOne, role: "worker", wake_mode: "mentions" },
              "shard-2": { conversation_id: workerTwo, role: "worker", wake_mode: "working" },
              retired: {
                conversation_id: workerKilled,
                role: "worker",
                desired_state: "KILLED",
                phase: "KILLED",
                wake_mode: "working",
              },
            },
          }),
        );

        // shard-1 is parked on mentions and retired is killed; only shard-2 keeps call_batch active.
        expect(
          yield* readAntigravityChildrenAtWork({
            profileDirectory: profile,
            rootSessionId: ROOT,
            toolCallIds: ["call_batch", "call_retired"],
          }),
        ).toEqual(["call_batch"]);

        const batchChildren = yield* read(profile, "call_batch");
        expect(batchChildren.map((child) => [child.role, child.prompt])).toEqual([
          ["@shard-1", "Inspect shard\n\nFirst shard"],
          ["@shard-2", "Inspect shard\n\nSecond shard"],
        ]);
        expect(batchChildren[0]?.steps?.[0]?.text).toBe("shard-1 finished");

        expect(antigravitySubagentLaunches({ action: "add", name: "w", n: 1e9 })).toHaveLength(64);
      }),
  );

  it.effect("shares one transcript budget across the batch", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-budget-" });
      const writeJson = (segments: ReadonlyArray<string>, value: unknown) => {
        const file = path.join(profile, "antigravity-acp", "brain", ...segments);
        return fs
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(file, JSON.stringify(value))));
      };
      const filler = JSON.stringify({
        step_index: 0,
        type: "VIEW_FILE",
        status: "DONE",
        content: "x".repeat(1_000),
      });
      const transcript = `${Array.from({ length: 300 }, () => filler).join("\n")}\n`;
      for (let i = 0; i < 16; i += 1) {
        const childId = `0a591388-d9d9-439d-a2a0-90932fd25b${(0x40 + i).toString(16)}`;
        yield* writeJson([ROOT, ".system_generated", "subagents", `${childId}.json`], {
          conversationId: childId,
          subagentDescriptor: { typeName: "swarm", role: `Swarm Worker (worker-${i + 1})` },
        });
        yield* writeJson([childId, ".system_generated", "messages", "launch.json"], {
          sender: ROOT,
          content: LAUNCH.prompt,
          sourceMetadata: {
            tool: {
              conversationId: ROOT,
              toolCall: {
                id: "call-a",
                name: "swarm",
                argumentsJson: JSON.stringify({
                  action: "add",
                  name: "worker",
                  brief: LAUNCH.prompt,
                  n: 16,
                }),
              },
            },
          },
        });
        const transcriptPath = path.join(
          profile,
          "antigravity-acp",
          "brain",
          childId,
          ".system_generated",
          "logs",
          "transcript.jsonl",
        );
        yield* fs.makeDirectory(path.dirname(transcriptPath), { recursive: true });
        yield* fs.writeFileString(transcriptPath, transcript);
      }
      const children = yield* read(profile, "call-a");
      expect(children).toHaveLength(16);
      expect(children.every((child) => child.truncated)).toBe(true);
      expect(JSON.stringify(children).length).toBeLessThan(600 * 1024);
    }),
  );

  it.effect(
    "keeps tracking detached children and unread wakes past 256 inbox messages and 64 killed records",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-long-session-" });
        const writeJson = (segments: ReadonlyArray<string>, value: unknown) => {
          const file = path.join(profile, "antigravity-acp", "brain", ...segments);
          return fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(file, JSON.stringify(value))));
        };

        yield* writeJson([ROOT, ".system_generated", "subagents", `${CHILD}.json`], {
          conversationId: CHILD,
          subagentDescriptor: { typeName: "research", role: LAUNCH.role },
          state: "SUBAGENT_STATE_ALIVE",
        });
        yield* writeJson([CHILD, ".system_generated", "messages", "launch.json"], {
          sender: ROOT,
          timestamp: "2026-12-08T16:35:29.000Z",
          content: LAUNCH.prompt,
          sourceMetadata: {
            tool: {
              conversationId: ROOT,
              toolCall: {
                id: "call_alive",
                name: "invoke_subagent",
                argumentsJson: JSON.stringify({ Role: LAUNCH.role, Prompt: LAUNCH.prompt }),
              },
            },
          },
        });
        const transcriptFile = path.join(
          profile,
          "antigravity-acp",
          "brain",
          CHILD,
          ".system_generated",
          "logs",
          "transcript.jsonl",
        );
        yield* fs.makeDirectory(path.dirname(transcriptFile), { recursive: true });
        yield* fs.writeFileString(
          transcriptFile,
          `${JSON.stringify({
            step_index: 1,
            type: "PLANNER_RESPONSE",
            status: "DONE",
            content: "Audit complete.",
          })}\n`,
        );

        // 65 historical killed subagent records exceed the legacy 64-record ceiling.
        yield* Effect.forEach(
          Array.from({ length: 65 }, (_, index) => index),
          (index) => {
            const killedId = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
            return writeJson([ROOT, ".system_generated", "subagents", `${killedId}.json`], {
              conversationId: killedId,
              subagentDescriptor: { typeName: "research", role: `Old ${index}` },
              state: "SUBAGENT_STATE_KILLED",
            });
          },
          { concurrency: 16 },
        );

        // 260 historical read root inbox messages exceed the legacy 256-message ceiling.
        const readReceipts: Record<string, boolean> = {};
        yield* Effect.forEach(
          Array.from({ length: 260 }, (_, index) => index),
          (index) => {
            const id = `msg-${index}`;
            readReceipts[id] = true;
            return writeJson([ROOT, ".system_generated", "messages", `${id}.json`], {
              id,
              sender: `${ROOT}/task-${index}`,
              priority: "MESSAGE_PRIORITY_LOW",
              timestamp: "2026-12-08T16:00:00.000Z",
            });
          },
          { concurrency: 16 },
        );
        yield* writeJson([ROOT, ".system_generated", "messages", "read.json"], readReceipts);

        expect(
          yield* readAntigravityChildrenAtWork({
            profileDirectory: profile,
            rootSessionId: ROOT,
            toolCallIds: ["call_alive"],
          }),
        ).toEqual(["call_alive"]);
        expect(
          yield* readAntigravityDetachedChildrenAtWork({
            profileDirectory: profile,
            rootSessionId: ROOT,
          }),
        ).toEqual([
          {
            nativeTaskId: "call_alive",
            childSessionId: CHILD,
            title: LAUNCH.role,
            prompt: LAUNCH.prompt,
          },
        ]);
        const childWork = yield* read(profile, "call_alive", {
          title: LAUNCH.role,
          prompt: LAUNCH.prompt,
        });
        expect(childWork[0]?.steps?.map((step) => step.text)).toEqual(["Audit complete."]);

        // An unread high-priority wake past 260 read messages still holds the turn open.
        yield* writeJson([ROOT, ".system_generated", "messages", "wake-high.json"], {
          id: "wake-high",
          sender: `${ROOT}/task-wake`,
          priority: "MESSAGE_PRIORITY_HIGH",
          timestamp: "2026-12-08T16:36:00.000Z",
        });
        expect(
          yield* readAntigravityPendingReply({ profileDirectory: profile, sessionId: ROOT }),
        ).toBe(true);

        // Once the child reports and the wake is marked read, neither remains active.
        yield* writeJson([ROOT, ".system_generated", "messages", "child-report.json"], {
          id: "child-report",
          sender: CHILD,
          priority: "MESSAGE_PRIORITY_HIGH",
          timestamp: "2026-12-08T16:39:44.000Z",
          content: "Final report",
        });
        readReceipts["wake-high"] = true;
        readReceipts["child-report"] = true;
        yield* writeJson([ROOT, ".system_generated", "messages", "read.json"], readReceipts);

        expect(
          yield* readAntigravityChildrenAtWork({
            profileDirectory: profile,
            rootSessionId: ROOT,
            toolCallIds: ["call_alive"],
          }),
        ).toEqual([]);
        expect(
          yield* readAntigravityDetachedChildrenAtWork({
            profileDirectory: profile,
            rootSessionId: ROOT,
          }),
        ).toEqual([]);
        expect(
          yield* readAntigravityPendingReply({ profileDirectory: profile, sessionId: ROOT }),
        ).toBe(false);
      }),
  );
  it.effect(
    "detects unread high-priority inbox wakes and trailing waking SYSTEM_MESSAGE steps",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-pending-reply-" });
        const write = (segments: ReadonlyArray<string>, body: string) => {
          const file = path.join(
            profile,
            "antigravity-acp",
            "brain",
            ROOT,
            ".system_generated",
            ...segments,
          );
          return fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(file, body)));
        };
        const pending = () =>
          readAntigravityPendingReply({ profileDirectory: profile, sessionId: ROOT });

        expect(yield* pending()).toBe(false);
        expect(
          yield* readAntigravityPendingReply({ profileDirectory: profile, sessionId: "../escape" }),
        ).toBe(false);

        yield* write(
          ["messages", "low-1.json"],
          JSON.stringify({ id: "low-1", priority: "MESSAGE_PRIORITY_LOW", sender: "system" }),
        );
        expect(yield* pending()).toBe(false);

        yield* write(
          ["messages", "high-1.json"],
          JSON.stringify({
            id: "high-1",
            priority: "MESSAGE_PRIORITY_HIGH",
            sender: `${ROOT}/task-1`,
          }),
        );
        expect(yield* pending()).toBe(true);

        yield* write(["messages", "read.json"], JSON.stringify({ "high-1": true }));
        yield* write(
          ["logs", "transcript.jsonl"],
          `${JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", content: "Done." })}\n`,
        );
        expect(yield* pending()).toBe(false);

        const filler = JSON.stringify({
          step_index: 0,
          type: "GENERIC",
          status: "DONE",
          content: "x".repeat(8_000),
        });
        yield* write(
          ["logs", "transcript.jsonl"],
          `${Array.from({ length: 12 }, () => filler).join("\n")}\n${JSON.stringify({
            step_index: 2,
            type: "SYSTEM_MESSAGE",
            status: "DONE",
            content: "priority=MESSAGE_PRIORITY_HIGH task-2 finished",
          })}\n`,
        );
        expect(yield* pending()).toBe(true);

        yield* write(
          ["logs", "transcript.jsonl"],
          `${JSON.stringify({
            step_index: 3,
            type: "SYSTEM_MESSAGE",
            status: "DONE",
            content: "priority=MESSAGE_PRIORITY_LOW server restart notice",
          })}\n`,
        );
        expect(yield* pending()).toBe(false);

        yield* write(["messages", "read.json"], "{not json");
        expect(yield* pending()).toBe(false);

        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-pending-outside-" });
        const external = path.join(outside, "transcript.jsonl");
        yield* fs.writeFileString(
          external,
          `${JSON.stringify({ step_index: 4, type: "SYSTEM_MESSAGE", status: "DONE", content: "priority=MESSAGE_PRIORITY_HIGH" })}\n`,
        );
        const transcriptPath = path.join(
          profile,
          "antigravity-acp",
          "brain",
          ROOT,
          ".system_generated",
          "logs",
          "transcript.jsonl",
        );
        yield* fs.remove(transcriptPath);
        yield* fs.symlink(external, transcriptPath);
        expect(yield* pending()).toBe(false);
      }),
  );

  it("maps Antigravity child transcript steps into standard thinking, tool, user, assistant, and error entries", () => {
    const transcript = [
      // Step 0 launch envelope is skipped (already projected as the child thread prompt).
      {
        step_index: 0,
        source: "SYSTEM",
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-11-26T01:33:44Z",
        content:
          "The following is a <SYSTEM_MESSAGE>...\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=2026-11-26T01:33:44Z sender=root priority=MESSAGE_PRIORITY_HIGH content=Read README.md and fix the typo\n</SYSTEM_MESSAGE>",
      },
      {
        step_index: 1,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-11-26T01:33:45Z",
        thinking: "Inspect README.md first and check lines.",
        tool_calls: [
          { name: "read_file", args: { Path: '"/project/README.md"' } },
          {
            name: "edit_file",
            args: {
              Path: '"/project/README.md"',
              Target: '"teh"',
              Replacement: '"the"',
            },
          },
          {
            name: "run_command",
            args: {
              CommandLine: '"npm test"',
              Cwd: '"/project"',
              toolSummary: '"Run tests"',
            },
          },
          {
            name: "grep_search",
            args: { Query: '"marker"', SearchPath: '"/project/src"' },
          },
          {
            name: "search_web",
            args: { query: '"antigravity acp"' },
          },
          {
            name: "read_url_content",
            args: { Url: '"https://example.com/docs"' },
          },
        ],
      },
      {
        step_index: 2,
        source: "MODEL",
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-11-26T01:33:46Z",
        content:
          "Created At: 2026-11-26T02:33:46+01:00\nCompleted At: 2026-11-26T02:33:47+01:00\n1: teh readme",
      },
      {
        step_index: 3,
        source: "MODEL",
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-11-26T01:33:47Z",
        content: "Edited README.md",
      },
      {
        step_index: 4,
        source: "MODEL",
        type: "GENERIC",
        status: "ERROR",
        created_at: "2026-11-26T01:33:48Z",
        error: "Command exited with code 1",
        content:
          "Created At: 2026-11-26T02:33:48+01:00\nEncountered error in step execution: Command exited with code 1",
      },
      {
        step_index: 5,
        source: "MODEL",
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-11-26T01:33:49Z",
        content: "src/index.ts:10:marker",
      },
      {
        step_index: 6,
        source: "MODEL",
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-11-26T01:33:50Z",
        content: "See https://example.com/acp",
      },
      // Step 7 intentionally omitted for read_url_content to verify live in_progress vs finalized interrupted.
      // Internal harness reminders are skipped; inter-agent [Message] updates become user_message.
      {
        step_index: 8,
        source: "SYSTEM",
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        content:
          "The following is a <SYSTEM_MESSAGE>...\n\n<SYSTEM_MESSAGE>\nReminder: work efficiently.\n</SYSTEM_MESSAGE>",
      },
      {
        step_index: 9,
        source: "SYSTEM",
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-11-26T01:33:52Z",
        content:
          "The following is a <SYSTEM_MESSAGE>...\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=2026-11-26T01:33:52Z sender=root priority=MESSAGE_PRIORITY_HIGH content=Also check CHANGELOG.md\n</SYSTEM_MESSAGE>",
      },
      { step_index: 10, source: "SYSTEM", type: "CHECKPOINT", status: "DONE" },
      {
        step_index: 11,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-11-26T01:33:55Z",
        content: "Fixed the typo in README.md and checked CHANGELOG.md.",
      },
      {
        step_index: 12,
        source: "SYSTEM",
        type: "ERROR_MESSAGE",
        status: "ERROR",
        error: "Transient warning",
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n");

    const live = transcriptToSubagentEntries(transcript, {
      prompt: "Read README.md and fix the typo",
      finalize: false,
    });
    expect(live.map((entry) => entry.kind)).toEqual([
      "reasoning",
      "tool",
      "tool",
      "tool",
      "tool",
      "tool",
      "tool",
      "user_message",
      "assistant_message",
      "error",
    ]);

    const reasoning = live[0];
    expect(reasoning?.kind === "reasoning" && reasoning.text).toBe(
      "Inspect README.md first and check lines.",
    );
    const readTool = live[1];
    expect(readTool?.kind === "tool" && readTool.toolCall).toMatchObject({
      kind: "read",
      status: "completed",
      data: {
        locations: [{ path: "/project/README.md" }],
        rawOutput: "1: teh readme",
      },
    });
    const editTool = live[2];
    expect(editTool?.kind === "tool" && editTool.toolCall).toMatchObject({
      kind: "edit",
      status: "completed",
      data: {
        locations: [{ path: "/project/README.md" }],
        content: [{ type: "diff", path: "/project/README.md", oldText: "teh", newText: "the" }],
      },
    });
    const execTool = live[3];
    expect(execTool?.kind === "tool" && execTool.toolCall).toMatchObject({
      kind: "execute",
      status: "failed",
      command: "npm test",
      title: "Run tests",
      data: { rawOutput: "Command exited with code 1" },
    });
    const grepTool = live[4];
    expect(grepTool?.kind === "tool" && grepTool.toolCall).toMatchObject({
      kind: "search",
      status: "completed",
      data: {
        rawInput: { query: "marker", pattern: "marker", path: "/project/src" },
        locations: [{ path: "/project/src" }],
      },
    });
    const webSearchTool = live[5];
    expect(webSearchTool?.kind === "tool" && webSearchTool.toolCall).toMatchObject({
      kind: "search",
      title: "Web search",
      status: "completed",
    });
    const pendingFetchLive = live[6];
    expect(pendingFetchLive?.kind === "tool" && pendingFetchLive.toolCall.status).toBe(
      "inProgress",
    );
    const followUpUser = live[7];
    expect(followUpUser?.kind === "user_message" && followUpUser.text).toBe(
      "Also check CHANGELOG.md",
    );
    const assistant = live[8];
    expect(assistant?.kind === "assistant_message" && assistant.text).toBe(
      "Fixed the typo in README.md and checked CHANGELOG.md.",
    );

    const finalized = transcriptToSubagentEntries(transcript, {
      prompt: "Read README.md and fix the typo",
      finalize: true,
    });
    const pendingFetchFinal = finalized[6];
    expect(pendingFetchFinal?.kind === "tool" && pendingFetchFinal.projectedStatus).toBe(
      "interrupted",
    );

    const checkpointMidToolTranscript = [
      {
        step_index: 1,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        status: "DONE",
        tool_calls: [{ name: "read_file", args: { Path: JSON.stringify("/project/a.ts") } }],
      },
      { step_index: 2, source: "SYSTEM", type: "CHECKPOINT", status: "DONE" },
      {
        step_index: 3,
        source: "MODEL",
        type: "GENERIC",
        status: "DONE",
        content: "export const a = 1;",
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n");
    const checkpointEntries = transcriptToSubagentEntries(checkpointMidToolTranscript, {
      prompt: "Read a.ts",
    });
    expect(checkpointEntries).toHaveLength(1);
    expect(checkpointEntries[0]?.kind === "tool" && checkpointEntries[0].toolCall).toMatchObject({
      kind: "read",
      status: "completed",
      data: { rawOutput: "export const a = 1;" },
    });
  });

  it.effect(
    "reads detached agy 1.5 and direct childSessionId transcripts via readAntigravitySubagentTranscript",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-transcript-" });
        const write = (segments: ReadonlyArray<string>, body: string) => {
          const file = path.join(profile, "antigravity-acp", "brain", ...segments);
          return fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(file, body)));
        };

        yield* write(
          [ROOT, ".system_generated", "subagents", `${CHILD}.json`],
          JSON.stringify({ conversationId: CHILD, subagentDescriptor: { role: "Researcher" } }),
        );
        yield* write(
          [CHILD, ".system_generated", "messages", "launch.json"],
          JSON.stringify({
            sender: ROOT,
            content: "Check package.json",
            sourceMetadata: {
              tool: {
                toolCall: {
                  id: "call_sub_1",
                  name: "invoke_subagent",
                  argumentsJson: JSON.stringify({
                    Role: "Researcher",
                    Prompt: "Check package.json",
                  }),
                },
              },
            },
          }),
        );
        yield* write(
          [CHILD, ".system_generated", "logs", "transcript.jsonl"],
          [
            {
              step_index: 0,
              type: "SYSTEM_MESSAGE",
              status: "DONE",
              content: "Check package.json",
            },
            {
              step_index: 1,
              type: "PLANNER_RESPONSE",
              status: "DONE",
              thinking: "Reading package.json now.",
              tool_calls: [{ name: "read_file", args: { Path: '"/project/package.json"' } }],
            },
            { step_index: 2, type: "GENERIC", status: "DONE", content: '{"name":"demo"}' },
            {
              step_index: 3,
              type: "PLANNER_RESPONSE",
              status: "DONE",
              content: "Package name is demo.",
            },
          ]
            .map((line) => JSON.stringify(line))
            .join("\n") + "\n",
        );

        const { entries: detached } = yield* readAntigravitySubagentTranscript({
          profileDirectory: profile,
          rootSessionId: ROOT,
          nativeTaskId: "call_sub_1",
          launch: { title: "Researcher", prompt: "Check package.json" },
          siblings: [],
          finalize: false,
        });
        expect(detached.map((entry) => entry.kind)).toEqual([
          "reasoning",
          "tool",
          "assistant_message",
        ]);
        // A lone child's ids and key already name it, so a sibling appearing later renames nothing.
        expect(detached.every((entry) => entry.childKey === CHILD)).toBe(true);
        expect(detached.every((entry) => entry.itemId.startsWith(`${CHILD}:`))).toBe(true);

        // Direct childSessionId fallback works even when no subagents/ inbox record exists (e.g. swarm worker).
        const { entries: direct } = yield* readAntigravitySubagentTranscript({
          profileDirectory: profile,
          rootSessionId: ROOT,
          nativeTaskId: "call_swarm_unknown",
          childSessionId: CHILD,
          launch: { title: "@worker", prompt: "Check package.json" },
          siblings: [],
          finalize: true,
        });
        expect(direct.map((entry) => entry.kind)).toEqual([
          "reasoning",
          "tool",
          "assistant_message",
        ]);

        // A failed result is an error only when the transcript's head was not cut off before it.
        const tail = [
          { step_index: 2, type: "GENERIC", status: "ERROR", error: "Command exited with code 1" },
          { step_index: 3, type: "PLANNER_RESPONSE", status: "DONE", content: "Tests fail." },
        ];
        const cutOffPlanner = {
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          thinking: "x".repeat(300_000),
          tool_calls: [{ name: "run_command", args: { CommandLine: '"npm test"' } }],
        };
        for (const [steps, kinds] of [
          [tail, ["error", "assistant_message"]],
          [[cutOffPlanner, ...tail], ["assistant_message"]],
        ] as const) {
          yield* write(
            [CHILD, ".system_generated", "logs", "transcript.jsonl"],
            steps.map((line) => JSON.stringify(line)).join("\n") + "\n",
          );
          const { entries } = yield* readAntigravitySubagentTranscript({
            profileDirectory: profile,
            rootSessionId: ROOT,
            nativeTaskId: "call_sub_1",
            launch: { title: "Researcher", prompt: "Check package.json" },
            siblings: [],
          });
          expect(entries.map((entry) => entry.kind)).toEqual(kinds);
        }
      }),
  );

  it.effect(
    "counts a detached child a stop notice ended as no longer at work, whatever its last step",
    () =>
      Effect.gen(function* () {
        for (const stopped of STOPPED_CASES) {
          const profile = yield* detachedChildProfile({
            lastStep: stopped.lastStep,
            childMessages: stopped.childMessages ?? [],
            unread: stopped.unread ?? [],
            parentMessages: [stopNotice(stopped.reason)],
          });
          expect(yield* childAtWork(profile), stopped.name).toEqual(STOPPED);
        }
      }),
  );

  it.effect("keeps a detached child the parent revived after the stop notice at work", () =>
    Effect.gen(function* () {
      const revived = yield* detachedChildProfile({
        lastStep: {
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: BEFORE_STOP,
        },
        childMessages: [
          {
            id: "revive",
            sender: ROOT,
            recipient: CHILD,
            priority: "MESSAGE_PRIORITY_HIGH",
            timestamp: "2026-12-06T23:15:02.004Z",
            content: "Pick the task up again.",
          },
        ],
        parentMessages: [stopNotice("user force cancellation")],
      });
      expect(yield* childAtWork(revived)).toEqual(AT_WORK);
    }),
  );

  it.effect(
    "reports active swarm worker transcript progress and open tools, ignoring parked, killed, and coordinator members",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-swarm-activity-" });
        const workerOne = "11111111-1111-4000-8000-111111111111";
        const workerTwo = "22222222-2222-4000-8000-222222222222";
        const brainFile = (segments: ReadonlyArray<string>) =>
          path.join(profile, "antigravity-acp", "brain", ...segments);
        const writeFile = (segments: ReadonlyArray<string>, body: string) => {
          const file = brainFile(segments);
          return fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(file, body)));
        };
        const writeMembers = (members: Record<string, unknown>) =>
          writeFile(
            [ROOT, ".system_generated", "swarm", "members.json"],
            JSON.stringify({ title: "Swarm", members }),
          );
        const writeTranscript = (convId: string, steps: ReadonlyArray<Record<string, unknown>>) =>
          writeFile(
            [convId, ".system_generated", "logs", "transcript.jsonl"],
            `${steps.map((step) => JSON.stringify(step)).join("\n")}\n`,
          );
        const agentStartedAt = Date.parse("2026-12-06T05:00:00Z");
        const plannedAt = "2026-12-06T05:10:00Z";
        const activity = (rootSessionId = ROOT) =>
          readAntigravityPromptBackgroundActivity({
            profileDirectory: profile,
            rootSessionId,
            agentStartedAt,
          });

        // Missing roster or invalid session id fails closed.
        expect(yield* activity()).toBeUndefined();
        expect(yield* activity("../escape")).toBeUndefined();

        // Coordinator, self conversation_id, parked, killed, and stopped members do not count as working.
        yield* writeMembers({
          coordinator: { conversation_id: ROOT, role: "coordinator", wake_mode: "working" },
          selfImpostor: { conversation_id: ROOT, role: "worker", wake_mode: "working" },
          parkedMentions: {
            conversation_id: workerOne,
            role: "worker",
            desired_state: "RUNNING",
            phase: "RUNNING",
            wake_mode: "mentions",
          },
          parkedAnything: {
            conversation_id: workerTwo,
            role: "worker",
            desired_state: "RUNNING",
            phase: "RUNNING",
            wake_mode: "anything",
          },
          killedFlag: {
            conversation_id: "33333333-3333-4000-8000-333333333333",
            role: "worker",
            killed: true,
            wake_mode: "working",
          },
          killedPhase: {
            conversation_id: "44444444-4444-4000-8000-444444444444",
            role: "worker",
            desired_state: "KILLED",
            phase: "KILLED",
            wake_mode: "working",
          },
          stopped: {
            conversation_id: "55555555-5555-4000-8000-555555555555",
            role: "worker",
            desired_state: "STOPPED",
            phase: "STOPPED",
            wake_mode: "working",
          },
        });
        expect(yield* activity()).toBeUndefined();

        // A working worker without a transcript yet reports a deterministic baseline token.
        yield* writeMembers({
          coordinator: { conversation_id: ROOT, role: "coordinator", wake_mode: "mentions" },
          worker: {
            conversation_id: workerOne,
            role: "worker",
            desired_state: "RUNNING",
            phase: "RUNNING",
            wake_mode: "working",
          },
        });
        const initial = yield* activity();
        expect(initial).toEqual({
          holdsDeadline: false,
          progressTokens: [`${workerOne}:0:-1`],
        });

        // A worker marked SUBAGENT_STATE_KILLED in subagents/ is excluded even if members.json lags.
        yield* writeFile(
          [ROOT, ".system_generated", "subagents", `${workerOne}.json`],
          JSON.stringify({ conversationId: workerOne, state: "SUBAGENT_STATE_KILLED" }),
        );
        expect(yield* activity()).toBeUndefined();

        // Mark worker alive again and verify transcript growth updates progressToken.
        yield* writeFile(
          [ROOT, ".system_generated", "subagents", `${workerOne}.json`],
          JSON.stringify({ conversationId: workerOne, state: "SUBAGENT_STATE_ALIVE" }),
        );
        yield* writeTranscript(workerOne, [
          { step_index: 0, type: "PLANNER_RESPONSE", status: "DONE", content: "Investigating" },
        ]);
        const afterStep0 = yield* activity();
        expect(afterStep0?.holdsDeadline).toBe(false);
        expect(afterStep0?.progressTokens).not.toEqual(initial?.progressTokens);

        // Single open tool call sets holdsDeadline: true.
        yield* writeTranscript(workerOne, [
          {
            step_index: 1,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [{ name: "run_command", args: { CommandLine: '"vp test"' } }],
          },
        ]);
        const withOpenTool = yield* activity();
        expect(withOpenTool?.holdsDeadline).toBe(true);
        expect(withOpenTool?.progressTokens).not.toEqual(afterStep0?.progressTokens);

        // Parallel [read_file, run_command] with one GENERIC DONE still has run_command open.
        yield* writeTranscript(workerOne, [
          {
            step_index: 2,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [
              { name: "read_file", args: { Path: '"/project/a.ts"' } },
              { name: "run_command", args: { CommandLine: '"vp test"' } },
            ],
          },
          { step_index: 3, type: "GENERIC", status: "DONE", content: "file contents" },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(true);

        // A RUNNING tool result step also holds the deadline.
        yield* writeTranscript(workerOne, [
          {
            step_index: 2,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [{ name: "run_command", args: { CommandLine: '"vp test"' } }],
          },
          { step_index: 3, type: "GENERIC", status: "RUNNING", content: "running..." },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(true);

        // Completed tool calls and swarm_wait do not hold the deadline indefinitely.
        yield* writeTranscript(workerOne, [
          {
            step_index: 2,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [
              { name: "post_message", args: { text: '"@coordinator done"' } },
              { name: "swarm_wait", args: { since: 5 } },
            ],
          },
          { step_index: 3, type: "GENERIC", status: "DONE", content: "posted #6" },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(false);

        // A running swarm_wait result pairs with the swarm_wait call and does not hold.
        yield* writeTranscript(workerOne, [
          {
            step_index: 4,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [{ name: "swarm_wait", args: { since: 6 } }],
          },
          { step_index: 5, type: "GENERIC", status: "RUNNING" },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(false);

        // A running result whose planner is beyond the read tail is not known to be an open tool.
        yield* writeTranscript(workerOne, [
          {
            step_index: 4,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            content: "x".repeat(300 * 1024),
            tool_calls: [{ name: "swarm_wait", args: { since: 6 } }],
          },
          { step_index: 5, type: "GENERIC", status: "RUNNING" },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(false);

        // A finished swarm_wait does not stand in for the run_command still open beside it.
        yield* writeTranscript(workerOne, [
          {
            step_index: 6,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [
              { name: "swarm_wait", args: { since: 6 } },
              { name: "run_command", args: { CommandLine: '"vp test"' } },
            ],
          },
          { step_index: 7, type: "GENERIC", status: "DONE", content: "board quiet" },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(true);

        // regression: #45844 a worker parked on a backgrounded render, as agy 1.5.20 records it.
        const taskId = `${workerOne}/task-9`;
        const render = (createdAt: string) => [
          {
            step_index: 8,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [
              { name: "run_command", args: { CommandLine: '"blender -b scene.blend"' } },
            ],
          },
          {
            step_index: 9,
            type: "RUN_COMMAND",
            status: "RUNNING",
            created_at: createdAt,
            content: `Created At: ${createdAt}\nTool is running as a background task with task id: ${taskId}\nTask Description: blender -b scene.blend`,
          },
          {
            step_index: 10,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            content: `Rendering as ${taskId}.`,
            tool_calls: [{ name: "swarm_wait", args: { since: 7 } }],
          },
        ];
        const parked = (wakeMode: string) =>
          writeMembers({
            coordinator: { conversation_id: ROOT, role: "coordinator", wake_mode: "mentions" },
            worker: {
              conversation_id: workerOne,
              role: "worker",
              desired_state: "RUNNING",
              phase: "RUNNING",
              wake_mode: wakeMode,
            },
          });
        yield* parked("mentions");
        yield* writeTranscript(workerOne, render("2026-12-06T05:13:40Z"));
        expect(yield* activity()).toEqual({ holdsDeadline: true, progressTokens: [] });

        // A finish notice from the task itself, or a manage_task cancel result, ends the task.
        const notice = (sender: string, body: string) => ({
          step_index: 11,
          type: "SYSTEM_MESSAGE",
          status: "DONE",
          content: `The following is a <SYSTEM_MESSAGE> not actually sent by the user.\n\n\n[Message] timestamp=2026-12-06T06:00:00Z sender=${sender} priority=MESSAGE_PRIORITY_HIGH content=${body}`,
        });
        const finished = `Task id "${taskId}" finished with result:\n\nThe command exited with code 0.`;
        const afterCall = (name: string, content: string) => [
          {
            step_index: 11,
            type: "PLANNER_RESPONSE",
            created_at: plannedAt,
            status: "DONE",
            tool_calls: [{ name, args: {} }],
          },
          { step_index: 12, type: "GENERIC", status: "DONE", content },
        ];
        const cancelled = `Created At: 2026-12-06T06:00:00Z\nCompleted At: 2026-12-06T06:00:00Z\nTask "${taskId}" cancelled.`;
        yield* writeTranscript(workerOne, [
          ...render("2026-12-06T05:13:40Z"),
          notice(taskId, finished),
        ]);
        expect(yield* activity()).toBeUndefined();
        yield* writeTranscript(workerOne, [
          ...render("2026-12-06T05:13:40Z"),
          ...afterCall("manage_task", cancelled),
        ]);
        expect(yield* activity()).toBeUndefined();

        // The same text quoted by another task's notice or by other tool output ends nothing.
        for (const quoted of [
          [
            notice(
              `${workerTwo}/task-1`,
              `Task id "${workerTwo}/task-1" finished with result:\n[Message] sender=${taskId} content=${finished}`,
            ),
          ],
          afterCall("view_file", `Task "${taskId}" cancelled.`),
          [
            {
              step_index: 11,
              type: "VIEW_FILE",
              status: "DONE",
              content: notice(taskId, finished).content,
            },
          ],
        ]) {
          yield* writeTranscript(workerOne, [...render("2026-12-06T05:13:40Z"), ...quoted]);
          expect((yield* activity())?.holdsDeadline).toBe(true);
        }

        // A parked worker's run_command still running holds, even without a background task id.
        yield* writeTranscript(workerOne, [
          ...render("2026-12-06T05:13:40Z").slice(0, 1),
          { step_index: 9, type: "GENERIC", status: "RUNNING", content: "rendering..." },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(true);

        // A task or call from before the current agent process died with that process.
        yield* writeTranscript(workerOne, render("2026-12-06T04:59:00Z"));
        expect(yield* activity()).toBeUndefined();
        yield* parked("working");
        yield* writeTranscript(workerOne, [
          { ...render("2026-12-06T04:59:00Z")[0], created_at: "2026-12-06T04:59:00Z" },
          { step_index: 9, type: "RUN_COMMAND", status: "RUNNING", content: "rendering..." },
        ]);
        expect((yield* activity())?.holdsDeadline).toBe(false);
      }),
  );
});
