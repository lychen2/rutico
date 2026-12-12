import {
  type AntigravitySettings,
  type ProviderInstanceId,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import {
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@t3tools/provider-core/server/usageLimits";
import {
  ANTIGRAVITY_NEON_WEEKLY_WINDOW_ID,
  computeAntigravityNeonEquivalentTokens,
  DEFAULT_ANTIGRAVITY_WEEKLY_NEON_LIMIT_TOKENS,
  DEFAULT_ANTIGRAVITY_WEEKLY_NEON_WARN_TOKENS,
  nextLocalMondayIso,
  parseAntigravityTokenThreshold,
  startOfLocalWeekMondayKey,
  type AntigravityNeonEquivalentSummary,
} from "@t3tools/shared/antigravityNeonQuota";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const CCUSAGE_CACHE_TTL_MS = 15_000;
const CCUSAGE_TIMEOUT_MS = 30_000;
const CCUSAGE_MAX_STDOUT_BYTES = 2 * 1024 * 1024;
const WEEKLY_WINDOW_DURATION_MINS = 7 * 24 * 60;

export class AntigravityCcusageError extends Schema.TaggedError<AntigravityCcusageError>()(
  "AntigravityCcusageError",
  {
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export const CcusageModelBreakdown = Schema.Struct({
  modelName: Schema.String,
  inputTokens: Schema.optional(Schema.Number),
  cacheReadTokens: Schema.optional(Schema.Number),
  cacheCreationTokens: Schema.optional(Schema.Number),
  outputTokens: Schema.optional(Schema.Number),
  cost: Schema.optional(Schema.Number),
});
export type CcusageModelBreakdown = typeof CcusageModelBreakdown.Type;

export const CcusageDailyRow = Schema.Struct({
  date: Schema.String,
  inputTokens: Schema.optional(Schema.Number),
  cacheReadTokens: Schema.optional(Schema.Number),
  cacheCreationTokens: Schema.optional(Schema.Number),
  outputTokens: Schema.optional(Schema.Number),
  totalCost: Schema.optional(Schema.Number),
  totalTokens: Schema.optional(Schema.Number),
  modelBreakdowns: Schema.optional(Schema.Array(CcusageModelBreakdown)),
});
export type CcusageDailyRow = typeof CcusageDailyRow.Type;

const CcusageDailyOutput = Schema.Struct({
  daily: Schema.optional(Schema.Array(CcusageDailyRow)),
});

export const CcusageWeeklyRow = Schema.Struct({
  week: Schema.String,
  inputTokens: Schema.optional(Schema.Number),
  cacheReadTokens: Schema.optional(Schema.Number),
  cacheCreationTokens: Schema.optional(Schema.Number),
  outputTokens: Schema.optional(Schema.Number),
  totalCost: Schema.optional(Schema.Number),
  totalTokens: Schema.optional(Schema.Number),
  modelBreakdowns: Schema.optional(Schema.Array(CcusageModelBreakdown)),
});
export type CcusageWeeklyRow = typeof CcusageWeeklyRow.Type;

const CcusageWeeklyOutput = Schema.Struct({
  weekly: Schema.optional(Schema.Array(CcusageWeeklyRow)),
});

const decodeDailyOutput = Schema.decodeUnknownEffect(Schema.fromJsonString(CcusageDailyOutput));
const decodeWeeklyOutput = Schema.decodeUnknownEffect(Schema.fromJsonString(CcusageWeeklyOutput));

export interface AntigravityCcusageTarget {
  readonly dataDirEnv: string | undefined;
  readonly sourceDir: string;
  readonly userHome: string;
}

const NATIVE_DATA_DIR_SEGMENTS = [
  [".gemini", "antigravity-cli"],
  [".gemini", "antigravity"],
  [".gemini", "antigravity-ide"],
  [".gemini", "antigravity-backup"],
  [".config", "antigravity"],
] as const;

export const resolveAntigravityCcusageTarget = Effect.fn("resolveAntigravityCcusageTarget")(
  function* (input: {
    readonly profile:
      | { readonly mode: "native"; readonly userHome: string }
      | { readonly mode: "isolated"; readonly directory: string };
    readonly environment: NodeJS.ProcessEnv;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const configuredRaw = input.environment.ANTIGRAVITY_DATA_DIR?.trim();
    if (configuredRaw) {
      const dirs = configuredRaw
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) =>
          path.resolve(
            expandHomePath(
              entry,
              input.profile.mode === "native"
                ? input.profile.userHome
                : (input.environment.HOME ?? "/"),
            ),
          ),
        );
      if (dirs.length > 0) {
        return {
          dataDirEnv: dirs.join(","),
          sourceDir: dirs[0]!,
          userHome:
            input.profile.mode === "native"
              ? input.profile.userHome
              : (input.environment.HOME ?? path.dirname(input.profile.directory)),
        } satisfies AntigravityCcusageTarget;
      }
    }

    if (input.profile.mode === "isolated") {
      const acpDir = path.join(input.profile.directory, "antigravity-acp");
      return {
        dataDirEnv: acpDir,
        sourceDir: acpDir,
        userHome: input.environment.HOME ?? input.profile.directory,
      } satisfies AntigravityCcusageTarget;
    }

    const userHome = input.profile.userHome;
    let firstExisting: string | undefined;
    for (const segments of NATIVE_DATA_DIR_SEGMENTS) {
      const candidate = path.join(userHome, ...segments);
      if (yield* fs.exists(candidate).pipe(Effect.catchCause(() => Effect.succeed(false)))) {
        firstExisting = candidate;
        break;
      }
    }
    return {
      dataDirEnv: undefined,
      sourceDir: firstExisting ?? path.join(userHome, ".gemini", "antigravity-cli"),
      userHome,
    } satisfies AntigravityCcusageTarget;
  },
);

const findExecutableOnPath = Effect.fn("antigravityCcusage.findExecutableOnPath")(function* (
  name: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const pathVar = env.PATH ?? env.Path ?? "";
  const separator = platform === "win32" ? ";" : ":";
  const extensions = platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of pathVar.split(separator).filter(Boolean)) {
    for (const ext of extensions) {
      const candidate = path.join(dir, `${name}${ext}`);
      if (yield* fs.exists(candidate).pipe(Effect.catchCause(() => Effect.succeed(false)))) {
        return candidate;
      }
    }
  }
  return undefined;
});

const findCachedNpxCcusageBinary = Effect.fn("antigravityCcusage.findCachedNpxCcusageBinary")(
  function* (homeDir: string, platform: NodeJS.Platform) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const npxRoot = path.join(homeDir, ".npm", "_npx");
    const entries = yield* fs
      .readDirectory(npxRoot)
      .pipe(Effect.catchCause(() => Effect.succeed([])));
    const binaryName = platform === "win32" ? "ccusage.cmd" : "ccusage";
    const scopedBinaryName = platform === "win32" ? "ccusage.exe" : "ccusage";
    for (const hashDir of entries) {
      const binCandidate = path.join(npxRoot, hashDir, "node_modules", ".bin", binaryName);
      if (yield* fs.exists(binCandidate).pipe(Effect.catchCause(() => Effect.succeed(false)))) {
        return binCandidate;
      }
      const scopeDir = path.join(npxRoot, hashDir, "node_modules", "@ccusage");
      const pkgs = yield* fs
        .readDirectory(scopeDir)
        .pipe(Effect.catchCause(() => Effect.succeed([])));
      for (const pkg of pkgs) {
        if (!pkg.startsWith("ccusage-")) continue;
        const candidate = path.join(scopeDir, pkg, "bin", scopedBinaryName);
        if (yield* fs.exists(candidate).pipe(Effect.catchCause(() => Effect.succeed(false)))) {
          return candidate;
        }
      }
    }
    return undefined;
  },
);

const resolveCcusageCommand = Effect.fn("antigravityCcusage.resolveCcusageCommand")(function* (
  subargs: ReadonlyArray<string>,
  environment: NodeJS.ProcessEnv,
  userHome: string,
  platform: NodeJS.Platform,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const explicit = environment.CCUSAGE_BIN?.trim() || environment.CCUSAGE_PATH?.trim();
  if (explicit) {
    return yield* resolveSpawnCommand(explicit, subargs, { env: environment }).pipe(
      Effect.provideService(HostProcess.Platform, platform),
    );
  }

  const onPath = yield* findExecutableOnPath("ccusage", environment, platform);
  if (onPath) {
    return yield* resolveSpawnCommand(onPath, subargs, { env: environment }).pipe(
      Effect.provideService(HostProcess.Platform, platform),
    );
  }

  const t3BinCandidate = path.join(
    environment.T3CODE_HOME?.trim() || path.join(userHome, ".t3"),
    "bin",
    platform === "win32" ? "ccusage.exe" : "ccusage",
  );
  if (yield* fs.exists(t3BinCandidate).pipe(Effect.catchCause(() => Effect.succeed(false)))) {
    return yield* resolveSpawnCommand(t3BinCandidate, subargs, { env: environment }).pipe(
      Effect.provideService(HostProcess.Platform, platform),
    );
  }

  const cachedNpx = yield* findCachedNpxCcusageBinary(userHome, platform);
  if (cachedNpx) {
    return yield* resolveSpawnCommand(cachedNpx, subargs, { env: environment }).pipe(
      Effect.provideService(HostProcess.Platform, platform),
    );
  }

  return yield* resolveSpawnCommand("npx", ["--yes", "ccusage@latest", ...subargs], {
    env: environment,
  }).pipe(Effect.provideService(HostProcess.Platform, platform));
});

interface CacheEntry<T> {
  readonly fetchedAtMs: number;
  readonly value: T;
}

const weeklyCache = new Map<string, CacheEntry<AntigravityWeeklyCcusageResult>>();
const inFlightWeekly = new Map<
  string,
  Deferred.Deferred<AntigravityWeeklyCcusageResult, AntigravityCcusageError>
>();
let globalCacheGeneration = 0;
const dirCacheGenerations = new Map<string, number>();

export function antigravityCcusageCacheDirKey(target: AntigravityCcusageTarget): string {
  return target.dataDirEnv ?? `native:${target.userHome}`;
}

export function invalidateAntigravityCcusageCache(dataDirKey?: string): void {
  if (dataDirKey === undefined) {
    globalCacheGeneration += 1;
    weeklyCache.clear();
    inFlightWeekly.clear();
    return;
  }
  dirCacheGenerations.set(dataDirKey, (dirCacheGenerations.get(dataDirKey) ?? 0) + 1);
  const prefix = `${dataDirKey}\0`;
  for (const key of weeklyCache.keys()) {
    if (key.startsWith(prefix)) {
      weeklyCache.delete(key);
    }
  }
  for (const key of inFlightWeekly.keys()) {
    if (key.startsWith(prefix)) {
      inFlightWeekly.delete(key);
    }
  }
}

export interface AntigravityWeeklyCcusageResult {
  readonly weekKey: string;
  readonly summary: AntigravityNeonEquivalentSummary;
  readonly weeklyRow: CcusageWeeklyRow | null;
}

function buildCcusageEnv(
  baseEnv: NodeJS.ProcessEnv,
  target: AntigravityCcusageTarget,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  delete env.ANTIGRAVITY_DATA_DIR;
  if (target.dataDirEnv !== undefined) {
    env.ANTIGRAVITY_DATA_DIR = target.dataDirEnv;
  } else {
    env.HOME = target.userHome;
    env.USERPROFILE = target.userHome;
  }
  env.NO_COLOR = "1";
  return env;
}

const runCcusageJsonCommand = Effect.fn("antigravityCcusage.runCommand")(function* (input: {
  readonly subargs: ReadonlyArray<string>;
  readonly target: AntigravityCcusageTarget;
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = buildCcusageEnv(input.environment, input.target);
  const resolved = yield* resolveCcusageCommand(
    input.subargs,
    env,
    input.target.userHome,
    input.platform,
  ).pipe(Effect.provideService(FileSystem.FileSystem, fs), Effect.provideService(Path.Path, path));
  const [stdout, stderr, exitCode] = yield* Effect.scoped(
    spawner
      .spawn(
        ChildProcess.make(resolved.command, resolved.args, {
          env,
          extendEnv: false,
          shell: resolved.shell,
          stdin: "ignore",
        }),
      )
      .pipe(
        Effect.flatMap((child) =>
          Effect.all(
            [
              collectUint8StreamText({ stream: child.stdout, maxBytes: CCUSAGE_MAX_STDOUT_BYTES }),
              collectUint8StreamText({ stream: child.stderr, maxBytes: 16 * 1024 }),
              child.exitCode,
            ],
            { concurrency: "unbounded" },
          ),
        ),
      ),
  ).pipe(
    Effect.mapError(
      (cause) =>
        new AntigravityCcusageError({
          detail: "Failed to run ccusage.",
          cause,
        }),
    ),
  );
  if (Number(exitCode) !== 0) {
    return yield* new AntigravityCcusageError({
      detail: `ccusage exited with code ${Number(exitCode)}: ${stderr.text.trim() || stdout.text.trim() || "unknown error"}`,
    });
  }
  return stdout.text.trim();
});

export const readAntigravityCcusageDaily = Effect.fn("antigravityCcusage.readDaily")(
  function* (input: {
    readonly target: AntigravityCcusageTarget;
    readonly environment: NodeJS.ProcessEnv;
    readonly platform: NodeJS.Platform;
    readonly sinceDate?: string;
  }) {
    const args = [
      "antigravity",
      "daily",
      "--json",
      "--offline",
      ...(input.sinceDate ? ["--since", input.sinceDate] : []),
    ];
    const raw = yield* runCcusageJsonCommand({
      subargs: args,
      target: input.target,
      environment: input.environment,
      platform: input.platform,
    }).pipe(Effect.timeoutOption(CCUSAGE_TIMEOUT_MS));
    if (raw._tag === "None" || !raw.value) {
      return [] as ReadonlyArray<CcusageDailyRow>;
    }
    const decoded = yield* decodeDailyOutput(raw.value);
    return decoded.daily ?? [];
  },
);

export const readAntigravityCcusageWeekly = Effect.fn("antigravityCcusage.readWeekly")(
  function* (input: {
    readonly target: AntigravityCcusageTarget;
    readonly environment: NodeJS.ProcessEnv;
    readonly platform: NodeJS.Platform;
    readonly nowMs: number;
    readonly forceRefresh?: boolean;
  }) {
    const weekKey = startOfLocalWeekMondayKey(input.nowMs);
    const dirKey = antigravityCcusageCacheDirKey(input.target);
    const cacheKey = `${dirKey}\0${weekKey}`;
    if (!input.forceRefresh) {
      const cached = weeklyCache.get(cacheKey);
      if (
        cached &&
        input.nowMs >= cached.fetchedAtMs &&
        input.nowMs - cached.fetchedAtMs < CCUSAGE_CACHE_TTL_MS
      ) {
        return cached.value;
      }
    }

    const fetchEffect = runCcusageJsonCommand({
      subargs: ["antigravity", "weekly", "--json", "--offline", "-w", "monday", "--since", weekKey],
      target: input.target,
      environment: input.environment,
      platform: input.platform,
    }).pipe(
      Effect.timeoutOption(CCUSAGE_TIMEOUT_MS),
      Effect.flatMap((raw) => {
        if (raw._tag === "None") {
          return Effect.fail(new AntigravityCcusageError({ detail: "ccusage weekly timed out." }));
        }
        if (!raw.value) {
          return Effect.succeed({
            weekKey,
            summary: computeAntigravityNeonEquivalentTokens([]),
            weeklyRow: null,
          } satisfies AntigravityWeeklyCcusageResult);
        }
        return decodeWeeklyOutput(raw.value).pipe(
          Effect.mapError(
            (cause) =>
              new AntigravityCcusageError({
                detail: "Could not decode ccusage weekly JSON output.",
                cause,
              }),
          ),
          Effect.map((decoded) => {
            const rows = decoded.weekly ?? [];
            const row = rows.find((candidate) => candidate.week === weekKey) ?? null;
            const summary = computeAntigravityNeonEquivalentTokens(row?.modelBreakdowns ?? []);
            return {
              weekKey,
              summary,
              weeklyRow: row,
            } satisfies AntigravityWeeklyCcusageResult;
          }),
        );
      }),
    );

    const existing = inFlightWeekly.get(cacheKey);
    if (existing) {
      return yield* Deferred.await(existing);
    }

    const startGlobalGeneration = globalCacheGeneration;
    const startDirGeneration = dirCacheGenerations.get(dirKey) ?? 0;
    const deferred = yield* Deferred.make<
      AntigravityWeeklyCcusageResult,
      AntigravityCcusageError
    >();
    inFlightWeekly.set(cacheKey, deferred);
    const exit = yield* Effect.exit(fetchEffect).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          if (inFlightWeekly.get(cacheKey) === deferred) {
            inFlightWeekly.delete(cacheKey);
          }
        }),
      ),
    );
    if (Exit.isSuccess(exit)) {
      if (
        globalCacheGeneration === startGlobalGeneration &&
        (dirCacheGenerations.get(dirKey) ?? 0) === startDirGeneration
      ) {
        weeklyCache.set(cacheKey, { fetchedAtMs: input.nowMs, value: exit.value });
      }
      yield* Deferred.succeed(deferred, exit.value);
      return exit.value;
    }
    yield* Deferred.failCause(deferred, exit.cause);
    return yield* Effect.failCause(exit.cause);
  },
);

