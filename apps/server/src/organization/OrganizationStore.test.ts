import * as Layer from "effect/Layer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as Store from "./OrganizationStore.ts";

it.effect("publishes the current snapshot and persists updates and one-time imports", () =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const readback = yield* Effect.gen(function* () {
      const store = yield* Store.OrganizationStore;
      const ready = yield* Deferred.make<void>();
      const snapshots = yield* store.subscribe.pipe(
        Stream.tap(() => Deferred.succeed(ready, undefined)),
        Stream.take(2),
        Stream.runCollect,
        Effect.forkScoped,
      );
      yield* Deferred.await(ready);
      const snapshot = yield* store.getSnapshot;
      expect(snapshot.bots).toHaveLength(7);
      const chief = snapshot.bots.find((bot) => bot.isChief)!;
      yield* store.importLegacyBots([
        {
          ...chief,
          name: "Imported Bot",
          modelSelection: null,
          authority: "",
          dailyBudgetUsd: null,
        },
      ]);
      const observed = yield* Fiber.join(snapshots);
      const merged = (yield* store.getSnapshot).bots.find((bot) => bot.id === chief.id)!;
      expect(merged.modelSelection).toEqual(chief.modelSelection);
      expect(merged.authority).toBe(chief.authority);
      expect(merged.dailyBudgetUsd).toBe(chief.dailyBudgetUsd);
      expect(observed.map((snapshot) => snapshot.bots[0]?.name)).toEqual([
        chief.name,
        "Imported Bot",
      ]);
      const removable = snapshot.bots.find((bot) => !bot.isChief)!;
      expect(yield* Effect.isFailure(store.deleteBot(chief.id))).toBe(true);
      yield* store.deleteBot(removable.id);
      expect((yield* store.getSnapshot).bots.some((b) => b.id === removable.id)).toBe(false);
      return chief;
    }).pipe(Effect.provide(Store.layer), Effect.scoped);

    yield* Effect.gen(function* () {
      const store = yield* Store.OrganizationStore;
      yield* store.importLegacyBots([{ ...readback, name: "Repeated import" }]);
      const snapshot = yield* store.getSnapshot;
      expect(snapshot.bots).toHaveLength(6);
      expect(snapshot.bots.find((bot) => bot.id === readback.id)?.name).toBe("Imported Bot");
    }).pipe(Effect.provide(Store.layer), Effect.scoped);

    expect(yield* fs.exists(path.join(config.stateDir, "organization.sqlite"))).toBe(true);
    expect(yield* fs.exists(config.dbPath)).toBe(false);
  }).pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "stardust-org-store-" }).pipe(
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  ),
);

it.effect(
  "adds new roles once without restoring removed assistants or overwriting custom ones",
  () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const store = yield* Store.OrganizationStore;
        yield* store.update(({ expandedTeam: _, ...state }) => [
          undefined,
          {
            ...state,
            bots: state.bots
              .filter((bot) => !["bot-release", "bot-design", "bot-compute"].includes(bot.id))
              .map((bot) => {
                if (bot.isChief) return { ...bot, name: "Muteki 总管家" };
                if (bot.id === "bot-exec") return { ...bot, name: "Custom", dailyBudgetUsd: 3 };
                return bot;
              }),
          },
        ]);
      }).pipe(Effect.provide(Store.layer), Effect.scoped);
      yield* Effect.gen(function* () {
        const store = yield* Store.OrganizationStore;
        const { bots } = yield* store.getSnapshot;
        expect(bots.map((bot) => bot.name)).toEqual([
          "Muteki",
          "写作助手",
          "信息助手",
          "Custom",
          "科研计算助手",
          "设计助手",
        ]);
        expect(bots.find((bot) => bot.id === "bot-exec")?.dailyBudgetUsd).toBe(3);
        yield* store.deleteBot("bot-design");
      }).pipe(Effect.provide(Store.layer), Effect.scoped);
      yield* Effect.gen(function* () {
        const store = yield* Store.OrganizationStore;
        expect((yield* store.getSnapshot).bots.some((bot) => bot.id === "bot-design")).toBe(false);
      }).pipe(Effect.provide(Store.layer), Effect.scoped);
    }).pipe(
      Effect.provide(
        ServerConfig.layerTest(process.cwd(), { prefix: "muteki-org-upgrade-" }).pipe(
          Layer.provideMerge(NodeServices.layer),
        ),
      ),
    ),
);

it.effect("keeps a malformed organization file intact and returns a typed RPC failure", () =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const orgPath = path.join(config.stateDir, "organization.sqlite");
    yield* fs.makeDirectory(config.stateDir, { recursive: true });
    yield* fs.writeFileString(orgPath, "Not a database fixture.");
    const error = yield* Effect.gen(function* () {
      const store = yield* Store.OrganizationStore;
      return yield* Effect.flip(store.getSnapshot);
    }).pipe(Effect.provide(Store.layer));
    expect(error.reason).toBe("storeUnavailable");
    expect(yield* fs.readFileString(orgPath)).toBe("Not a database fixture.");
    expect(yield* fs.exists(config.dbPath)).toBe(false);
  }).pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "stardust-org-corrupt-" }).pipe(
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  ),
);
