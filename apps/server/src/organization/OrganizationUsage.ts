import { type OrgRoundStatus, type OrgWorkItem, UsageDay } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";

import * as Usage from "../usage/UsageService.ts";
import { sessionKey } from "../usage/UsageProjectAttribution.ts";
import * as Store from "./OrganizationStore.ts";

const SessionRow = Schema.Struct({
  threadId: Schema.String,
  parentThreadId: Schema.NullOr(Schema.String),
  relationship: Schema.NullOr(Schema.String),
  driver: Schema.NullOr(Schema.String),
  nativeId: Schema.NullOr(Schema.String),
});
type SessionRow = typeof SessionRow.Type;

const RunWindow = Schema.Struct({
  runId: Schema.String,
  threadId: Schema.String,
  startedAt: Schema.String,
  completedAt: Schema.NullOr(Schema.String),
});
type RunWindow = typeof RunWindow.Type;

export interface PricedSessionUsage {
  readonly sessionKey: string | null;
  readonly timestampMs: number;
  readonly costUsd: number;
}

export function aggregateOrganizationUsage(input: {
  readonly localNow: DateTime.Zoned;
  readonly workItems: readonly OrgWorkItem[];
  readonly runs: readonly RunWindow[];
  readonly sessions: readonly SessionRow[];
  readonly costs: readonly PricedSessionUsage[];
}) {
  const itemByThread = new Map(
    input.workItems.flatMap((item) =>
      item.threadId === null ? [] : [[item.threadId, item] as const],
    ),
  );
  const lineage = new Map(input.sessions.map((row) => [row.threadId, row]));
  const ownerFrom = (threadId: string): OrgWorkItem | null => {
    const seen = new Set<string>();
    let current = threadId;
    while (!seen.has(current)) {
      const item = itemByThread.get(current);
      if (item) return item;
      seen.add(current);
      const parent = lineage.get(current);
      if (!parent || parent.relationship !== "subagent" || parent.parentThreadId === null)
        return null;
      current = parent.parentThreadId;
    }
    return null;
  };
  const attribution = new Map<string, { threadId: string; workItem: OrgWorkItem | null } | null>();
  for (const row of input.sessions) {
    if (!row.driver || !row.nativeId) continue;
    const key = sessionKey(row.driver, row.nativeId);
    const existing = attribution.get(key);
    if (existing === undefined) {
      attribution.set(key, { threadId: row.threadId, workItem: ownerFrom(row.threadId) });
    } else if (existing !== null && existing.threadId !== row.threadId) {
      attribution.set(key, null);
    }
  }

  const runsByThread = new Map<string, { runId: string; startMs: number; endMs: number }[]>();
  for (const run of input.runs) {
    const start = DateTime.makeUnsafe(run.startedAt);
    const end = run.completedAt === null ? input.localNow : DateTime.makeUnsafe(run.completedAt);
    const list = runsByThread.get(run.threadId) ?? [];
    list.push({
      runId: run.runId,
      startMs: DateTime.toEpochMillis(start),
      endMs: DateTime.toEpochMillis(end),
    });
    runsByThread.set(run.threadId, list);
  }
  const today = DateTime.formatIsoDate(input.localNow);
  const yesterday = DateTime.formatIsoDate(DateTime.subtract(input.localNow, { days: 1 }));
  const tonight = DateTime.toParts(input.localNow).hour >= 22;
  const bots = new Map<string, { botId: string; usdToday: number; usdOvernight: number }>();
  const work = new Map<string, number>();
  const rounds = new Map<string, number>();
  let userUsdToday = 0;
  for (const entry of input.costs) {
    const at = DateTime.setZone(DateTime.makeUnsafe(entry.timestampMs), input.localNow.zone);
    const day = DateTime.formatIsoDate(at);
    const hour = DateTime.toParts(at).hour;
    const isToday = day === today;
    const isOvernight = tonight
      ? isToday && hour >= 22
      : (day === yesterday && hour >= 22) || (isToday && hour < 8);
    const claimed = entry.sessionKey === null ? null : attribution.get(entry.sessionKey);
    if (!claimed?.workItem) {
      if (isToday) userUsdToday += entry.costUsd;
      continue;
    }
    const item = claimed.workItem;
    const bot = bots.get(item.botId) ?? { botId: item.botId, usdToday: 0, usdOvernight: 0 };
    if (isToday) bot.usdToday += entry.costUsd;
    if (isOvernight) bot.usdOvernight += entry.costUsd;
    bots.set(item.botId, bot);
    if (entry.timestampMs >= DateTime.toEpochMillis(DateTime.makeUnsafe(item.createdAt))) {
      work.set(item.id, (work.get(item.id) ?? 0) + entry.costUsd);
    }
    const run = runsByThread
      .get(claimed.threadId)
      ?.find(
        (candidate) =>
          entry.timestampMs >= candidate.startMs && entry.timestampMs <= candidate.endMs,
      );
    if (run) rounds.set(run.runId, (rounds.get(run.runId) ?? 0) + entry.costUsd);
  }
  return { bots, rounds, work, userUsdToday };
}

