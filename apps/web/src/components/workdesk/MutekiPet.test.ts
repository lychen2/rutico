import { describe, expect, it } from "vite-plus/test";
import {
  ALL_IDLE_ACTIVITIES,
  MUTEKI_PET_DEFAULT_OFFSET,
  MUTEKI_PET_MIN_MARGIN,
  MUTEKI_PET_SIZE,
  MUTEKI_PET_STROLL_MARGIN,
  MUTEKI_PET_WALK_FRAMES,
  MUTEKI_PET_WALK_FRAME_MS,
  clampPetOffset,
  nextWalkFrameIndex,
  parsePetPrefs,
  pickActionLine,
  pickNextIdleActivity,
  pickPetLine,
  resolvePetFacingForTarget,
  resolveWalkPose,
  stepPetStroll,
  type IdleActivityKind,
} from "./mutekiPetLogic";

describe("mutekiPetLogic", () => {
  it("clamps pet position cleanly inside viewport margins", () => {
    expect(clampPetOffset({ right: -50, bottom: -20 }, { width: 1200, height: 800 })).toEqual({
      right: MUTEKI_PET_MIN_MARGIN,
      bottom: MUTEKI_PET_MIN_MARGIN,
    });
    expect(clampPetOffset({ right: 5000, bottom: 5000 }, { width: 1200, height: 800 })).toEqual({
      right: 1200 - MUTEKI_PET_SIZE - MUTEKI_PET_MIN_MARGIN,
      bottom: 800 - MUTEKI_PET_SIZE - MUTEKI_PET_MIN_MARGIN,
    });
  });

  it("parses valid, legacy, and corrupted stored preferences safely", () => {
    expect(parsePetPrefs(null)).toEqual({
      collapsed: false,
      strollEnabled: true,
      offset: MUTEKI_PET_DEFAULT_OFFSET,
    });
    expect(parsePetPrefs("not-json{")).toEqual({
      collapsed: false,
      strollEnabled: true,
      offset: MUTEKI_PET_DEFAULT_OFFSET,
    });
    expect(
      parsePetPrefs(JSON.stringify({ collapsed: true, offset: { right: 48, bottom: 90 } })),
    ).toEqual({
      collapsed: true,
      strollEnabled: true,
      offset: { right: 48, bottom: 90 },
    });
    expect(
      parsePetPrefs(
        JSON.stringify({
          collapsed: false,
          strollEnabled: false,
          offset: { right: 32, bottom: 64 },
        }),
      ),
    ).toEqual({
      collapsed: false,
      strollEnabled: false,
      offset: { right: 32, bottom: 64 },
    });
  });

  it("steps strolling smoothly and reverses facing cleanly at viewport edges", () => {
    const mid = stepPetStroll({
      right: 120,
      facing: "left",
      deltaSec: 0.5,
      viewportWidth: 1000,
      speedPxPerSec: 40,
    });
    expect(mid).toEqual({ right: 140, facing: "left", bounced: false });

    const hitRightEdge = stepPetStroll({
      right: MUTEKI_PET_STROLL_MARGIN + 5,
      facing: "right",
      deltaSec: 0.5,
      viewportWidth: 1000,
      speedPxPerSec: 40,
    });
    expect(hitRightEdge).toEqual({
      right: MUTEKI_PET_STROLL_MARGIN,
      facing: "left",
      bounced: true,
    });

    const maxRight = 1000 - MUTEKI_PET_SIZE - MUTEKI_PET_STROLL_MARGIN;
    const hitLeftEdge = stepPetStroll({
      right: maxRight - 5,
      facing: "left",
      deltaSec: 0.5,
      viewportWidth: 1000,
      speedPxPerSec: 40,
    });
    expect(hitLeftEdge).toEqual({
      right: maxRight,
      facing: "right",
      bounced: true,
    });
  });

  it("avoids repeating recent idle activities and respects strollEnabled=false", () => {
    const history: IdleActivityKind[] = [];
    for (let i = 0; i < 12; i += 1) {
      const next = pickNextIdleActivity(history, true, () => (i * 0.37) % 1);
      expect(history.slice(-3)).not.toContain(next);
      history.push(next);
    }
    const noWalk = pickNextIdleActivity(["coffee", "music", "stretch"], false, () => 0);
    expect(noWalk).not.toBe("walk");
    expect(ALL_IDLE_ACTIVITIES).toContain(noWalk);
  });

  it("chooses sensible initial facing away from near viewport edges", () => {
    expect(resolvePetFacingForTarget(MUTEKI_PET_STROLL_MARGIN, 1000, "right")).toBe("left");
    expect(resolvePetFacingForTarget(900, 1000, "left")).toBe("right");
    expect(resolvePetFacingForTarget(400, 1000, "right")).toBe("right");
  });

  it("advances and wraps the 6-frame continuous walk cycle cleanly", () => {
    expect(MUTEKI_PET_WALK_FRAMES).toEqual(["walk1", "walk2", "walk3", "walk4", "walk5", "walk6"]);
    expect(MUTEKI_PET_WALK_FRAME_MS).toBeGreaterThanOrEqual(80);
    expect(MUTEKI_PET_WALK_FRAME_MS).toBeLessThanOrEqual(180);

    let idx = 0;
    const seen: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      seen.push(resolveWalkPose(idx));
      idx = nextWalkFrameIndex(idx);
    }
    expect(seen).toEqual(["walk1", "walk2", "walk3", "walk4", "walk5", "walk6", "walk1"]);
    expect(resolveWalkPose(-1)).toBe("walk6");
  });

  it("cycles warm speech lines for every mascot state and interactive action", () => {
    for (const state of ["idle", "working", "waiting", "done"] as const) {
      const a = pickPetLine(state, 0);
      const b = pickPetLine(state, 1);
      expect(a.length).toBeGreaterThan(0);
      expect(b).not.toBe(a);
    }
    for (const action of [
      "coffee",
      "giggle",
      "combo",
      "walk",
      "cheer",
      "music",
      "stretch",
      "curious",
      "eureka",
      "doze",
      "wake",
      "moved",
      "welcome_back",
    ] as const) {
      const a = pickActionLine(action, 0);
      const b = pickActionLine(action, 1);
      expect(a.length).toBeGreaterThan(0);
      expect(b).not.toBe(a);
    }
  });
});
