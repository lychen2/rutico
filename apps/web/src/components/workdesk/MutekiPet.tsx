import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import * as Schema from "effect/Schema";
import { Footprints, Shuffle, X } from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useOrgSnapshot } from "../../state/organization";
import { useAssistantMascotStates } from "./AssistantAvatar";
import type { MascotState } from "./assistantMascotState";
import chiefAvatar from "./avatars/chief.webp";
import petCoffee from "./pet/coffee.webp";
import petDoze from "./pet/doze.webp";
import petDrag from "./pet/drag.webp";
import petGiggle from "./pet/giggle.webp";
import petIdle from "./pet/idle.webp";
import petMusic from "./pet/music.webp";
import petStretch from "./pet/stretch.webp";
import petWaiting from "./pet/waiting.webp";
import petWalk1 from "./pet/walk1.webp";
import petWalk2 from "./pet/walk2.webp";
import petWalk3 from "./pet/walk3.webp";
import petWalk4 from "./pet/walk4.webp";
import petWalk5 from "./pet/walk5.webp";
import petWalk6 from "./pet/walk6.webp";
import petWorking from "./pet/working.webp";
import {
  ALL_IDLE_ACTIVITIES,
  MUTEKI_PET_DOZE_AFTER_MS,
  MUTEKI_PET_ENABLED_KEY,
  MUTEKI_PET_LONG_DRAG_PX,
  MUTEKI_PET_SIZE,
  MUTEKI_PET_STORAGE_KEY,
  MUTEKI_PET_WALK_FRAME_MS,
  MUTEKI_PET_WELCOME_AWAY_MS,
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
  type MutekiPetOffset,
  type MutekiPetPrefs,
  type PetAccent,
  type PetFacing,
  type PetMotion,
  type PetPose,
} from "./mutekiPetLogic";
import "./mutekiPet.css";

const SPRITES: Record<PetPose, string> = {
  idle: petIdle,
  working: petWorking,
  waiting: petWaiting,
  walk1: petWalk1,
  walk2: petWalk2,
  walk3: petWalk3,
  walk4: petWalk4,
  walk5: petWalk5,
  walk6: petWalk6,
  coffee: petCoffee,
  giggle: petGiggle,
  stretch: petStretch,
  doze: petDoze,
  music: petMusic,
  drag: petDrag,
};

const ALL_SPRITE_URLS = Object.values(SPRITES);

type Activity =
  | { readonly kind: "base" }
  | { readonly kind: "coffee" }
  | { readonly kind: "walk" }
  | { readonly kind: "music" }
  | { readonly kind: "stretch" }
  | { readonly kind: "curious" }
  | { readonly kind: "eureka" }
  | { readonly kind: "doze" }
  | { readonly kind: "giggle" }
  | { readonly kind: "cheer" }
  | { readonly kind: "think" };

function readStoredPrefs(): MutekiPetPrefs {
  if (typeof window === "undefined") return parsePetPrefs(null);
  try {
    return parsePetPrefs(window.localStorage.getItem(MUTEKI_PET_STORAGE_KEY));
  } catch {
    return parsePetPrefs(null);
  }
}

