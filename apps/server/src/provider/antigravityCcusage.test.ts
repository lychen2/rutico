import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  ANTIGRAVITY_NEON_WEEKLY_WINDOW_ID,
  DEFAULT_ANTIGRAVITY_WEEKLY_NEON_LIMIT_TOKENS,
  DEFAULT_ANTIGRAVITY_WEEKLY_NEON_WARN_TOKENS,
  startOfLocalWeekMondayKey,
} from "@t3tools/shared/antigravityNeonQuota";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  invalidateAntigravityCcusageCache,
  makeAntigravityCcusageProbe,
  readAntigravityCcusageDaily,
  resolveAntigravityCcusageTarget,
} from "./antigravityCcusage.ts";

const platform = HostProcess.Platform.defaultValue();

it.layer(NodeServices.layer)("antigravityCcusage", (it) => {
  it.effect.skipIf(platform === "win32")(
    "computes unified Neon-equivalent weekly usage for isolated and native instances",
    () =>
      Effect.gen(function* () {
        invalidateAntigravityCcusageCache();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fs.makeTempDirectoryScoped();
        const binDir = path.join(dir, "bin");
        const isolatedDir = path.join(dir, "isolated-profile");
        const nativeHome = path.join(dir, "native-home");
        yield* fs.makeDirectory(binDir, { recursive: true });
        yield* fs.makeDirectory(path.join(isolatedDir, "antigravity-acp"), { recursive: true });
        yield* fs.makeDirectory(path.join(nativeHome, ".gemini", "antigravity-cli"), {
          recursive: true,
        });

        const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
        const weekKey = startOfLocalWeekMondayKey(nowMs);
        const ccusageBin = path.join(binDir, "ccusage");
        yield* fs.writeFileString(
          ccusageBin,
          [
            "#!/bin/sh",
            'if [ "$1" = "antigravity" ] && [ "$2" = "weekly" ]; then',
            '  if [ -n "$ANTIGRAVITY_DATA_DIR" ]; then',
            // Isolated account: 500M Neon + 400M Hydrogen (=200M) + 150M Carbon (=200M) => 900M Neon-eq
            `    printf '%s\\n' '{"weekly":[{"week":"${weekKey}","modelBreakdowns":[{"modelName":"gemini-4-neon","inputTokens":300000000,"cacheReadTokens":150000000,"cacheCreationTokens":0,"outputTokens":50000000},{"modelName":"gemini-4-hydrogen","inputTokens":200000000,"cacheReadTokens":200000000,"cacheCreationTokens":0,"outputTokens":0},{"modelName":"gemini-4-carbon","inputTokens":75000000,"cacheReadTokens":75000000,"cacheCreationTokens":0,"outputTokens":0}]}]}'`,
            "  else",
            // Native account: 1B Neon-eq (100%)
            `    printf '%s\\n' '{"weekly":[{"week":"${weekKey}","modelBreakdowns":[{"modelName":"gemini-4-neon","inputTokens":1000000000,"cacheReadTokens":0,"cacheCreationTokens":0,"outputTokens":0}]}]}'`,
            "  fi",
            "  exit 0",
            "fi",
            'if [ "$1" = "antigravity" ] && [ "$2" = "daily" ]; then',
            '  printf \'%s\\n\' \'{"daily":[{"date":"2026-12-09","modelBreakdowns":[{"modelName":"gemini-4-neon","inputTokens":100,"cacheReadTokens":200,"cacheCreationTokens":0,"outputTokens":50,"cost":0.12}]}]}\'',
            "  exit 0",
            "fi",
            "exit 2",
          ].join("\n"),
        );
        yield* fs.chmod(ccusageBin, 0o755);

        const baseEnv: NodeJS.ProcessEnv = {
          PATH: `${binDir}:/usr/bin:/bin`,
          HOME: nativeHome,
          USERPROFILE: nativeHome,
        };

        const isolatedProbe = yield* makeAntigravityCcusageProbe({
          profile: { mode: "isolated", directory: isolatedDir },
          settings: {
            weeklyNeonWarnTokens: "",
            weeklyNeonLimitTokens: "",
            enforceWeeklyNeonLimit: true,
          },
          environment: baseEnv,
          platform,
        });
        const isolatedLimits = yield* isolatedProbe;
        expect(isolatedLimits.unavailable).toBeUndefined();
        expect(isolatedLimits.windows).toHaveLength(1);
        expect(isolatedLimits.windows[0]).toMatchObject({
          id: ANTIGRAVITY_NEON_WEEKLY_WINDOW_ID,
          kind: "weekly",
          usedTokens: 900_000_000,
          warnTokens: DEFAULT_ANTIGRAVITY_WEEKLY_NEON_WARN_TOKENS,
          limitTokens: DEFAULT_ANTIGRAVITY_WEEKLY_NEON_LIMIT_TOKENS,
        });
        expect(isolatedLimits.windows[0]!.usedPercent).toBeCloseTo(90, 4);

        const nativeProbe = yield* makeAntigravityCcusageProbe({
          profile: { mode: "native", userHome: nativeHome },
          settings: {
            weeklyNeonWarnTokens: "800000000",
            weeklyNeonLimitTokens: "1000000000",
            enforceWeeklyNeonLimit: true,
          },
          environment: baseEnv,
          platform,
        });
        const nativeLimits = yield* nativeProbe;
        expect(nativeLimits.windows[0]).toMatchObject({
          id: ANTIGRAVITY_NEON_WEEKLY_WINDOW_ID,
          usedPercent: 100,
          usedTokens: 1_000_000_000,
          warnTokens: 800_000_000,
          limitTokens: 1_000_000_000,
        });

        const target = yield* resolveAntigravityCcusageTarget({
          profile: { mode: "isolated", directory: isolatedDir },
          environment: baseEnv,
        });
        const daily = yield* readAntigravityCcusageDaily({
          target,
          environment: baseEnv,
          platform,
        });
        expect(daily).toHaveLength(1);
        expect(daily[0]?.date).toBe("2026-12-09");

        // Also verify cached ~/.npm/_npx/*/node_modules/.bin/ccusage resolution when PATH has no ccusage.
        const npxHome = path.join(dir, "npx-cached-home");
        const npxBinDir = path.join(npxHome, ".npm", "_npx", "abc123", "node_modules", ".bin");
        yield* fs.makeDirectory(npxBinDir, { recursive: true });
        yield* fs.copyFile(ccusageBin, path.join(npxBinDir, "ccusage"));
        yield* fs.chmod(path.join(npxBinDir, "ccusage"), 0o755);
        invalidateAntigravityCcusageCache();
        const cachedProbe = yield* makeAntigravityCcusageProbe({
          profile: { mode: "isolated", directory: isolatedDir },
          settings: {
            weeklyNeonWarnTokens: "",
            weeklyNeonLimitTokens: "",
            enforceWeeklyNeonLimit: true,
          },
          environment: {
            PATH: "/usr/bin:/bin",
            HOME: npxHome,
            USERPROFILE: npxHome,
          },
          platform,
        });
        const cachedLimits = yield* cachedProbe;
        expect(cachedLimits.windows[0]?.usedTokens).toBe(900_000_000);
      }),
  );
});
