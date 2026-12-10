import * as DateTime from "effect/DateTime";

export const DEFAULT_ANTIGRAVITY_WEEKLY_NEON_WARN_TOKENS = 800_000_000;
export const DEFAULT_ANTIGRAVITY_WEEKLY_NEON_LIMIT_TOKENS = 1_000_000_000;
export const ANTIGRAVITY_NEON_WEEKLY_WINDOW_ID = "gemini-neon-weekly";

/**
 * API price ratios vs. Gemini 4 Neon ($3/$15/$0.15 per 1M):
 * Neon = 1x, Hydrogen = 0.5x, Carbon/Argon = 4/3x.
 */
export function antigravityModelNeonWeight(modelName: string): number {
  const lower = modelName.trim().toLowerCase();
  if (lower.includes("neon")) return 1;
  if (lower.includes("hydrogen")) return 0.5;
  if (lower.includes("carbon") || lower.includes("argon") || lower.includes("g1-pro")) {
    return 4 / 3;
  }
  return 0;
}

export interface AntigravityModelBreakdownInput {
  readonly modelName: string;
  readonly inputTokens?: number | undefined;
  readonly cacheReadTokens?: number | undefined;
  readonly cacheCreationTokens?: number | undefined;
  readonly outputTokens?: number | undefined;
}

export interface AntigravityNeonEquivalentSummary {
  readonly equivalentTokens: number;
  readonly neonTokens: number;
  readonly hydrogenTokens: number;
  readonly carbonTokens: number;
  readonly argonTokens: number;
}

function nonNegativeTokens(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function computeAntigravityNeonEquivalentTokens(
  breakdowns: ReadonlyArray<AntigravityModelBreakdownInput>,
): AntigravityNeonEquivalentSummary {
  let equivalent = 0;
  let neonTokens = 0;
  let hydrogenTokens = 0;
  let carbonTokens = 0;
  let argonTokens = 0;

  for (const entry of breakdowns) {
    const rawTokens =
      nonNegativeTokens(entry.inputTokens) +
      nonNegativeTokens(entry.cacheReadTokens) +
      nonNegativeTokens(entry.cacheCreationTokens) +
      nonNegativeTokens(entry.outputTokens);
    if (rawTokens <= 0) continue;

    const lower = entry.modelName.trim().toLowerCase();
    const weight = antigravityModelNeonWeight(lower);
    if (weight <= 0) continue;

    equivalent += rawTokens * weight;
    if (lower.includes("neon")) {
      neonTokens += rawTokens;
    } else if (lower.includes("hydrogen")) {
      hydrogenTokens += rawTokens;
    } else if (lower.includes("carbon")) {
      carbonTokens += rawTokens;
    } else if (lower.includes("argon") || lower.includes("g1-pro")) {
      argonTokens += rawTokens;
    }
  }

  return {
    equivalentTokens: Math.round(equivalent),
    neonTokens: Math.round(neonTokens),
    hydrogenTokens: Math.round(hydrogenTokens),
    carbonTokens: Math.round(carbonTokens),
    argonTokens: Math.round(argonTokens),
  };
}

function localWeekMondayStart(nowMs: number): DateTime.Zoned {
  const zoned = DateTime.makeZonedUnsafe(nowMs, { timeZone: DateTime.zoneMakeLocal() });
  const dayStart = DateTime.startOf("day")(zoned);
  const parts = DateTime.toParts(dayStart);
  // weekDay: Sun=0, Mon=1, ..., Sat=6 -> shift so Mon=0, ..., Sun=6.
  const daysSinceMonday = (parts.weekDay + 6) % 7;
  return DateTime.subtract({ days: daysSinceMonday })(dayStart);
}

/** Local-timezone Monday date key (`YYYY-MM-DD`) matching `ccusage weekly -w monday`. */
export function startOfLocalWeekMondayKey(nowMs: number): string {
  const parts = DateTime.toParts(localWeekMondayStart(nowMs));
  const year = parts.year;
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Next local-timezone Monday 00:00:00.000 ISO timestamp. */
export function nextLocalMondayIso(nowMs: number): string {
  const nextMonday = DateTime.add({ days: 7 })(localWeekMondayStart(nowMs));
  return DateTime.formatIso(nextMonday);
}

export function parseAntigravityTokenThreshold(
  value: string | number | undefined | null,
  fallback: number,
): number {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback;
  }
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

export function formatAntigravityNeonTokens(tokens: number, chinese: boolean): string {
  const safe = Math.max(0, tokens);
  if (chinese) {
    if (safe >= 100_000_000) {
      const yi = safe / 100_000_000;
      const formatted = yi >= 10 ? yi.toFixed(1) : yi.toFixed(2);
      return `${formatted.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")}亿`;
    }
    if (safe >= 10_000) {
      return `${(safe / 10_000).toFixed(1).replace(/\.0$/, "")}万`;
    }
    return `${Math.round(safe)}`;
  }
  if (safe >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "")}B`;
  }
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return `${Math.round(safe)}`;
}