const refresh = Effect.gen(function* () {
  const store = yield* Store.OrganizationStore;
  const usage = yield* Usage.UsageService;
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const sessionsForUsage = SqlSchema.findAll({
    Request: Schema.Void,
    Result: SessionRow,
    execute: () => sql`
      SELECT
        thread.thread_id AS "threadId",
        json_extract(thread.payload_json, '$.lineage.parentThreadId') AS "parentThreadId",
        json_extract(thread.payload_json, '$.lineage.relationshipToParent') AS "relationship",
        provider_thread.driver AS "driver",
        json_extract(provider_thread.payload_json, '$.nativeThreadRef.nativeId') AS "nativeId"
      FROM orchestration_v2_projection_threads AS thread
      LEFT JOIN orchestration_v2_projection_provider_threads AS provider_thread
        ON provider_thread.thread_id = thread.thread_id
    `,
  });
  const runWindows = SqlSchema.findAll({
    Request: Schema.Array(Schema.String),
    Result: RunWindow,
    execute: (ids) => sql`
      SELECT
        run_id AS "runId", thread_id AS "threadId",
        json_extract(payload_json, '$.startedAt') AS "startedAt",
        completed_at AS "completedAt"
      FROM orchestration_v2_projection_runs
      WHERE run_id IN ${sql.in(ids)} AND json_extract(payload_json, '$.startedAt') IS NOT NULL
    `,
  });
  const threadWatermark = SqlSchema.findOneOption({
    Request: Schema.Void,
    Result: Schema.Struct({
      threadCount: Schema.Number,
      providerCount: Schema.Number,
      latestThreadUpdatedAt: Schema.String,
    }),
    execute: () => sql`
      SELECT
        (SELECT COUNT(*) FROM orchestration_v2_projection_threads) AS "threadCount",
        (SELECT COUNT(*) FROM orchestration_v2_projection_provider_threads) AS "providerCount",
        COALESCE((SELECT MAX(updated_at) FROM orchestration_v2_projection_threads), '') AS "latestThreadUpdatedAt"
    `,
  });
  const realPathCache = new Map<string, string>();
  let cachedWatermark = "";
  let cachedSessions: readonly SessionRow[] = [];

  const loadSessionsCached = Effect.fn("OrganizationUsage.loadSessionsCached")(function* () {
    const mark = yield* threadWatermark(undefined).pipe(
      NodeSqliteClient.readOnly,
      Effect.map((opt) =>
        opt._tag === "Some"
          ? `${opt.value.threadCount}:${opt.value.providerCount}:${opt.value.latestThreadUpdatedAt}`
          : "",
      ),
      Effect.orElseSucceed(() => ""),
    );
    if (mark !== "" && mark === cachedWatermark) {
      return cachedSessions;
    }
    const rows = yield* sessionsForUsage(undefined).pipe(NodeSqliteClient.readOnly);
    const resolved = yield* Effect.forEach(
      rows,
      (row) => {
        if (row.driver !== "pi" || row.nativeId === null) return Effect.succeed(row);
        const existing = realPathCache.get(row.nativeId);
        if (existing !== undefined) return Effect.succeed({ ...row, nativeId: existing });
        return fs.realPath(row.nativeId).pipe(
          Effect.orElseSucceed(() => row.nativeId!),
          Effect.map((nativeId) => {
            if (realPathCache.size > 4_000) realPathCache.clear();
            realPathCache.set(row.nativeId!, nativeId);
            return { ...row, nativeId };
          }),
        );
      },
      { concurrency: 4 },
    );
    cachedWatermark = mark;
    cachedSessions = resolved;
    return resolved;
  });

  return Effect.fn("OrganizationUsage.refresh")(function* () {
    const localNow = yield* DateTime.withCurrentZoneLocal(DateTime.nowInCurrentZone);
    const start = DateTime.startOf(DateTime.subtract(localNow, { days: 1 }), "day");
    const state = yield* store.read;
    const costs = yield* "readSessionCosts" in usage && typeof usage.readSessionCosts === "function"
      ? (
          usage.readSessionCosts as (input: {
            sinceDay: UsageDay;
            untilDay: UsageDay;
            timeZone: string;
          }) => Effect.Effect<readonly PricedSessionUsage[]>
        )({
          sinceDay: UsageDay.make(DateTime.formatIsoDate(start)),
          untilDay: UsageDay.make(DateTime.formatIsoDate(localNow)),
          timeZone: DateTime.zoneToString(localNow.zone),
        })
      : Effect.succeed([] as readonly PricedSessionUsage[]);
    const recentRounds = state.rounds.slice(0, 100);
    const runIds = recentRounds.flatMap((round) => (round.runId === null ? [] : [round.runId]));
    const [sessions, runs] =
      costs.length === 0
        ? ([[] as readonly SessionRow[], [] as readonly RunWindow[]] as const)
        : yield* Effect.all(
            [
              loadSessionsCached(),
              runIds.length
                ? runWindows(runIds).pipe(NodeSqliteClient.readOnly)
                : Effect.succeed([]),
            ],
            { concurrency: 2 },
          );
    const totals = aggregateOrganizationUsage({
      localNow,
      workItems: state.workItems,
      runs,
      sessions,
      costs,
    });
    const coveredFrom = DateTime.formatIso(start);
    yield* store.update((latest) => {
      const usage = latest.bots.map(
        (bot) => totals.bots.get(bot.id) ?? { botId: bot.id, usdToday: 0, usdOvernight: 0 },
      );
      const same = (a: number, b: number) => Math.abs(a - b) < 0.00000001;
      let changed =
        !same(latest.userUsdToday, totals.userUsdToday) ||
        usage.length !== latest.usage.length ||
        usage.some((row, index) => {
          const previous = latest.usage[index];
          return (
            previous?.botId !== row.botId ||
            !same(previous.usdToday, row.usdToday) ||
            !same(previous.usdOvernight, row.usdOvernight)
          );
        });
      const workItems = latest.workItems.map((item) => {
        if (item.createdAt < coveredFrom) return item;
        const costUsd = totals.work.get(item.id) ?? 0;
        if (same(costUsd, item.costUsd)) return item;
        changed = true;
        return { ...item, costUsd };
      });
      const rounds = latest.rounds.map((round): OrgRoundStatus => {
        if (round.runId === null || round.reportedAt < coveredFrom) return round;
        const costUsd = totals.rounds.get(round.runId);
        if (costUsd === undefined || same(costUsd, round.costUsd)) return round;
        changed = true;
        return { ...round, costUsd };
      });
      return [
        undefined,
        changed
          ? { ...latest, usage, userUsdToday: totals.userUsdToday, workItems, rounds }
          : latest,
      ];
    });
  });
});

export const layerWorker = Layer.effectDiscard(
  Effect.gen(function* () {
    const scan = yield* refresh;
    yield* scan().pipe(
      Effect.catch(() => Effect.logWarning("Could not refresh organization usage")),
      Effect.repeat(Schedule.spaced("60 seconds")),
      Effect.forkScoped,
    );
  }),
);