function writeStoredPrefs(prefs: MutekiPetPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTEKI_PET_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function PetAccents({ accent }: { readonly accent: PetAccent }) {
  if (accent === "none") return null;
  return (
    <span className="muteki-pet-accents" aria-hidden="true">
      {accent === "steam" ? (
        <>
          <span className="muteki-pet-accent-item muteki-pet-accent-steam s1" />
          <span className="muteki-pet-accent-item muteki-pet-accent-steam s2" />
        </>
      ) : null}
      {accent === "music" ? (
        <>
          <span className="muteki-pet-accent-item muteki-pet-accent-note n1">♪</span>
          <span className="muteki-pet-accent-item muteki-pet-accent-note n2">♫</span>
        </>
      ) : null}
      {accent === "spark" || accent === "celebrate" ? (
        <>
          <span className="muteki-pet-accent-item muteki-pet-accent-spark k1">✦</span>
          <span className="muteki-pet-accent-item muteki-pet-accent-spark k2">✧</span>
          {accent === "celebrate" ? (
            <span className="muteki-pet-accent-item muteki-pet-accent-spark k3">✦</span>
          ) : null}
        </>
      ) : null}
      {accent === "sleep" ? (
        <>
          <span className="muteki-pet-accent-item muteki-pet-accent-zzz z1">z</span>
          <span className="muteki-pet-accent-item muteki-pet-accent-zzz z2">z</span>
          <span className="muteki-pet-accent-item muteki-pet-accent-zzz z3">Z</span>
        </>
      ) : null}
      {accent === "curious" ? (
        <span className="muteki-pet-accent-item muteki-pet-accent-curious">?</span>
      ) : null}
    </span>
  );
}

export function MutekiPet() {
  const [petEnabled] = useLocalStorage(MUTEKI_PET_ENABLED_KEY, true, Schema.Boolean);
  if (!petEnabled) return null;
  return <MutekiPetInner />;
}

function MutekiPetInner() {
  const { snapshot } = useOrgSnapshot();
  const mascotStates = useAssistantMascotStates();
  const chief = snapshot.bots.find((bot) => bot.isChief);
  const state: MascotState = (chief ? mascotStates.get(chief.id) : undefined) ?? "idle";

  const [prefs, setPrefs] = useState<MutekiPetPrefs>(readStoredPrefs);
  const [activity, setActivity] = useState<Activity>({ kind: "base" });
  const [facing, setFacing] = useState<PetFacing>("left");
  const [walkFrame, setWalkFrame] = useState<number>(0);
  const [bubble, setBubble] = useState<string | null>(null);
  const [hopping, setHopping] = useState(false);
  const [landing, setLanding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragTiltDeg, setDragTiltDeg] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== "undefined" && document.hidden,
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const strollTrackRef = useRef<HTMLDivElement | null>(null);
  const lineIndexRef = useRef(0);
  const actionCycleRef = useRef(0);
  const recentIdleRef = useRef<IdleActivityKind[]>([]);
  const pokeHistoryRef = useRef<number[]>([]);
  const hiddenSinceRef = useRef<number | null>(null);
  const lastUserInputRef = useRef(0);
  const prevStateRef = useRef<MascotState>(state);
  const bubbleTimerRef = useRef<number | null>(null);
  const hopTimerRef = useRef<number | null>(null);
  const landTimerRef = useRef<number | null>(null);
  const activityTimerRef = useRef<number | null>(null);
  const facingRef = useRef<PetFacing>(facing);
  const offsetRef = useRef<MutekiPetOffset>(prefs.offset);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    startOffset: MutekiPetOffset;
    moved: boolean;
    distance: number;
  } | null>(null);

  // The animation loop owns the live offset between commits of a new position.
  useLayoutEffect(() => {
    facingRef.current = facing;
  }, [facing]);
  useLayoutEffect(() => {
    offsetRef.current = prefs.offset;
  }, [prefs.offset]);

  // Preload all 15 sprite frames once so 6-frame walk & action transitions never flicker.
  useEffect(() => {
    lastUserInputRef.current = Date.now();
    if (typeof window === "undefined" || typeof window.Image === "undefined") return;
    for (const url of ALL_SPRITE_URLS) {
      const img = new window.Image();
      img.decoding = "async";
      img.src = url;
    }
  }, []);

  const clearActivityTimer = useStableCallback(() => {
    window.clearTimeout(activityTimerRef.current ?? undefined);
    activityTimerRef.current = null;
  });

  const showBubble = useStableCallback((text: string, durationMs: number) => {
    setBubble(text);
    window.clearTimeout(bubbleTimerRef.current ?? undefined);
    bubbleTimerRef.current = window.setTimeout(() => {
      setBubble(null);
      bubbleTimerRef.current = null;
    }, durationMs);
  });

  const triggerHop = useStableCallback(() => {
    setHopping(false);
    window.clearTimeout(hopTimerRef.current ?? undefined);
    window.requestAnimationFrame(() => {
      setHopping(true);
      hopTimerRef.current = window.setTimeout(() => {
        setHopping(false);
        hopTimerRef.current = null;
      }, 430);
    });
  });

  const triggerLand = useStableCallback(() => {
    setLanding(false);
    window.clearTimeout(landTimerRef.current ?? undefined);
    window.requestAnimationFrame(() => {
      setLanding(true);
      landTimerRef.current = window.setTimeout(() => {
        setLanding(false);
        landTimerRef.current = null;
      }, 290);
    });
  });

  const runTimedActivity = useStableCallback((next: Activity, durationMs: number) => {
    clearActivityTimer();
    setActivity(next);
    activityTimerRef.current = window.setTimeout(() => {
      setActivity({ kind: "base" });
      activityTimerRef.current = null;
    }, durationMs);
  });

  const startStroll = useStableCallback((durationMs: number, speak: boolean) => {
    if (prefersReducedMotion()) return;
    const preferred: PetFacing = Math.random() < 0.5 ? "left" : "right";
    const nextFacing = resolvePetFacingForTarget(
      offsetRef.current.right,
      window.innerWidth,
      preferred,
      MUTEKI_PET_SIZE,
    );
    setFacing(nextFacing);
    setWalkFrame(0);
    runTimedActivity({ kind: "walk" }, durationMs);
    if (speak) {
      lineIndexRef.current += 1;
      showBubble(pickActionLine("walk", lineIndexRef.current), 3400);
    }
  });

  const triggerIdleActivity = useStableCallback((kind: IdleActivityKind, speak: boolean) => {
    recentIdleRef.current = [...recentIdleRef.current.slice(-5), kind];
    if (kind === "walk") {
      startStroll(2500 + Math.round(Math.random() * 2100), speak);
      return;
    }
    setFacing("left");
    const durations: Record<Exclude<IdleActivityKind, "walk">, number> = {
      coffee: 6800 + Math.round(Math.random() * 3200),
      music: 5200 + Math.round(Math.random() * 2400),
      stretch: 3600,
      curious: 4200,
      eureka: 3200,
    };
    runTimedActivity({ kind }, durations[kind]);
    if (kind === "eureka") {
      triggerHop();
    }
    if (speak) {
      lineIndexRef.current += 1;
      showBubble(pickActionLine(kind, lineIndexRef.current), 4000);
    }
  });

  // Persist user preferences (skip continuous writes during stroll/drag).
  useEffect(() => {
    if (dragging || activity.kind === "walk") return;
    writeStoredPrefs(prefs);
  }, [prefs, dragging, activity.kind]);

  // Keep pet inside viewport on resize.
  useEffect(() => {
    const onResize = () => {
      setPrefs((current) => {
        const clamped = clampPetOffset(
          current.offset,
          { width: window.innerWidth, height: window.innerHeight },
          MUTEKI_PET_SIZE,
        );
        if (clamped.right === current.offset.right && clamped.bottom === current.offset.bottom) {
          return current;
        }
        return { ...current, offset: clamped };
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Track user activity & tab visibility for doze / welcome-back triggers.
  const stopStroll = useStableCallback(() => {
    if (activity.kind !== "walk") return;
    clearActivityTimer();
    setActivity({ kind: "base" });
  });

  useEffect(() => {
    const markActive = () => {
      lastUserInputRef.current = Date.now();
    };
    const onVisibility = () => {
      const hidden = document.hidden;
      setPageHidden(hidden);
      if (hidden) {
        stopStroll();
        hiddenSinceRef.current = Date.now();
        return;
      }
      const awayMs = hiddenSinceRef.current === null ? 0 : Date.now() - hiddenSinceRef.current;
      hiddenSinceRef.current = null;
      lastUserInputRef.current = Date.now();
      if (
        !prefs.collapsed &&
        (state === "idle" || state === "done") &&
        awayMs >= MUTEKI_PET_WELCOME_AWAY_MS
      ) {
        lineIndexRef.current += 1;
        runTimedActivity({ kind: "giggle" }, 2600);
        showBubble(pickActionLine("welcome_back", lineIndexRef.current), 4200);
        triggerHop();
      }
    };
    window.addEventListener("pointerdown", markActive, { passive: true });
    window.addEventListener("keydown", markActive, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerdown", markActive);
      window.removeEventListener("keydown", markActive);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [prefs.collapsed, state, runTimedActivity, showBubble, triggerHop, stopStroll]);

  // React to chief mascot state changes:
  // `done` persists for a 10-minute window in assistantMascotState, so only celebrate briefly
  // when a live turn actually transitions from `working` -> `done`, then settle back to calm idle.
  const onChiefTransition = useStableCallback((previous: MascotState) => {
    clearActivityTimer();
    setFacing("left");
    if (prefs.collapsed) {
      setActivity({ kind: "base" });
      return;
    }
    if (previous === "working" && state === "done") {
      lineIndexRef.current += 1;
      runTimedActivity({ kind: "cheer" }, 2400);
      showBubble(pickPetLine("done", lineIndexRef.current), 4200);
      triggerHop();
      return;
    }
    setActivity({ kind: "base" });
    if (state === "waiting") {
      lineIndexRef.current += 1;
      showBubble(pickPetLine("waiting", lineIndexRef.current), 4600);
      triggerHop();
    }
  });
  useEffect(() => {
    const previous = prevStateRef.current;
    prevStateRef.current = state;
    if (previous !== state) onChiefTransition(previous);
  }, [state, onChiefTransition]);

  // Autonomous anti-repeat idle behavior director + prolonged-idle doze trigger.
  // Runs during both `idle` and post-celebration `done` calm standby.
  useEffect(() => {
    const isCalmStandby = state === "idle" || state === "done";
    if (prefs.collapsed || pageHidden || dragging || hovered || !isCalmStandby) return;
    if (activity.kind !== "base") return;

    const delayMs = 9000 + Math.round(Math.random() * 8000);
    const timer = window.setTimeout(() => {
      const idleForMs = Date.now() - lastUserInputRef.current;
      if (idleForMs >= MUTEKI_PET_DOZE_AFTER_MS) {
        setFacing("left");
        setActivity({ kind: "doze" });
        return;
      }
      const canStroll = prefs.strollEnabled && !prefersReducedMotion();
      const next = pickNextIdleActivity(recentIdleRef.current, canStroll);
      triggerIdleActivity(next, false);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    prefs.collapsed,
    prefs.strollEnabled,
    pageHidden,
    dragging,
    hovered,
    state,
    activity.kind,
    triggerIdleActivity,
  ]);

  // Wake gently from doze when hovering or user resumes typing/clicking.
  useEffect(() => {
    if (activity.kind !== "doze") return;
    const wakeOnInput = () => {
      lastUserInputRef.current = Date.now();
      clearActivityTimer();
      setActivity({ kind: "base" });
      triggerHop();
    };
    window.addEventListener("keydown", wakeOnInput, { once: true, passive: true });
    return () => window.removeEventListener("keydown", wakeOnInput);
  }, [activity.kind, clearActivityTimer, triggerHop]);

  // Subtle working micro-beats: alternate focused tablet work with curious glance or eureka spark.
  useEffect(() => {
    if (prefs.collapsed || pageHidden || dragging || state !== "working") return;
    if (activity.kind !== "base") return;

    const delayMs = 9500 + Math.round(Math.random() * 5000);
    const timer = window.setTimeout(() => {
      const next =
        Math.random() < 0.72 ? ({ kind: "think" } as const) : ({ kind: "eureka" } as const);
      runTimedActivity(next, next.kind === "eureka" ? 2100 : 2400);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [prefs.collapsed, pageHidden, dragging, state, activity.kind, runTimedActivity]);

  // Clear stroll transform in the same paint frame that React commits the new `right` offset.
  useLayoutEffect(() => {
    if (activity.kind !== "walk" && strollTrackRef.current) {
      strollTrackRef.current.style.transform = "";
    }
  }, [activity.kind]);

  // Smooth GPU-composited strolling physics with rAF-locked 6-frame continuous walk cycle
  // (keeps leg/arm phase tightly synced with horizontal ground travel).
  useEffect(() => {
    if (
      activity.kind !== "walk" ||
      prefs.collapsed ||
      pageHidden ||
      dragging ||
      hovered ||
      !prefs.strollEnabled
    ) {
      return;
    }

    let frameIdx = 0;
    let strideAccumMs = 0;

    let rafId = 0;
    let lastTs = performance.now();
    const startRight = offsetRef.current.right;
    let currentRight = startRight;

    const tick = (now: number) => {
      const deltaSec = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const step = stepPetStroll({
        right: currentRight,
        facing: facingRef.current,
        deltaSec,
        viewportWidth: window.innerWidth,
        petSize: MUTEKI_PET_SIZE,
      });
      if (step.facing !== facingRef.current) {
        facingRef.current = step.facing;
        setFacing(step.facing);
      }
      currentRight = step.right;
      offsetRef.current = { ...offsetRef.current, right: currentRight };
      if (strollTrackRef.current) {
        const dx = startRight - currentRight;
        strollTrackRef.current.style.transform = `translate3d(${dx.toFixed(2)}px, 0, 0)`;
      }

      strideAccumMs += deltaSec * 1000;
      if (strideAccumMs >= MUTEKI_PET_WALK_FRAME_MS) {
        const stepsToAdvance = Math.floor(strideAccumMs / MUTEKI_PET_WALK_FRAME_MS);
        strideAccumMs -= stepsToAdvance * MUTEKI_PET_WALK_FRAME_MS;
        for (let i = 0; i < stepsToAdvance; i += 1) {
          frameIdx = nextWalkFrameIndex(frameIdx);
        }
        setWalkFrame(frameIdx);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      const finalRight = Math.round(currentRight);
      offsetRef.current = { ...offsetRef.current, right: finalRight };
      setPrefs((current) =>
        current.offset.right === finalRight
          ? current
          : { ...current, offset: { ...current.offset, right: finalRight } },
      );
    };
  }, [activity.kind, prefs.collapsed, prefs.strollEnabled, pageHidden, dragging, hovered]);

  // Close right-click control bar on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (stageRef.current && stageRef.current.contains(event.target as Node)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Cleanup all timers on unmount.
  useEffect(() => {
    return () => {
      window.clearTimeout(bubbleTimerRef.current ?? undefined);
      window.clearTimeout(hopTimerRef.current ?? undefined);
      window.clearTimeout(landTimerRef.current ?? undefined);
      window.clearTimeout(activityTimerRef.current ?? undefined);
    };
  }, []);

  const handlePoke = useStableCallback(() => {
    const now = Date.now();
    lastUserInputRef.current = now;
    const recentPokes = pokeHistoryRef.current.filter((t) => now - t < 2200);
    recentPokes.push(now);
    pokeHistoryRef.current = recentPokes;
  
    lineIndexRef.current += 1;
    setFacing("left");
  
    if (recentPokes.length >= 3) {
      pokeHistoryRef.current = [];
      runTimedActivity({ kind: "cheer" }, 3000);
      showBubble(pickActionLine("combo", lineIndexRef.current), 4000);
      triggerHop();
      return;
    }
  
    if (state === "idle") {
      runTimedActivity({ kind: "giggle" }, 2600);
      showBubble(pickActionLine("giggle", lineIndexRef.current), 3800);
    } else if (state === "done") {
      runTimedActivity({ kind: "cheer" }, 2800);
      showBubble(pickActionLine("cheer", lineIndexRef.current), 4000);
    } else {
      runTimedActivity({ kind: "giggle" }, 1800);
      showBubble(pickPetLine(state, lineIndexRef.current), 4000);
    }
    triggerHop();
  });

  const handleDoubleClick = useStableCallback(() => {
    lastUserInputRef.current = Date.now();
    lineIndexRef.current += 1;
    setFacing("left");
    runTimedActivity({ kind: "cheer" }, 3200);
    showBubble(pickActionLine("cheer", lineIndexRef.current), 4200);
    triggerHop();
  });

  const handlePlayNextAction = useStableCallback(() => {
    lastUserInputRef.current = Date.now();
    const next = ALL_IDLE_ACTIVITIES[actionCycleRef.current % ALL_IDLE_ACTIVITIES.length]!;
    actionCycleRef.current += 1;
    if (next === "walk") {
      if (!prefs.strollEnabled) {
        setPrefs((current) => ({ ...current, strollEnabled: true }));
      }
      setHovered(false);
    }
    triggerIdleActivity(next, true);
  });

  // Resolve active sprite pose, CSS motion key, and layered accent.
  // Keep `done` in calm `idle` standby after its short transition celebration so she never
  // loops holding her glasses and hopping for 10 minutes.
  let pose: PetPose = state === "done" ? "idle" : state;
  let motion: PetMotion = state === "done" ? "idle" : state;
  let accent: PetAccent = "none";

  if (dragging) {
    pose = "drag";
    motion = "drag";
    accent = "none";
  } else if (activity.kind === "walk") {
    pose = resolveWalkPose(walkFrame);
    motion = "walk";
    accent = "none";
  } else if (activity.kind === "coffee") {
    pose = "coffee";
    motion = "coffee";
    accent = "steam";
  } else if (activity.kind === "music") {
    pose = "music";
    motion = "music";
    accent = "music";
  } else if (activity.kind === "stretch") {
    pose = "stretch";
    motion = "stretch";
    accent = "none";
  } else if (activity.kind === "curious") {
    pose = "waiting";
    motion = "waiting";
    accent = "curious";
  } else if (activity.kind === "eureka") {
    pose = "giggle";
    motion = "eureka";
    accent = "spark";
  } else if (activity.kind === "doze") {
    pose = "doze";
    motion = "doze";
    accent = "sleep";
  } else if (activity.kind === "giggle") {
    pose = "giggle";
    motion = "giggle";
    accent = "spark";
  } else if (activity.kind === "cheer") {
    pose = "giggle";
    motion = "done";
    accent = "celebrate";
  } else if (activity.kind === "think") {
    pose = "waiting";
    motion = "waiting";
    accent = "curious";
  }

  if (prefs.collapsed) {
    return (
      <div
        className="muteki-pet-anchor"
        style={{ right: 16, bottom: 16 }}
        data-muteki-pet="collapsed"
      >
        <button
          type="button"
          className="muteki-pet-collapsed-btn"
          title="叫出 Muteki 桌宠"
          aria-label="叫出 Muteki 桌宠"
          onClick={() => {
            lastUserInputRef.current = Date.now();
            setPrefs((current) => ({ ...current, collapsed: false }));
            lineIndexRef.current += 1;
            runTimedActivity({ kind: "giggle" }, 2200);
            showBubble(pickPetLine(state, lineIndexRef.current), 3600);
            triggerHop();
          }}
        >
          <img src={chiefAvatar} alt="Muteki" draggable={false} />
        </button>
      </div>
    );
  }

  return (
    <div
      className="muteki-pet-anchor"
      style={{ right: prefs.offset.right, bottom: prefs.offset.bottom }}
      data-muteki-pet="expanded"
    >
      <div ref={strollTrackRef} className="muteki-pet-stroll-track">
        {bubble ? (
          <div className="muteki-pet-bubble" role="status" aria-live="polite">
            {bubble}
          </div>
        ) : null}

        <div
          ref={stageRef}
          className="muteki-pet-stage"
          data-pet-state={state}
          data-pet-motion={motion}
          data-pet-pose={pose}
          data-facing={activity.kind === "walk" ? facing : "left"}
          data-hop={hopping ? "true" : undefined}
          data-land={landing ? "true" : undefined}
          data-dragging={dragging ? "true" : undefined}
          data-menu-open={menuOpen ? "true" : undefined}
          onPointerEnter={() => {
            setHovered(true);
            stopStroll();
            if (activity.kind !== "doze") return;
            lastUserInputRef.current = Date.now();
            lineIndexRef.current += 1;
            runTimedActivity({ kind: "giggle" }, 2000);
            showBubble(pickActionLine("wake", lineIndexRef.current), 3600);
            triggerHop();
          }}
          onPointerLeave={() => setHovered(false)}
          onContextMenu={(event) => {
            event.preventDefault();
            setMenuOpen((open) => !open);
          }}
          onDoubleClick={(event) => {
            if ((event.target as HTMLElement).closest(".muteki-pet-controls")) return;
            setMenuOpen(false);
            handleDoubleClick();
          }}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest(".muteki-pet-controls")) return;
            if (event.button !== 0) return;
            setMenuOpen(false);
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = {
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              lastX: event.clientX,
              startOffset: offsetRef.current,
              moved: false,
              distance: 0,
            };
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            const stepDx = event.clientX - drag.lastX;
            drag.lastX = event.clientX;
            const dist = Math.hypot(dx, dy);
            drag.distance = dist;
            if (!drag.moved && dist < 5) return;
            if (!drag.moved) {
              drag.moved = true;
              setDragging(true);
              clearActivityTimer();
              setActivity({ kind: "base" });
            }
            const clampedTilt = Math.max(-10, Math.min(10, -stepDx * 0.65));
            setDragTiltDeg(clampedTilt);
            const next = clampPetOffset(
              { right: drag.startOffset.right - dx, bottom: drag.startOffset.bottom - dy },
              { width: window.innerWidth, height: window.innerHeight },
              MUTEKI_PET_SIZE,
            );
            setPrefs((current) => ({ ...current, offset: next }));
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            const wasMoved = drag.moved;
            const distance = drag.distance;
            dragRef.current = null;
            setDragging(false);
            setDragTiltDeg(0);
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
            if (wasMoved) {
              triggerLand();
              if (distance >= MUTEKI_PET_LONG_DRAG_PX) {
                lineIndexRef.current += 1;
                showBubble(pickActionLine("moved", lineIndexRef.current), 3400);
              }
            } else {
              handlePoke();
            }
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            setDragging(false);
            setDragTiltDeg(0);
          }}
        >
          <span className="muteki-pet-shadow" aria-hidden="true" />
          <PetAccents accent={accent} />

          <button
            type="button"
            className="muteki-pet-sprite-btn"
            aria-label={`Muteki (${pose})`}
            title="单击互动 · 双击欢呼 · 按住拖动 · 右键菜单"
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handlePoke();
              }
            }}
          >
            <span className="muteki-pet-flipper">
              <img
                src={SPRITES[pose]}
                alt="Muteki"
                className="muteki-pet-sprite"
                style={
                  dragging
                    ? {
                        transform: `translateY(-7px) scale(1.03) rotate(${dragTiltDeg.toFixed(1)}deg)`,
                      }
                    : undefined
                }
                draggable={false}
                decoding="async"
              />
            </span>
          </button>

          <span className="muteki-pet-status-dot" aria-hidden="true" />

          <div className="muteki-pet-controls">
            <button
              type="button"
              className="muteki-pet-ctrl-btn"
              data-active={prefs.strollEnabled ? "true" : "false"}
              title={prefs.strollEnabled ? "关闭自动散步" : "开启自动散步"}
              aria-label={prefs.strollEnabled ? "关闭自动散步" : "开启自动散步"}
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen(false);
                const nextEnabled = !prefs.strollEnabled;
                if (!nextEnabled) stopStroll();
                setPrefs((current) => ({ ...current, strollEnabled: nextEnabled }));
                showBubble(
                  nextEnabled ? "好嘞，闲着时我顺道溜达溜达～" : "明白，我就老实蹲这儿不动哈",
                  3200,
                );
              }}
            >
              <Footprints className="size-3" />
            </button>
            <button
              type="button"
              className="muteki-pet-ctrl-btn"
              title="换个动作玩一下"
              aria-label="切换 Muteki 动作"
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen(false);
                handlePlayNextAction();
              }}
            >
              <Shuffle className="size-3" />
            </button>
            <button
              type="button"
              className="muteki-pet-ctrl-btn"
              title="收起到右下角（可在外观设置中彻底关闭）"
              aria-label="收起 Muteki 桌宠"
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen(false);
                clearActivityTimer();
                setActivity({ kind: "base" });
                setBubble(null);
                setPrefs((current) => ({ ...current, collapsed: true }));
              }}
            >
              <X className="size-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
