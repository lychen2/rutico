import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { previewFiles, requestedFiles, taskMaterial } from "./OrganizationFiles.ts";
import { assignmentModels } from "./OrganizationRouting.ts";

function provider(driver: string, slug: string, patch: Partial<ServerProvider> = {}) {
  return {
    driver,
    instanceId: ProviderInstanceId.make(driver),
    status: "ready",
    enabled: true,
    models: [{ slug, isLegacy: false }],
    ...patch,
  } as ServerProvider;
}
const providers = [
  provider("codex", "gpt-6.1-sol"),
  provider("claudeAgent", "claude-sonnet-5-5"),
  provider("grok", "grok-4"),
];
const sol = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6.1-sol" };
it("selects specialists by task and another family to review, honoring pins before preferences", () => {
  for (const [goal, a, b] of [
    ["做构建巡检", "codex", "claudeAgent"],
    ["写发布文案", "claudeAgent", "codex"],
    ["设计界面动效", "claudeAgent", "codex"],
    ["调研竞品", "grok", "claudeAgent"],
  ] as const) {
    const result = assignmentModels(goal, providers, 0, sol);
    expect(result?.worker.instanceId).toBe(a);
    expect(result?.reviewer.instanceId).toBe(b);
  }
  expect(assignmentModels("做界面", providers, 0, null, sol, sol)).toMatchObject({
    worker: sol,
    reviewer: sol,
  });
  expect(assignmentModels("做界面", providers, 0, null, { ...sol, model: "hidden" })).toBeNull();
});
it("avoids unavailable accounts and legacy models; one healthy model can perform separate turns", () => {
  const catalog = [
    provider("claudeAgent", "claude-sonnet-5-5", { enabled: false }),
    provider("grok", "grok-4", { availability: "unavailable" }),
    provider("claudeAgent", "claude-opus-5-5"),
    provider("codex", "gpt-6.1-sol"),
  ];
  expect(assignmentModels("调研竞品", catalog, 0, null)).toMatchObject({
    worker: sol,
    reviewer: sol,
  });
  expect(assignmentModels("做视觉", catalog.slice(0, -1), 0, null)).toBeNull();
  expect(
    assignmentModels(
      "打包",
      [provider("codex", "old", { models: [{ slug: "old", isLegacy: true }] as never })],
      0,
      null,
    ),
  ).toBeNull();
});
it("filters an exhausted window by model and refuses a depleted pin", () => {
  const exhausted = provider("codex", sol.model, {
    usageLimits: { windows: [{ id: "primary", usedPercent: 100, modelIds: [sol.model] }] } as never,
  });
  const catalog = [exhausted, providers[1]!];
  expect(assignmentModels("构建", catalog, 0, sol, sol)).toBeNull();
  expect(assignmentModels("构建", catalog, 0, sol)).toMatchObject({
    worker: { instanceId: "claudeAgent" },
    usesCodex: false,
  });
});
const goal = "仅使用当前目录，不联网。执行人读取 data.txt，复核人读取 data.txt audit.txt";
it("requires a local brief, unambiguous roles and plain text basenames", () => {
  expect(requestedFiles(goal)).toEqual({
    worker: ["data.txt"],
    reviewer: ["data.txt", "audit.txt"],
  });
  for (const suffix of [
    "../x.txt",
    "file.txt | sh",
    "a.txt && ls",
    ".env",
    "token.txt",
    "~/.key.txt",
    "a.bin",
    "x.txt *",
    "a.txt b.txt c.txt d.txt",
    "$(pwd).txt",
    "a.txt;执行人读取 data.txt",
  ]) {
    expect(requestedFiles(goal.replace("audit.txt", suffix))).toBeNull();
  }
  expect(requestedFiles(goal.replace("不联网", "联网"))).toBeNull();
  expect(requestedFiles(goal.replace("data.txt audit.txt", "audit.txt"))).toBeNull();
});
it.effect(
  "rejects symlinks, hard links, binary data, oversized reads and substituted project directories",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const base = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
      const root = base + "/project";
      yield* fs.makeDirectory(root);
      const file = root + "/data.txt";
      const grant = (yield* previewFiles(goal, root))!;
      const denied = () => Effect.flip(taskMaterial(goal, root, grant, "worker"));
      yield* fs.writeFileString(base + "/outside", "untouchable");
      yield* fs.symlink(base + "/outside", file);
      expect(yield* denied()).toMatchObject({ reason: "invalid" });
      yield* fs.remove(file);
      yield* fs.link(base + "/outside", file);
      expect(yield* denied()).toMatchObject({ reason: "invalid" });
      yield* fs.remove(file);
      for (const contents of ["a\0b", "x".repeat(8193)]) {
        yield* fs.writeFileString(file, contents);
        expect(yield* denied()).toMatchObject({ reason: "invalid" });
      }
      yield* fs.rename(root, base + "/old");
      yield* fs.makeDirectory(root);
      yield* fs.writeFileString(file, "not authorized");
      expect(yield* denied()).toMatchObject({ reason: "invalid" });
    }).pipe(Effect.provide(NodeServices.layer)),
);
it("cools down only the unavailable instance and never substitutes a pinned model", async () => {
  const { noteStartupTimeout } = await import("../orchestration-v2/ProviderStartupHealth.ts");
  const id = ProviderInstanceId.make("isolated-test-instance");
  const catalog = [providers[0]!, provider("claudeAgent", "claude-sonnet-5-5", { instanceId: id })];
  const pin = { instanceId: id, model: "claude-sonnet-5-5" };
  expect(assignmentModels("design", catalog, 0, null)?.worker).toEqual(pin);
  noteStartupTimeout(id, 100);
  expect(assignmentModels("design", catalog, 101, null)?.worker).toEqual(sol);
  expect(assignmentModels("design", catalog, 102, null, pin)).toBeNull();
  expect(assignmentModels("design", catalog, 120100, null)?.worker).toEqual(pin);
});

