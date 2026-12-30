/** The outer dots of the 3×3 matrix, clockwise from the top left. */
const LAP = [0, 1, 2, 5, 8, 7, 6, 3];
/** How each dot rests; `workdeskGrid.css` paints the same values. */
export const DOT_REST = [1, 1, 1, 0.6, 0.2, 0.2, 0.2, 0.2, 0.2];

const playing = new Map<Animation, Element>();
let reducedMotion: MediaQueryList | null = null;

function still(): boolean {
  return (
    document.visibilityState !== "visible" ||
    !document.hasFocus() ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function stopIfStill() {
  if (still()) stopSidebarMotion();
}

/** Listeners exist only while something moves. */
function watch(on: boolean) {
  const change = on ? "addEventListener" : "removeEventListener";
  window[change]("blur", stopSidebarMotion);
  document[change]("visibilitychange", stopIfStill);
  if (on) reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  reducedMotion?.[change]("change", stopIfStill);
}

function forget(animation: Animation) {
  if (playing.delete(animation) && playing.size === 0) watch(false);
}

/**
 * Every keyframe sits on a 30 fps grid: smooth to the eye, and the window composites half as
 * often as it would at the display rate, which is most of what a short animation costs.
 */
const FRAME_MS = 1000 / 30;

type Pose = readonly [frame: number, style: Keyframe];

function run(
  host: Element,
  element: Element | null | undefined,
  frames: number,
  poses: readonly Pose[],
  delayFrames: number,
  done?: () => void,
) {
  if (!element) return;
  const keyframes = poses.map(([frame, style], index) => ({
    ...style,
    offset: frame / frames,
    easing: `steps(${(poses[index + 1]?.[0] ?? frames + 1) - frame})`,
  }));
  const animation = element.animate(keyframes, {
    duration: frames * FRAME_MS,
    delay: delayFrames * FRAME_MS,
  });
  if (playing.size === 0) watch(true);
  playing.set(animation, host);
  animation.onfinish = animation.oncancel = () => {
    done?.();
    forget(animation);
  };
}

function lap(row: Element) {
  const dots = row.querySelector("[data-workdesk-dots]")?.children;
  LAP.forEach((dot, step) => {
    const rest = DOT_REST[dot]!;
    run(
      row,
      dots?.[dot],
      18,
      [
        [0, { opacity: rest }],
        [3, { opacity: 0.2 }],
        [7, { opacity: 1 }],
        [14, { opacity: 0.2 }],
        [18, { opacity: rest }],
      ],
      step * 2,
    );
  });
}

/**
 * A glance left and right and a two pixel lift; the face itself does not change. Moving a shape
 * inside an SVG lays it out again on every frame, so for the glance the eyes ride on a copy of
 * their own, which goes as soon as it ends.
 */
function glance(row: Element) {
  const avatar = row.querySelector(".sidebar-assistant-avatar");
  const art = avatar?.querySelector("svg");
  const face = art?.querySelector<SVGElement>(".f");
  if (!avatar || !art || !face || avatar.querySelector("[data-beat-eyes]")) return;
  const eyes = art.cloneNode(true) as SVGSVGElement;
  for (const part of eyes.querySelectorAll(".body, .ring")) part.remove();
  eyes.removeAttribute("data-assistant-mascot-visible");
  eyes.setAttribute("data-beat-eyes", "");
  avatar.append(eyes);
  face.style.visibility = "hidden";
  run(
    row,
    eyes,
    18,
    [
      [0, { transform: "none" }],
      [5, { transform: "translate(-1.2px, 0.2px)" }],
      [12, { transform: "translate(1px, -0.2px)" }],
      [18, { transform: "none" }],
    ],
    0,
    () => {
      eyes.remove();
      face.style.visibility = "";
    },
  );
  run(
    row,
    avatar,
    18,
    [
      [0, { transform: "none" }],
      [8, { transform: "translateY(-2px)" }],
      [18, { transform: "none" }],
    ],
    0,
  );
}

/** Rows that stopped working keep nothing moving. */
export function settleSidebarMotion() {
  for (const [animation, host] of playing) {
    if (!host.isConnected || !host.hasAttribute("data-busy")) animation.cancel();
  }
}

export function stopSidebarMotion() {
  for (const animation of playing.keys()) animation.cancel();
}

/** `row:<thread key>` and `bot:<id>`, moved only where they are busy and on screen. */
export function playSidebarBeat(targets: ReadonlySet<string>) {
  if (still()) return;
  for (const target of targets) {
    const split = target.indexOf(":");
    const id = CSS.escape(target.slice(split + 1));
    const bot = target.slice(0, split) === "bot";
    const rows = document.querySelectorAll(
      `[data-workdesk-${bot ? "assistant" : "row"}="${id}"][data-busy]`,
    );
    for (const row of rows) {
      // `observeVisibleAnimation` marks what is scrolled or folded away.
      const slot = bot ? row.querySelector<HTMLElement>("[data-workdesk-assistant-avatar]") : row;
      if ((slot as HTMLElement).style.getPropertyValue("--visible-animation-state") !== "running") {
        continue;
      }
      if (bot) glance(row);
      else lap(row);
    }
  }
}
