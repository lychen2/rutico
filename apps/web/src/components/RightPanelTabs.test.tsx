import { describe, expect, it } from "vite-plus/test";

import { computeTabDragRipple, surfaceShortcutActionForKey } from "./RightPanelTabs";

function shortcutEvent(
  key: string,
  overrides: Partial<Parameters<typeof surfaceShortcutActionForKey>[1]> = {},
): Parameters<typeof surfaceShortcutActionForKey>[1] {
  return {
    key,
    altKey: false,
    ctrlKey: false,
    defaultPrevented: false,
    isComposing: false,
    metaKey: false,
    ...overrides,
  };
}

describe("surface shortcuts", () => {
  const actions = [
    { shortcut: "B", available: true, label: "Browser" },
    { shortcut: "D", available: false, label: "Diff" },
    { shortcut: "T", available: true, label: "Terminal" },
    { shortcut: "M", available: true, label: "Device" },
  ] as const;

  it("falls back to the physical key when the layout types a non-Latin letter or mark", () => {
    // Ukrainian layout: the B key types "и".
    expect(surfaceShortcutActionForKey(actions, shortcutEvent("\u0438", { code: "KeyB" }))).toBe(
      actions[0],
    );
    // Greek layout: the B key types "β".
    expect(surfaceShortcutActionForKey(actions, shortcutEvent("\u03b2", { code: "KeyB" }))).toBe(
      actions[0],
    );
    // Thai layout: the B key types the vowel sign "\u0e34", a combining mark.
    expect(surfaceShortcutActionForKey(actions, shortcutEvent("\u0e34", { code: "KeyB" }))).toBe(
      actions[0],
    );
    // Arabic (101) layout: the B key types lam alef "\u0644\u0627", two code points.
    expect(
      surfaceShortcutActionForKey(actions, shortcutEvent("\u0644\u0627", { code: "KeyB" })),
    ).toBe(actions[0]);
    // Ukrainian layout: the D key types "\u0432", but the Diff surface is unavailable.
    expect(
      surfaceShortcutActionForKey(actions, shortcutEvent("\u0432", { code: "KeyD" })),
    ).toBeNull();
  });
});

describe("computeTabDragRipple", () => {
  it("applies Kubai Tip 005 A * 0.7^n decay and 24ms * n stagger to neighbors", () => {
    // Dragging tab 0 over tab 2: neighbors at hop 1 (idx 1 & 3) and hop 2 (idx 4)
    expect(computeTabDragRipple(0, 0, 2)).toEqual({ offsetPx: 0, delayMs: 0 });
    expect(computeTabDragRipple(2, 0, 2)).toEqual({ offsetPx: 0, delayMs: 0 });
    expect(computeTabDragRipple(3, 0, 2)).toEqual({ offsetPx: 2.8, delayMs: 24 });
    expect(computeTabDragRipple(1, 0, 2)).toEqual({ offsetPx: -2.8, delayMs: 24 });
    expect(computeTabDragRipple(4, 0, 2)).toEqual({ offsetPx: 1.96, delayMs: 48 });
    expect(computeTabDragRipple(5, 0, 2)).toEqual({ offsetPx: 1.37, delayMs: 72 });
    expect(computeTabDragRipple(8, 0, 2)).toEqual({ offsetPx: 0, delayMs: 0 });
  });
});