it("keeps independent review during cooldown, honors pinned routes and recovers without replay", async () => {
  const { noteStartupTimeout } = await import("../orchestration-v2/ProviderStartupHealth.ts");
  const id = ProviderInstanceId.make("test-review-cooldown");
  const pin = { instanceId: id, model: "claude-sonnet-5-5" };
  const pool = [
    providers[0]!,
    provider("claudeAgent", pin.model, { instanceId: id }),
    providers[2]!,
  ];
  noteStartupTimeout(id, 100);
  expect(assignmentModels("构建", pool, 101, sol)).toMatchObject({
    worker: sol,
    reviewer: { instanceId: "grok" },
  });
  expect(assignmentModels("构建", pool, 101, sol, null, pin)).toBeNull();
  expect(assignmentModels("构建", pool, 120100, sol)?.reviewer).toEqual(pin);
});

it("uses Codex for a new article cover without changing ordinary visual routing or overriding pins", () => {
  const title = "制作公众号封面和排版";
  expect(assignmentModels(title, providers, 0, null)?.worker.instanceId).toBe("claudeAgent");
  expect(assignmentModels(title, providers, 0, null, null, null, true)).toMatchObject({
    worker: sol,
    reviewer: { instanceId: "claudeAgent" },
  });
  expect(
    assignmentModels(title, providers.slice(1), 0, null, null, null, true)?.worker.instanceId,
  ).toBe("claudeAgent");
  expect(assignmentModels(title, providers.slice(1), 0, null, sol, null, true)).toBeNull();
  expect(assignmentModels(title, [], 0, null, null, null, true)).toBeNull();
  expect(
    assignmentModels(title, [provider("gemini", "gemini")], 0, null, null, null, true)?.worker
      .instanceId,
  ).toBe("gemini");
});

it("routes Antigravity, OMP, and Pi as distinct first-class worker and reviewer candidates", () => {
  const antigravityOnly = [provider("antigravity", "gemini-2.5-pro")];
  const ompOnly = [provider("omp", "omp-sonnet")];
  const piOnly = [provider("pi", "pi-default")];
  expect(assignmentModels("设计界面", antigravityOnly, 0, null)).toMatchObject({
    worker: { instanceId: "antigravity", model: "gemini-2.5-pro" },
    reviewer: { instanceId: "antigravity", model: "gemini-2.5-pro" },
    usesCodex: false,
  });
  expect(assignmentModels("排查构建", ompOnly, 0, null)).toMatchObject({
    worker: { instanceId: "omp", model: "omp-sonnet" },
    reviewer: { instanceId: "omp", model: "omp-sonnet" },
    usesCodex: false,
  });
  expect(assignmentModels("写文案", piOnly, 0, null)).toMatchObject({
    worker: { instanceId: "pi", model: "pi-default" },
    reviewer: { instanceId: "pi", model: "pi-default" },
    usesCodex: false,
  });
  // `pi` and `omp` are distinct drivers, so they can review each other.
  expect(assignmentModels("排查构建", [ompOnly[0]!, piOnly[0]!], 0, null)).toMatchObject({
    worker: { instanceId: "omp" },
    reviewer: { instanceId: "pi" },
  });
  // Antigravity + OMP gives cross-driver independent review.
  expect(assignmentModels("排查构建", [antigravityOnly[0]!, ompOnly[0]!], 0, null)).toMatchObject({
    worker: { instanceId: "antigravity" },
    reviewer: { instanceId: "omp" },
  });
});
