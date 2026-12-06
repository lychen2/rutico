import { describe, expect, it } from "vite-plus/test";

import type { GhosttyCell, GhosttySnapshot } from "./core";
import { renderGhosttySnapshot } from "./renderer";

const background = { r: 255, g: 255, b: 255 };

const blank: GhosttyCell = {
  text: "",
  wide: 0,
  foreground: { r: 0, g: 0, b: 0 },
  background,
  bold: false,
  italic: false,
  invisible: false,
  strikethrough: false,
  overline: false,
  underline: false,
  selected: false,
};

/** Counts device pixels that are not the terminal background. */
function pixelsOffBackground(context: CanvasRenderingContext2D): number {
  const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height);
  let count = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (data[index] !== 255 || data[index + 1] !== 255 || data[index + 2] !== 255) count += 1;
  }
  return count;
}

/** A 40 by 60 CSS pixel canvas drawn at the given device pixel ratio. */
function scaledContext(scale: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(40 * scale);
  canvas.height = Math.round(60 * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  context.setTransform(scale, 0, 0, scale, 0, 0);
  return context;
}

const layout = {
  metrics: { width: 7.8, height: 17, baseline: 13 },
  fontSize: 13,
  fontFamily: "monospace",
  padding: 4,
  originY: 4,
};

describe.each([1.25, 1.5, 2.2])("renderGhosttySnapshot at a %sx device pixel ratio", (scale) => {
  it.each([
    ["bar", 0],
    ["block", 1],
  ])("erases a %s cursor completely when it blinks off", (_name, cursorStyle) => {
    const context = scaledContext(scale);
    const snapshot: GhosttySnapshot = {
      cols: 3,
      rows: 3,
      foreground: { r: 0, g: 0, b: 0 },
      background,
      cursor: { r: 0, g: 0, b: 0 },
      cursorX: 2,
      cursorY: 1,
      cursorVisible: true,
      cursorBlinking: true,
      cursorStyle,
      dirtyRows: new Set(),
      rowData: [0, 1, 2].map(() => ({
        cells: [blank, blank, blank],
        text: "",
        isWrapContinuation: false,
        wrapsToNext: false,
      })),
    };
    const options = { ...layout, context, snapshot };

    renderGhosttySnapshot({ ...options, forceFull: true, cursorOn: true });
    expect(pixelsOffBackground(context)).toBeGreaterThan(0);

    renderGhosttySnapshot({ ...options, forceFull: false, cursorOn: false, previousCursorY: 1 });
    expect(pixelsOffBackground(context)).toBe(0);
  });

  it("joins adjacent colored cell backgrounds and Powerline separators without sub-pixel seams", () => {
    const context = scaledContext(scale);
    const fillColor = { r: 18, g: 24, b: 36 };
    const filledCell = { ...blank, background: fillColor };
    const separatorCell = { ...blank, text: "\ue0b0", foreground: fillColor };
    renderGhosttySnapshot({
      ...layout,
      context,
      snapshot: {
        cols: 3,
        rows: 1,
        foreground: { r: 0, g: 0, b: 0 },
        background,
        cursor: { r: 0, g: 0, b: 0 },
        cursorX: -1,
        cursorY: -1,
        cursorVisible: false,
        cursorBlinking: false,
        cursorStyle: 1,
        dirtyRows: new Set([0]),
        rowData: [
          {
            cells: [filledCell, { ...filledCell, selected: true }, separatorCell],
            text: "",
            isWrapContinuation: false,
            wrapsToNext: false,
          },
        ],
      },
      forceFull: true,
      cursorOn: false,
    });
    const { a, d } = context.getTransform();
    const rowMidY = Math.floor((layout.originY + layout.metrics.height / 2) * d);
    const firstStartPx = Math.round(layout.padding * a);
    const seamEndPx = Math.round((layout.padding + 2 * layout.metrics.width) * a);
    const { data } = context.getImageData(firstStartPx, rowMidY, seamEndPx - firstStartPx + 1, 1);
    for (let offset = 0; offset < data.length; offset += 4) {
      const isWhiteSeam =
        data[offset] === 255 && data[offset + 1] === 255 && data[offset + 2] === 255;
      expect(isWhiteSeam).toBe(false);
    }
  });
});
