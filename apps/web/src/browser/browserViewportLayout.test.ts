import { describe, expect, it } from "vite-plus/test";

import {
  BROWSER_GOLDEN_BREAKPOINTS,
  resizeBrowserViewportFromRail,
  resolveHiddenBrowserViewportFitScale,
  resolveViewportBreakpointLabel,
  snapBrowserViewportWidth,
} from "./browserViewportLayout";

describe("resolveBrowserViewportLayout", () => {
  it("keeps the grabbed rail under the pointer across centered layout boundaries", () => {
    const available = { width: 1120, height: 818 };
    expect(
      resizeBrowserViewportFromRail(
        { width: 1120, height: 818 },
        { x: -100, y: -50 },
        available,
        1,
        "southeast",
      ),
    ).toEqual({ width: 920, height: 718 });
    expect(
      resizeBrowserViewportFromRail(
        { width: 800, height: 600 },
        { x: 300, y: 0 },
        { width: 1200, height: 800 },
        1,
        "east",
      ),
    ).toEqual({ width: 1300, height: 600 });
    expect(
      resizeBrowserViewportFromRail(
        { width: 560, height: 409 },
        { x: -100, y: 0 },
        available,
        2,
        "east",
      ),
    ).toEqual({ width: 460, height: 409 });
  });

  it.each([
    { hidden: { width: 1440, height: 900 }, window: { width: 1840, height: 1016 }, scale: 1 },
    { hidden: { width: 3440, height: 1440 }, window: { width: 1720, height: 1016 }, scale: 0.5 },
  ])(
    "fits a $hidden.width x $hidden.height hidden guest in a $window.width x $window.height window",
    ({ hidden, window, scale }) => {
      expect(resolveHiddenBrowserViewportFitScale(hidden, window)).toBe(scale);
    },
  );
});

describe("snapBrowserViewportWidth and resolveViewportBreakpointLabel", () => {
  it("snaps within ±8px across Android and Tailwind golden breakpoints and honors Alt bypass", () => {
    for (const bp of BROWSER_GOLDEN_BREAKPOINTS) {
      expect(snapBrowserViewportWidth(bp + 6)).toEqual({ width: bp, snapped: true });
      expect(snapBrowserViewportWidth(bp - 8)).toEqual({ width: bp, snapped: true });
      expect(snapBrowserViewportWidth(bp + 6, { bypassSnap: true })).toEqual({
        width: bp + 6,
        snapped: false,
      });
    }
    expect(snapBrowserViewportWidth(500)).toEqual({ width: 500, snapped: false });
  });

  it("maps viewport widths to concise breakpoint labels", () => {
    expect(resolveViewportBreakpointLabel(344)).toBe("xs");
    expect(resolveViewportBreakpointLabel(412)).toBe("sm");
    expect(resolveViewportBreakpointLabel(768)).toBe("md");
    expect(resolveViewportBreakpointLabel(1024)).toBe("lg");
    expect(resolveViewportBreakpointLabel(1280)).toBe("xl");
    expect(resolveViewportBreakpointLabel(1600)).toBe("2xl");
  });
});
