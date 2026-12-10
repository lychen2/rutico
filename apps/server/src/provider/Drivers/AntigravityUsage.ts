import { type AntigravitySettings, UsageReadError } from "@t3tools/contracts";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import {
  tokenCount,
  type ProviderUsageInstance,
  type ProviderUsageReader,
  type ProviderUsageScan,
  type UsageRecord,
} from "@t3tools/provider-core/server/usage";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { resolveAntigravityInstanceDirectories } from "../antigravityAuthSupport.ts";
import {
  readAntigravityCcusageDaily,
  resolveAntigravityCcusageTarget,
} from "../antigravityCcusage.ts";
import { resolveAntigravityUserHome } from "./AntigravitySkills.ts";

// Effort and routing variants share the base model's price.
const antigravityRateModel = (model: string) => {
  const base = model.replace(
    /-(?:extra-low|low|medium|high|tiered|control|thinking|agent|orchestrator)$/,
    "",
  );
  return /^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/.test(model)
    ? "gemini-3.5-flash"
    : model === "gemini-3.7-flash-safety-le"
      ? "gemini-3.7-flash"
      : model === "gemini-pro-orchestrator-neon"
        ? "gemini-4-neon"
        : model === "gemini-pro-orchestrator-g1-pro"
          ? "gemini-4-argon"
          : base === "gemini-3-flash"
            ? "gemini-3-flash-preview"
            : base;
};

export class AntigravityUsage extends Context.Service<
  AntigravityUsage,
  {
    readonly scan: (input: {
      readonly instances: ReadonlyArray<ProviderUsageInstance<AntigravitySettings>>;
      readonly windowStartMs: number;
    }) => Effect.Effect<ReadonlyArray<ProviderUsageScan>, UsageReadError>;
  }
>()("t3/provider/Drivers/AntigravityUsage") {}

function formatSinceDate(windowStartMs: number): string {
  // Include 1 day of slack so timezone boundaries never drop the first day of a window.
  const zoned = DateTime.makeZonedUnsafe(windowStartMs - 24 * 60 * 60 * 1000, {
    timeZone: DateTime.zoneMakeLocal(),
  });
  const parts = DateTime.toParts(zoned);
  const year = parts.year;
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const make = Effect.gen(function* () {
  const digest = yield* Digest.Digest;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const host = yield* ProviderHost.ProviderHost;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const platform = yield* HostProcess.Platform;
  const home = yield* HostProcess.HomeDirectory;

  const scan: AntigravityUsage["Service"]["scan"] = Effect.fn("AntigravityUsage.scan")(function* ({
    instances,
    windowStartMs,
  }) {
    const sinceDate = formatSinceDate(windowStartMs);
    const seenTargets = new Set<string>();
    const scans: ProviderUsageScan[] = [];

    for (const instance of instances) {
      const profileMode =
        instance.config?.profileMode ??
        (instance.instanceId === "antigravity" ? "native" : "isolated");
      const userHome = resolveAntigravityUserHome(platform, instance.environment, home);
      const directories = yield* resolveAntigravityInstanceDirectories(
        host.paths.stateDir,
        instance.instanceId,
      ).pipe(
        Effect.provideService(Digest.Digest, digest),
        Effect.provideService(Path.Path, path),
        Effect.mapError(
          (cause) =>
            new UsageReadError({
              reason: "scanFailed",
              detail: "Antigravity profile directory could not be resolved.",
              cause,
            }),
        ),
      );
      const target = yield* resolveAntigravityCcusageTarget({
        profile:
          profileMode === "native"
            ? { mode: "native", userHome }
            : { mode: "isolated", directory: directories.profile },
        environment: instance.environment,
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      );

      const dedupeKey = target.dataDirEnv ?? `native:${target.userHome}`;
      if (seenTargets.has(dedupeKey)) continue;
      seenTargets.add(dedupeKey);

      const sourceExists = yield* fileSystem
        .exists(target.sourceDir)
        .pipe(Effect.catchCause(() => Effect.succeed(false)));
      if (!sourceExists && target.dataDirEnv === undefined) {
        // Native directory may still exist under another default path (e.g. ~/.gemini/antigravity).
        const anyNativeExists = yield* Effect.forEach(
          [
            path.join(userHome, ".gemini", "antigravity"),
            path.join(userHome, ".gemini", "antigravity-ide"),
            path.join(userHome, ".gemini", "antigravity-backup"),
            path.join(userHome, ".config", "antigravity"),
          ],
          (candidate) =>
            fileSystem.exists(candidate).pipe(Effect.catchCause(() => Effect.succeed(false))),
        ).pipe(Effect.map((flags) => flags.some(Boolean)));
        if (!anyNativeExists) {
          scans.push({ dir: target.sourceDir, files: null, status: "ok" });
          continue;
        }
      } else if (!sourceExists) {
        scans.push({ dir: target.sourceDir, files: null, status: "ok" });
        continue;
      }

      const dailyResult = yield* readAntigravityCcusageDaily({
        target,
        environment: instance.environment,
        platform,
        sinceDate,
      }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
        Effect.result,
      );

      if (dailyResult._tag === "Failure") {
        scans.push({
          dir: target.sourceDir,
          files: [],
          status: "partial",
          message: "Could not read Antigravity usage via ccusage.",
        });
        continue;
      }

      const records: UsageRecord[] = [];
      for (const day of dailyResult.success) {
        const timestampMs = Date.parse(`${day.date}T12:00:00`);
        if (!Number.isFinite(timestampMs)) continue;
        const breakdowns = day.modelBreakdowns ?? [];
        for (const breakdown of breakdowns) {
          const uncachedInputTokens = tokenCount(breakdown.inputTokens);
          const cachedInputTokens = tokenCount(breakdown.cacheReadTokens);
          const cacheCreationTokens = tokenCount(breakdown.cacheCreationTokens);
          const outputTokens = tokenCount(breakdown.outputTokens);
          if (uncachedInputTokens + cachedInputTokens + cacheCreationTokens + outputTokens === 0) {
            continue;
          }
          records.push({
            provider: "antigravity",
            timestampMs,
            model: breakdown.modelName,
            rateModel: antigravityRateModel(breakdown.modelName),
            sessionId: `ccusage:${target.sourceDir}:${day.date}`,
            totals: {
              uncachedInputTokens,
              cachedInputTokens,
              cacheCreationTokens,
              outputTokens,
              reasoningTokens: 0,
            },
            reportedCostUsd:
              typeof breakdown.cost === "number" &&
              Number.isFinite(breakdown.cost) &&
              breakdown.cost > 0
                ? breakdown.cost
                : null,
            speed: "standard",
            dedupeKey: null,
          });
        }
      }

      scans.push({
        dir: target.sourceDir,
        status: "ok",
        files: [
          {
            path: path.join(target.sourceDir, "ccusage-daily.json"),
            records,
          },
        ],
      });
    }

    return scans;
  });

  return AntigravityUsage.of({ scan });
});

export const layer = Layer.effect(AntigravityUsage, make);

export const antigravityUsageReader: ProviderUsageReader<AntigravitySettings, AntigravityUsage> = {
  kind: "scan",
  provider: "antigravity",
  rateModel: antigravityRateModel,
  scan: ({ instances, windowStartMs }) =>
    AntigravityUsage.pipe(Effect.flatMap((usage) => usage.scan({ instances, windowStartMs }))),
};
