import type { OrgResultCard, OrgWorkItem } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { hasResultCardForTurn, resultCardAnchors, resultState, type AnchorRow } from "./resultCardModel";

const row = (id: string, minute: number, userMessage = false, live = false): AnchorRow => ({
  id,
  createdAt: `2026-12-26T10:${String(minute).padStart(2, "0")}:00.000Z`,
  userMessage,
  live,
});
const task = (id: string, minute: number, open = true) => ({
  id,
  createdAt: row("", minute).createdAt!,
  open,
});

describe("where a result card hangs", () => {
  it("hides only the summary for the exact dispatch turn",()=>{
    const item={originThreadId:"chat",originRunId:"run",resultVersion:2};
    expect(hasResultCardForTurn([item],"chat","run")).toBe(true);
    expect(hasResultCardForTurn([item],"chat","later")).toBe(false);
    expect(hasResultCardForTurn([item],"other","run")).toBe(false);
    expect(hasResultCardForTurn([{originThreadId:"chat",resultVersion:1}],"chat",undefined)).toBe(false);
    expect(hasResultCardForTurn([{originThreadId:"chat",originRunId:"run"}],"chat","run")).toBe(false);
  });

  const rows = [row("ask", 1, true), row("reply", 3), row("next", 5, true), row("answer", 6)];

  it("sits at the end of the turn that handed the task out", () => {
    expect([...resultCardAnchors(rows, [task("a", 2)])]).toEqual([["reply", ["a"]]]);
  });

  it("follows the end of the conversation until the user says something else", () => {
    expect([...resultCardAnchors(rows.slice(0, 2), [task("a", 2)])]).toEqual([["reply", ["a"]]]);
    expect([...resultCardAnchors([...rows, row("working", 7, false, true)], [task("b", 5)])]).toEqual(
      [["answer", ["b"]]],
    );
  });

  it("shows an open task at the end when its own place is not loaded, and drops a settled one", () => {
    expect([...resultCardAnchors(rows, [task("old", 0)])]).toEqual([["answer", ["old"]]]);
    expect(resultCardAnchors(rows, [task("done", 0, false)]).size).toBe(0);
  });
});

describe("what a card may say", () => {
  const item = { status: "waiting_user", revisionCount: 0 } as OrgWorkItem;
  const card = (status: OrgResultCard["status"], extra: Partial<OrgResultCard> = {}) =>
    ({ status, version: 1, adoptedHash: null, receipt: null, ...extra }) as OrgResultCard;
  const live = { verified: true, connected: true, loadFailed: false };

  it("never says ready or adopted without a reply to this showing", () => {
    for (const status of ["ready", "adopted", "undone"] as const) {
      expect(resultState(item, card(status), { ...live, verified: false })).toBe("checking");
      expect(resultState(item, card(status), { ...live, connected: false })).toBe("offline");
      expect(resultState(item, card(status), { ...live, loadFailed: true })).toBe("unreadable");
    }
  });

  it("tells a silent rework from a first run and a user revision", () => {
    const running = { status: "running", revisionCount: 1 } as OrgWorkItem;
    expect(resultState(running, card("working"), live)).toBe("redoing");
    expect(resultState(running, card("failed"), live)).toBe("redoing");
    const first = { status: "running", revisionCount: 0 } as OrgWorkItem;
    expect(resultState(first, card("working"), live)).toBe("making");
    expect(resultState(first, card("working", { version: 2 }), live)).toBe("revising");
    expect(resultState(item, card("failed"), live)).toBe("failed");
    expect(resultState(item, card("working"), live)).toBe("reviewing");
  });

  it("separates a changed draft from changed files", () => {
    const changed = { sourceChanged: true } as OrgResultCard["receipt"];
    expect(resultState(item, card("stale", { receipt: changed }), live)).toBe("sourceChanged");
    expect(resultState(item, card("stale"), live)).toBe("filesChanged");
    expect(resultState(item, card("stale", { adoptedHash: "h" }), live)).toBe("adoptedChanged");
  });
});
