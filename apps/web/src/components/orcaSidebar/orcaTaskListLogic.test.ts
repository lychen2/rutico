import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import {
  recentDayBucket,
  splitRecentForDisplay,
  threadMatchesProject,
  threadProjectKey,
} from "./orcaTaskListLogic";

const ENV_ID = EnvironmentId.make("env-1");

/** Local wall-clock time, so the tests hold in any time zone. */
function local(y: number, m: number, d: number, h = 12, min = 0): number {
  return new Date(y, m - 1, d, h, min).getTime();
}

function thread(
  id: string,
  atMs: number,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  const iso = new Date(atMs).toISOString();
  return {
    environmentId: ENV_ID,
    id: ThreadId.make(id),
    projectId: ProjectId.make("proj-a"),
    title: id,
    createdAt: iso,
    updatedAt: iso,
    pinnedAt: null,
    latestRun: null,
    lineage: { parentThreadId: null, relationshipToParent: null },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

const NOW = local(2026, 12, 1, 10, 30);

describe("recentDayBucket", () => {
  it("splits on local calendar days, not 24h windows", () => {
    expect(recentDayBucket(local(2026, 12, 1, 0, 1), NOW)).toBe("today");
    expect(recentDayBucket(local(2026, 11, 30, 23, 59), NOW)).toBe("yesterday");
    expect(recentDayBucket(local(2026, 11, 30, 0, 0), NOW)).toBe("yesterday");
    expect(recentDayBucket(local(2026, 11, 29, 23, 59), NOW)).toBe("earlier");
  });
});

describe("splitRecentForDisplay", () => {
  it("puts pinned threads first and drops empty day groups", () => {
    const pinnedOld = thread("pinned-old", local(2026, 11, 20), {
      pinnedAt: "2026-11-20T00:00:00.000Z",
    });
    const today = thread("today", local(2026, 12, 1, 9));
    const earlier = thread("earlier", local(2026, 11, 27));

    const out = splitRecentForDisplay([pinnedOld, today, earlier], NOW);

    expect(out.pinned.map((t) => t.title)).toEqual(["pinned-old"]);
    expect(out.days.map((g) => g.bucket)).toEqual(["today", "earlier"]);
    expect(out.days[0]?.threads.map((t) => t.title)).toEqual(["today"]);
  });

  it("keeps the incoming order inside each group", () => {
    const a = thread("a", local(2026, 12, 1, 10));
    const b = thread("b", local(2026, 12, 1, 8));
    expect(splitRecentForDisplay([a, b], NOW).days[0]?.threads.map((t) => t.title)).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("threadMatchesProject", () => {
  it("treats null as all projects", () => {
    const t = thread("x", NOW);
    expect(threadMatchesProject(t, null)).toBe(true);
    expect(threadMatchesProject(t, threadProjectKey(t))).toBe(true);
    expect(threadMatchesProject(t, "env-1:other")).toBe(false);
  });
});
