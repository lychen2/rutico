import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import {
  antigravityModelNeonWeight,
  computeAntigravityNeonEquivalentTokens,
  formatAntigravityNeonTokens,
  nextLocalMondayIso,
  parseAntigravityTokenThreshold,
  startOfLocalWeekMondayKey,
} from "./antigravityNeonQuota.ts";

describe("antigravityNeonQuota", () => {
  it("weights Neon, Hydrogen, and Carbon/Argon according to API price ratios", () => {
    expect(antigravityModelNeonWeight("gemini-4-neon")).toBe(1);
    expect(antigravityModelNeonWeight("gemini-pro-orchestrator-neon")).toBe(1);
    expect(antigravityModelNeonWeight("gemini-4-hydrogen")).toBe(0.5);
    expect(antigravityModelNeonWeight("gemini-4-carbon")).toBeCloseTo(4 / 3);
    expect(antigravityModelNeonWeight("gemini-4-argon")).toBeCloseTo(4 / 3);
    expect(antigravityModelNeonWeight("gemini-flash-worker-agy")).toBe(0);
  });

  it("unifies Neon, Hydrogen, and Carbon breakdowns into Neon-equivalent tokens", () => {
    const result = computeAntigravityNeonEquivalentTokens([
      {
        modelName: "gemini-4-neon",
        inputTokens: 600_000_000,
        cacheReadTokens: 300_000_000,
        cacheCreationTokens: 0,
        outputTokens: 100_000_000,
      },
      {
        modelName: "gemini-4-hydrogen",
        inputTokens: 200_000_000,
        cacheReadTokens: 200_000_000,
        cacheCreationTokens: 0,
        outputTokens: 0,
      },
      {
        modelName: "gemini-4-carbon",
        inputTokens: 150_000_000,
        cacheReadTokens: 150_000_000,
        cacheCreationTokens: 0,
        outputTokens: 0,
      },
      {
        modelName: "gemini-flash-worker-agy",
        inputTokens: 50_000_000,
        cacheReadTokens: 0,
        outputTokens: 0,
      },
    ]);

    expect(result.neonTokens).toBe(1_000_000_000);
    expect(result.hydrogenTokens).toBe(400_000_000);
    expect(result.carbonTokens).toBe(300_000_000);
    // 1.0B * 1 + 0.4B * 0.5 + 0.3B * (4/3) = 1.6B
    expect(result.equivalentTokens).toBe(1_600_000_000);
  });

  it("computes local Monday week key and next Monday reset time", () => {
    const localZone = DateTime.zoneMakeLocal();
    // Wednesday 2026-12-09 UTC noon (also Wednesday in all timezones from UTC-11 to UTC+11)
    const wed = DateTime.toEpochMillis(
      DateTime.makeZonedUnsafe(
        { year: 2026, month: 12, day: 9, hour: 12 },
        { timeZone: localZone },
      ),
    );
    expect(startOfLocalWeekMondayKey(wed)).toBe("2026-12-07");
    const nextMon = DateTime.toParts(
      DateTime.makeZonedUnsafe(nextLocalMondayIso(wed), { timeZone: localZone }),
    );
    expect(nextMon.year).toBe(2026);
    expect(nextMon.month).toBe(12);
    expect(nextMon.day).toBe(14);
    expect(nextMon.hour).toBe(0);
    expect(nextMon.minute).toBe(0);

    // Sunday 2026-12-13 23:30 local time should still belong to the 2026-12-07 Monday week
    const sunParts = DateTime.toParts(
      DateTime.makeZonedUnsafe(wed, { timeZone: localZone }).pipe(
        DateTime.add({ days: 4 }),
        DateTime.setParts({ hour: 23, minute: 30, second: 0, millisecond: 0 }),
      ),
    );
    const sun = DateTime.toEpochMillis(
      DateTime.makeZonedUnsafe(
        DateTime.makeZonedUnsafe(wed, { timeZone: localZone }).pipe(
          DateTime.add({ days: 4 }),
          DateTime.setParts({ hour: 23, minute: 30, second: 0, millisecond: 0 }),
        ),
        { timeZone: localZone },
      ),
    );
    expect(sunParts.day).toBe(13);
    expect(startOfLocalWeekMondayKey(sun)).toBe("2026-12-07");
    const sunNextMon = DateTime.toParts(
      DateTime.makeZonedUnsafe(nextLocalMondayIso(sun), { timeZone: localZone }),
    );
    expect(sunNextMon.day).toBe(14);
  });

  it("formats token counts and parses thresholds", () => {
    expect(formatAntigravityNeonTokens(1_234_000_000, true)).toBe("12.3亿");
    expect(formatAntigravityNeonTokens(71_957_998, true)).toBe("7195.8万");
    expect(formatAntigravityNeonTokens(1_700_000_000, false)).toBe("1.7B");
    expect(parseAntigravityTokenThreshold("1500000000", 1_700_000_000)).toBe(1_500_000_000);
    expect(parseAntigravityTokenThreshold("", 1_700_000_000)).toBe(1_700_000_000);
    expect(parseAntigravityTokenThreshold("0", 1_700_000_000)).toBe(1_700_000_000);
  });
});
