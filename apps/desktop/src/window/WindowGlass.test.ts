import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const theme = { prefersReducedTransparency: false, shouldUseHighContrastColors: false };
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Drives Electron.nativeTheme accessibility flags without Electron runtime.
vi.mock("electron", () => ({ nativeTheme: theme }));

const { keepWindowGlass, setWindowGlass, solidWindowColor } = await import("./WindowGlass.ts");

function fakeWindow() {
  const calls: string[] = [];
  return {
    calls,
    window: {
      setVibrancy: (value: string | null) => calls.push(`vibrancy:${value}`),
      setBackgroundMaterial: (value: string) => calls.push(`material:${value}`),
      setBackgroundColor: (value: string) => calls.push(`color:${value}`),
    } as never,
  };
}
const mac = { platform: "darwin", solidColor: "#faf7fd" } as const;
const win = { platform: "win32", solidColor: "#faf7fd" } as const;

describe("window glass", () => {
  beforeEach(() => {
    theme.prefersReducedTransparency = false;
    theme.shouldUseHighContrastColors = false;
  });

  it("puts the macOS vibrancy in before turning see-through, and takes it out after", () => {
    const { window, calls } = fakeWindow();
    expect(setWindowGlass(window, true, mac)).toBe(true);
    expect(calls).toEqual(["vibrancy:under-window", "color:#00000000"]);
    calls.length = 0;
    expect(setWindowGlass(window, false, mac)).toBe(false);
    expect(calls).toEqual(["color:#faf7fd", "vibrancy:null"]);
  });

  it("preserves Windows Mica material and clears it cleanly", () => {
    const { window, calls } = fakeWindow();
    expect(setWindowGlass(window, true, win)).toBe(true);
    expect(calls).toEqual(["material:mica", "color:#00000000"]);
    calls.length = 0;
    expect(setWindowGlass(window, false, win)).toBe(false);
    expect(calls).toEqual(["color:#faf7fd", "material:none"]);
  });

  it("never touches a window on linux", () => {
    const { window, calls } = fakeWindow();
    expect(setWindowGlass(window, true, { platform: "linux", solidColor: "#faf7fd" })).toBe(false);
    expect(calls).toEqual([]);
  });

  it("stays solid under reduced transparency or high contrast", () => {
    for (const flag of ["prefersReducedTransparency", "shouldUseHighContrastColors"] as const) {
      theme[flag] = true;
      for (const opts of [mac, win]) {
        const { window, calls } = fakeWindow();
        expect(setWindowGlass(window, true, opts)).toBe(false);
        expect(calls).toEqual([]);
      }
      theme[flag] = false;
    }
  });

  it("keeps a glass window see-through across a theme change and drops it when accessibility requires solid", () => {
    const { window, calls } = fakeWindow();
    expect(keepWindowGlass(window, "darwin", solidWindowColor(true))).toBe(false);
    setWindowGlass(window, true, mac);
    calls.length = 0;
    expect(keepWindowGlass(window, "darwin", solidWindowColor(true))).toBe(true);
    expect(setWindowGlass(window, true, mac)).toBe(true);
    expect(calls).toEqual([]);
    theme.shouldUseHighContrastColors = true;
    calls.length = 0;
    expect(keepWindowGlass(window, "darwin", solidWindowColor(true))).toBe(false);
    expect(calls).toEqual(["color:#121019", "vibrancy:null"]);
  });
});
