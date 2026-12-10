// Muteki S3 Optical Twilight Prism reasoning effort slider: slim 30px frosted optical strip with
// velocity-driven chromatic dispersion, Fresnel glass rim highlights, velvety focus blooms, and
// 1:1 stop alignment with the radio buttons rendered below.
import { part, plural, useGT, useLocale } from "gt-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import {
  OPTICAL_STORY_ZH,
  type OpticalFocusPulse,
  type OpticalStoryBeat,
  drawMutekiOpticalScene,
  opticalRgbCss,
  opticalStoryAtRatio,
  sampleOpticalAccent,
  sampleOpticalRgb,
} from "./mutekiOpticalScene";

const TRACK_H = 30;
const IDLE_SLEEP_MS = 1050;
const FALLBACK_PAD = 18;

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

function readIsLightTheme(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  if (root.classList.contains("dark")) return false;
  if (root.classList.contains("light")) return true;
  return !window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function computeStopXs(
  root: HTMLElement | null,
  wrap: HTMLElement | null,
  count: number,
  trackWidth: number,
): number[] {
  if (root && wrap && trackWidth > 0) {
    const radios = Array.from(root.querySelectorAll<HTMLElement>('[role="radio"]'));
    if (radios.length === count && count > 1) {
      const wrapRect = wrap.getBoundingClientRect();
      const measured = radios.map((radio) => {
        const rect = radio.getBoundingClientRect();
        return rect.left - wrapRect.left + rect.width / 2;
      });
      if (measured.every((x) => Number.isFinite(x) && x > 0 && x < trackWidth)) {
        return measured;
      }
    }
  }
  const usableW = Math.max(1, trackWidth);
  if (count <= 1) return [usableW / 2];
  const cell = usableW / count;
  return Array.from({ length: count }, (_, i) => {
    const centered = (i + 0.5) * cell;
    return Math.max(FALLBACK_PAD, Math.min(usableW - FALLBACK_PAD, centered));
  });
}

function resolveXForRatio(stopXs: readonly number[], ratio: number, trackWidth: number): number {
  if (stopXs.length < 2) return stopXs[0] ?? trackWidth / 2;
  const first = stopXs[0]!;
  const last = stopXs[stopXs.length - 1]!;
  return first + clamp01(ratio) * (last - first);
}

function appendFocusPulse(
  pulses: readonly OpticalFocusPulse[],
  elapsed: number,
  idx: number,
  count: number,
): OpticalFocusPulse[] {
  const ratio = count <= 1 ? 0 : idx / (count - 1);
  return [...pulses.slice(-4), { idx, born: elapsed, rgb: sampleOpticalRgb(ratio) }];
}

/**
 * Muteki S3 Optical Twilight Prism reasoning effort slider. Level radios are passed in as
 * `children` and render directly below the track; each optical stop dot and the crystal prism
 * bar align 1:1 with the horizontal centers of those radio buttons.
 */
export function CosmicEffortSlider(props: {
  readonly label: string;
  readonly options: ReadonlyArray<{ id: string; label: string }>;
  readonly value: string | null;
  readonly disabled?: boolean;
  readonly onChange: (id: string) => void;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const locale = useLocale();
  const isZh = locale.toLowerCase().startsWith("zh");
  const { options, value, disabled = false, onChange } = props;

  const rootRef = useRef<HTMLDivElement>(null);
  const wellRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const prismRef = useRef<HTMLDivElement>(null);

  const foundIndex = options.findIndex((o) => o.id === value);
  const selectedIndex = Math.max(0, foundIndex);
  const count = Math.max(1, options.length);
  const targetRatio = count <= 1 ? 0 : selectedIndex / (count - 1);

  const pointerId = useRef<number | null>(null);
  const committedOnUpRef = useRef(false);
  const stopXsRef = useRef<number[]>([]);
  const [dragging, setDragging] = useState(false);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [dragStory, setDragStory] = useState<OpticalStoryBeat | null>(null);

  const stateRef = useRef({
    ratio: targetRatio,
    target: targetRatio,
    vel: 0,
    tilt: 0,
    dispersion: 0,
    dragging: false,
    hoverX: null as number | null,
    lastIdx: selectedIndex,
    elapsed: 0,
    lastActivityMs: 0,
    hasPainted: false,
    focusPulses: [] as OpticalFocusPulse[],
  });

  const wakeLoopRef = useRef<(() => void) | null>(null);

  // Sync external selection changes into the spring target & soft optical focus pulse.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives imperative Canvas 2D spring & focus bloom when selection prop changes
  useEffect(() => {
    const st = stateRef.current;
    if (!st.dragging) {
      if (st.lastIdx !== selectedIndex) {
        st.focusPulses = appendFocusPulse(st.focusPulses, st.elapsed, selectedIndex, count);
        st.lastIdx = selectedIndex;
      }
      st.target = targetRatio;
      wakeLoopRef.current?.();
    }
  }, [selectedIndex, targetRatio, count]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns imperative Canvas 2D render loop & resize/theme listeners
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let lastTs = performance.now();

    const paint = (now: number, dt: number) => {
      const w = wrap.clientWidth || 320;
      const h = TRACK_H;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetCanvasW = Math.round(w * dpr);
      const targetCanvasH = Math.round(h * dpr);
      if (canvas.width !== targetCanvasW || canvas.height !== targetCanvasH) {
        canvas.width = targetCanvasW;
        canvas.height = targetCanvasH;
      }

      const st = stateRef.current;
      const stopXs = computeStopXs(rootRef.current, wrap, count, w);
      stopXsRef.current = stopXs;
      const nx = resolveXForRatio(stopXs, st.ratio, w);

      st.focusPulses = st.focusPulses.filter((p) => st.elapsed - p.born < 0.65);

      drawMutekiOpticalScene(ctx, {
        width: w,
        height: h,
        dpr,
        ratio: st.ratio,
        nx,
        velocity: st.vel,
        dispersion: st.dispersion,
        dragging: st.dragging,
        hoverX: st.hoverX,
        stopXs,
        focusPulses: st.focusPulses,
        elapsed: st.elapsed,
        isLight: readIsLightTheme(),
      });

      const prism = prismRef.current;
      if (prism) {
        const rgb = sampleOpticalRgb(st.ratio);
        prism.style.transform = `translate3d(${nx.toFixed(2)}px, 0, 0) rotate(${st.tilt.toFixed(2)}deg)`;
        prism.style.setProperty("--prism-glow", opticalRgbCss(rgb, 0.52));
        prism.style.setProperty("--prism-core", opticalRgbCss(rgb, 0.85));
      }

      st.hasPainted = true;
      void now;
      void dt;
    };

    const drawFrame = (now: number) => {
      raf = 0;
      const st = stateRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      st.elapsed += dt;

      if (motion.matches) {
        st.ratio = st.target;
        st.vel = 0;
        st.tilt = 0;
        st.dispersion = 0;
        st.focusPulses = [];
        paint(now, 0);
        canvas.dataset.renderState = "sleeping";
        return;
      }

      const stiffness = st.dragging ? 255 : 190;
      const damping = st.dragging ? 27 : 22;
      const diff = st.target - st.ratio;
      st.vel += (diff * stiffness - st.vel * damping) * dt;
      st.ratio = clamp01(st.ratio + st.vel * dt);

      const desiredTilt = Math.max(-4.0, Math.min(4.0, st.vel * 4.5));
      st.tilt += (desiredTilt - st.tilt) * Math.min(1, dt * 18);

      const desiredDisp = Math.min(1, Math.abs(st.vel) * 1.5 + (st.dragging ? 0.22 : 0));
      st.dispersion += (desiredDisp - st.dispersion) * Math.min(1, dt * 10);

      paint(now, dt);

      const settled =
        !st.dragging &&
        Math.abs(diff) < 0.0005 &&
        Math.abs(st.vel) < 0.001 &&
        Math.abs(st.tilt) < 0.04 &&
        st.dispersion < 0.01 &&
        st.focusPulses.length === 0 &&
        now - st.lastActivityMs > IDLE_SLEEP_MS;

      if (settled) {
        st.ratio = st.target;
        st.vel = 0;
        st.tilt = 0;
        st.dispersion = 0;
        paint(now, 0);
        canvas.dataset.renderState = "sleeping";
        return;
      }

      canvas.dataset.renderState = "active";
      raf = requestAnimationFrame(drawFrame);
    };

    const wake = () => {
      stateRef.current.lastActivityMs = performance.now();
      canvas.dataset.renderState = "active";
      if (raf === 0) {
        lastTs = performance.now();
        raf = requestAnimationFrame(drawFrame);
      }
    };

    wakeLoopRef.current = wake;
    const stopResize = observeResize(wrap, () => {
      stopXsRef.current = [];
      wake();
    });
    const onMotionChange = () => wake();
    motion.addEventListener("change", onMotionChange);
    wake();

    return () => {
      wakeLoopRef.current = null;
      stopResize();
      motion.removeEventListener("change", onMotionChange);
      if (raf !== 0) cancelAnimationFrame(raf);
    };
  }, [count]);

  const updateDragPreview = (clientX: number, trackEl: HTMLDivElement): number => {
    const rect = trackEl.getBoundingClientRect();
    const w = trackEl.clientWidth || rect.width || 320;
    const xs =
      stopXsRef.current.length === count
        ? stopXsRef.current
        : (stopXsRef.current = computeStopXs(rootRef.current, wrapRef.current, count, w));
    const localX = clientX - rect.left;
    const first = xs[0] ?? FALLBACK_PAD;
    const last = xs[xs.length - 1] ?? Math.max(first + 1, w - FALLBACK_PAD);
    const ratio = clamp01((localX - first) / Math.max(1, last - first));
    const nearIdx = count <= 1 ? 0 : Math.round(ratio * (count - 1));
    const st = stateRef.current;
    st.target = ratio;
    st.hoverX = localX;
    if (nearIdx !== st.lastIdx) {
      st.lastIdx = nearIdx;
      st.focusPulses = appendFocusPulse(st.focusPulses, st.elapsed, nearIdx, count);
      setPreviewIdx(nearIdx);
      setDragStory(opticalStoryAtRatio(count <= 1 ? 0 : nearIdx / (count - 1)));
    }
    return nearIdx;
  };

  const finishDrag = (commit: boolean, finalIdx?: number | null) => {
    pointerId.current = null;
    const st = stateRef.current;
    st.dragging = false;
    const targetIdx = commit ? (finalIdx ?? st.lastIdx) : selectedIndex;
    st.lastIdx = targetIdx;
    st.target = count <= 1 ? 0 : targetIdx / (count - 1);
    if (commit) {
      st.focusPulses = appendFocusPulse(st.focusPulses, st.elapsed, targetIdx, count);
    }
    setDragging(false);
    setPreviewIdx(null);
    setDragStory(null);
    wakeLoopRef.current?.();
    if (commit && targetIdx !== selectedIndex) {
      const option = options[targetIdx];
      if (option) onChange(option.id);
    }
  };

  const displayIdx = previewIdx ?? selectedIndex;
  const displayRatio = count <= 1 ? 0 : displayIdx / (count - 1);
  const activeOpt =
    previewIdx !== null ? options[previewIdx] : foundIndex >= 0 ? options[foundIndex] : undefined;
  const activeColor = sampleOpticalAccent(displayRatio);
  const levelLabel = activeOpt?.label ?? props.label;
  const storyKey = dragStory ?? opticalStoryAtRatio(displayRatio);

  return (
    <div
      ref={rootRef}
      data-cosmic-effort-slider
      data-cosmic-scene="optical"
      className={cn(disabled && "opacity-60")}
      onPointerEnter={() => wakeLoopRef.current?.()}
      onFocus={() => wakeLoopRef.current?.()}
    >
      <div data-cosmic-embed-head>
        <b>
          <span
            aria-hidden="true"
            data-cosmic-state-dot
            style={{ background: activeColor, boxShadow: `0 0 8px ${activeColor}` }}
          />
          <span className="truncate" data-cosmic-level-heading>
            {activeOpt ? gt`${{ control: props.label }} · ${{ level: levelLabel }}` : props.label}
          </span>
        </b>
      </div>
      <div data-cosmic-sub-row>
        <span key={storyKey} className="truncate" data-cosmic-story={storyKey}>
          {isZh ? OPTICAL_STORY_ZH[storyKey] : storyKey}
        </span>
        <span className="shrink-0 tabular-nums" data-cosmic-stage>
          {gt`${plural({ count }, { one: part`${{ count }} level`, other: part`${{ count }} levels` })}`}
        </span>
      </div>

      {count > 1 ? (
        <div ref={wellRef} data-cosmic-stage-well data-dragging={dragging || undefined}>
          <div
            ref={wrapRef}
            aria-hidden="true"
            data-cosmic-track
            data-locked={disabled || undefined}
            className={cn(
              disabled ? "cursor-not-allowed" : dragging ? "cursor-grabbing" : "cursor-grab",
            )}
            onPointerDown={(event) => {
              if (disabled || !event.isPrimary || event.button !== 0) return;
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                // Synthetic pointer events in tests may not be capturable.
              }
              stopXsRef.current = [];
              pointerId.current = event.pointerId;
              committedOnUpRef.current = false;
              stateRef.current.dragging = true;
              stateRef.current.lastIdx = selectedIndex;
              setDragging(true);
              setPreviewIdx(selectedIndex);
              updateDragPreview(event.clientX, event.currentTarget);
              wakeLoopRef.current?.();
            }}
            onPointerMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              stateRef.current.hoverX = event.clientX - rect.left;
              if (!disabled && pointerId.current === event.pointerId) {
                updateDragPreview(event.clientX, event.currentTarget);
              }
              wakeLoopRef.current?.();
            }}
            onPointerLeave={() => {
              stateRef.current.hoverX = null;
              wakeLoopRef.current?.();
            }}
            onPointerUp={(event) => {
              if (!disabled && pointerId.current === event.pointerId) {
                const finalIdx = updateDragPreview(event.clientX, event.currentTarget);
                committedOnUpRef.current = true;
                finishDrag(true, finalIdx);
              }
            }}
            onPointerCancel={(event) => {
              if (pointerId.current !== event.pointerId) return;
              finishDrag(false);
            }}
            onLostPointerCapture={(event) => {
              if (pointerId.current !== event.pointerId) return;
              finishDrag(committedOnUpRef.current);
            }}
          >
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 block size-full rounded-full"
            />
          </div>
          <div
            ref={prismRef}
            aria-hidden="true"
            data-optical-prism-bar
            style={{ "--prism-glow": activeColor, "--prism-core": activeColor } as CSSProperties}
          />
        </div>
      ) : null}
      {props.children}
    </div>
  );
}
