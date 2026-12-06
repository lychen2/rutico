import { describe, expect, it } from "vite-plus/test";

import { PREVIEW_MINI_PLAYER_EDGE_GAP } from "./previewMiniPlayerLayout";
import {
  type PreviewMiniPlayerGesture,
  resolveMiniPlayerCornerThrow,
  stepPreviewMiniPlayerGesture,
} from "./previewMiniPlayerGesture";

const container = { width: 1_440, height: 900 };
const frame = { x: 996, y: 433, width: 268, height: 179 };
const gesture: PreviewMiniPlayerGesture = {
  pointerId: 1,
  pointerType: "mouse",
  pointerX: 996,
  pointerY: 433,
  frame,
  direction: "northwest",
  source: { width: 1_200, height: 800 },
  moved: true,
};
const pointer = { pointerId: 1, buttons: 1, clientX: 936, clientY: 393 };

describe("stepPreviewMiniPlayerGesture", () => {
  it("ends on a move without the primary button instead of following the hover", () => {
    expect(stepPreviewMiniPlayerGesture(gesture, pointer, container).kind).toBe("resize");
    expect(stepPreviewMiniPlayerGesture(gesture, { ...pointer, buttons: 0 }, container)).toEqual({
      kind: "end",
    });
    expect(stepPreviewMiniPlayerGesture(gesture, { ...pointer, buttons: 2 }, container)).toEqual({
      kind: "end",
    });
    expect(stepPreviewMiniPlayerGesture(gesture, { ...pointer, pointerId: 2 }, container)).toEqual({
      kind: "ignore",
    });
  });
});

describe("resolveMiniPlayerCornerThrow", () => {
  it("allows free placement on gentle drags and snaps fast throws to the projected safe corner", () => {
    const midFrame = { x: 560, y: 360, width: 268, height: 179 };

    // Gentle drag stays free-positioned.
    expect(
      resolveMiniPlayerCornerThrow({
        frame: midFrame,
        container,
        velocityX: 120,
        velocityY: -80,
      }),
    ).toBeNull();

    // Fast throw toward top-left snaps to top-left corner.
    const topLeft = resolveMiniPlayerCornerThrow({
      frame: midFrame,
      container,
      velocityX: -1200,
      velocityY: -900,
    });
    expect(topLeft).toEqual({
      x: PREVIEW_MINI_PLAYER_EDGE_GAP,
      y: PREVIEW_MINI_PLAYER_EDGE_GAP,
    });

    // Fast throw toward bottom-right snaps to bottom-right corner.
    const bottomRight = resolveMiniPlayerCornerThrow({
      frame: midFrame,
      container,
      velocityX: 1400,
      velocityY: 1100,
    });
    expect(bottomRight).toEqual({
      x: container.width - PREVIEW_MINI_PLAYER_EDGE_GAP - midFrame.width,
      y: container.height - PREVIEW_MINI_PLAYER_EDGE_GAP - midFrame.height,
    });
  });
});
