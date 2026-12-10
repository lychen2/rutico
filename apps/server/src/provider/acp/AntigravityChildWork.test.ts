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
});
