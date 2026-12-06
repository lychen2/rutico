import { describe, expect, it } from "@effect/vitest";

import { COMPOSER_MENTION_DRAG_TYPE } from "~/components/chat/composerMentionDrag";
import {
  computeDragFlightTiltDeg,
  createFileTreeDragMentionController,
} from "./fileTreeDragMention.ts";

const makeTransfer = (plainText = "") => {
  const data = new Map<string, string>([["text/plain", plainText]]);
  return {
    setData: (format: string, value: string) => void data.set(format, value),
    getData: (format: string) => data.get(format) ?? "",
    data,
  };
};

const rowNode = (path: string) => ({
  getAttribute: (name: string) => (name === "data-item-path" ? path : null),
});

describe("createFileTreeDragMentionController", () => {
  it("tags a row drag with the mention payload and flags the drag", () => {
    const controller = createFileTreeDragMentionController({});
    const transfer = makeTransfer();
    controller.handleDragStart({
      dataTransfer: transfer,
      composedPath: () => [{}, rowNode("docs/index.md"), {}],
    });
    expect(transfer.getData(COMPOSER_MENTION_DRAG_TYPE)).toBe("[index.md](docs/index.md)");
    expect(controller.isDragInProgress()).toBe(true);
  });

  it("clamps horizontal drag velocity tilt to ±5 degrees with a micro deadzone", () => {
    expect(computeDragFlightTiltDeg(0)).toBe(0);
    expect(computeDragFlightTiltDeg(0.2)).toBe(0);
    expect(computeDragFlightTiltDeg(20)).toBeCloseTo(3, 5);
    expect(computeDragFlightTiltDeg(-20)).toBeCloseTo(-3, 5);
    expect(computeDragFlightTiltDeg(100)).toBe(5);
    expect(computeDragFlightTiltDeg(-100)).toBe(-5);
    expect(computeDragFlightTiltDeg(Number.NaN)).toBe(0);
  });
});
