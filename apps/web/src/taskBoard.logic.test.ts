import { expect, it } from "vite-plus/test";
import { boardDisposition } from "./taskBoard.logic";
it("keeps exactly seven days, invalid timestamps and clock rollback actionable", () => {
  const now = Date.parse("2026-12-24T09:00:00Z");
  const task = { state: "user", snoozed: false } as import("./taskBoard.logic").BoardTask;
  for (const state_since of [undefined, "invalid", "2026-12-17T09:00:00Z", "2026-12-25T09:00:00Z"])
    expect(boardDisposition({ ...task, ...(state_since ? { state_since } : {}) }, now)).toBe(
      "action",
    );
  expect(boardDisposition({ ...task, state_since: "2026-12-17T08:59:59Z" }, now)).toBe("later");
  expect(boardDisposition({ ...task, state: "done" }, now)).toBe("other");
});
