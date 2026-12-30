import { expect, it } from "vite-plus/test";
import type { OrgWorkItem } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { sessionKey } from "../usage/UsageProjectAttribution.ts";
import { aggregateOrganizationUsage } from "./OrganizationUsage.ts";

const item: OrgWorkItem = {
  id: "item",
  botId: "bot",
  title: "Work",
  goal: "Test attribution",
  source: "user",
  status: "running",
  dutyId: "duty",
  parentItemId: null,
  projectId: "project",
  threadId: "root",
  workerLabel: null,
  acceptance: null,
  resultSummary: null,
  progress: null,
  costUsd: 0,
  createdAt: "2026-12-03T08:00:00.000Z",
  updatedAt: "2026-12-03T08:00:00.000Z",
};
const cost = (nativeId: string | null, at: string, costUsd: number) => ({
  sessionKey: nativeId === null ? null : sessionKey("claudeAgent", nativeId),
  timestampMs: DateTime.toEpochMillis(DateTime.makeUnsafe(at)),
  costUsd,
});

it("attributes duty and delegated child usage, excludes forks, and uses local overnight boundaries", () => {
  const totals = aggregateOrganizationUsage({
    localNow: DateTime.setZoneNamedUnsafe(
      DateTime.makeUnsafe("2026-12-04T20:00:00Z"),
      "America/Los_Angeles",
    ),
    workItems: [item],
    runs: [
      {
        runId: "duty-round",
        threadId: "root",
        startedAt: "2026-12-04T05:55:00Z",
        completedAt: "2026-12-04T06:10:00Z",
      },
    ],
    sessions: [
      {
        threadId: "root",
        parentThreadId: null,
        relationship: null,
        driver: "claudeAgent",
        nativeId: "duty-session",
      },
      {
        threadId: "child",
        parentThreadId: "root",
        relationship: "subagent",
        driver: "claudeAgent",
        nativeId: "child-session",
      },
      {
        threadId: "fork",
        parentThreadId: "root",
        relationship: "fork",
        driver: "claudeAgent",
        nativeId: "user-fork",
      },
    ],
    costs: [
      cost("duty-session", "2026-12-04T05:59:59Z", 0.5), // yesterday 21:59
      cost("duty-session", "2026-12-04T06:00:00Z", 1.25), // yesterday 22:00
      cost("child-session", "2026-12-04T15:59:59Z", 2.25), // today 07:59
      cost("duty-session", "2026-12-04T16:00:00Z", 5), // today 08:00
      cost("user-fork", "2026-12-04T16:00:00Z", 3),
      cost(null, "2026-12-04T16:00:00Z", 1),
    ],
  });
  expect(totals.bots.get("bot")).toEqual({ botId: "bot", usdToday: 7.25, usdOvernight: 3.5 });
  expect(totals.userUsdToday).toBe(4);
  expect(totals.work.get(item.id)).toBe(9);
  expect(totals.rounds.get("duty-round")).toBe(1.75);
});