export function resolveAntigravityNeonThresholds(
  settings: Pick<
    AntigravitySettings,
    "weeklyNeonWarnTokens" | "weeklyNeonLimitTokens" | "enforceWeeklyNeonLimit"
  >,
) {
  const limitTokens = parseAntigravityTokenThreshold(
    settings.weeklyNeonLimitTokens,
    DEFAULT_ANTIGRAVITY_WEEKLY_NEON_LIMIT_TOKENS,
  );
  const rawWarn = parseAntigravityTokenThreshold(
    settings.weeklyNeonWarnTokens,
    DEFAULT_ANTIGRAVITY_WEEKLY_NEON_WARN_TOKENS,
  );
  return {
    warnTokens: Math.min(rawWarn, limitTokens),
    limitTokens,
    enforceLimit: settings.enforceWeeklyNeonLimit !== false,
  };
}

export const makeAntigravityCcusageProbe = Effect.fn("AntigravityCcusageProbe.make")(
  function* (input: {
    readonly instanceId?: ProviderInstanceId;
    readonly profile:
      | { readonly mode: "native"; readonly userHome: string }
      | { readonly mode: "isolated"; readonly directory: string };
    readonly authMethod?: AntigravitySettings["authMethod"];
    readonly settings: Pick<
      AntigravitySettings,
      "weeklyNeonWarnTokens" | "weeklyNeonLimitTokens" | "enforceWeeklyNeonLimit"
    >;
    readonly environment: NodeJS.ProcessEnv;
    readonly platform: NodeJS.Platform;
  }): Effect.fn.Return<
    Effect.Effect<ServerProviderUsageLimits>,
    never,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
  > {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const target = yield* resolveAntigravityCcusageTarget({
      profile: input.profile,
      environment: input.environment,
    });
    const thresholds = resolveAntigravityNeonThresholds(input.settings);

    return Effect.gen(function* () {
      const now = yield* DateTime.now;
      const nowMs = DateTime.toEpochMillis(now);
      const checkedAt = DateTime.formatIso(now);

      if (
        input.authMethod !== undefined &&
        input.authMethod !== "oauth-personal" &&
        input.authMethod !== "oauth-business"
      ) {
        return makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
      }

      const weekly = yield* readAntigravityCcusageWeekly({
        target,
        environment: input.environment,
        platform: input.platform,
        nowMs,
      }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.result,
      );

      if (weekly._tag === "Failure") {
        return makeUnavailableUsageLimits({
          checkedAt,
          reason: "probeFailed",
          message: "Could not read personal Antigravity usage via ccusage.",
        });
      }

      const usedTokens = weekly.success.summary.equivalentTokens;
      const usedPercent = Math.min(100, Math.max(0, (usedTokens / thresholds.limitTokens) * 100));
      return makeUsageLimits({
        checkedAt,
        windows: [
          {
            id: ANTIGRAVITY_NEON_WEEKLY_WINDOW_ID,
            kind: "weekly",
            label: "Carpool · Weekly",
            usedPercent,
            resetsAt: nextLocalMondayIso(nowMs),
            windowDurationMins: WEEKLY_WINDOW_DURATION_MINS,
            usedTokens,
            warnTokens: thresholds.warnTokens,
            limitTokens: thresholds.limitTokens,
          },
        ],
      });
    });
  },
);
