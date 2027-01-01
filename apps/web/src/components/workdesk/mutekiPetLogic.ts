import type { MascotState } from "./assistantMascotState";

export type PetPose =
  | "idle"
  | "working"
  | "waiting"
  | "walk1"
  | "walk2"
  | "walk3"
  | "walk4"
  | "walk5"
  | "walk6"
  | "coffee"
  | "giggle"
  | "stretch"
  | "doze"
  | "music"
  | "drag";

export const MUTEKI_PET_WALK_FRAMES: readonly PetPose[] = [
  "walk1",
  "walk2",
  "walk3",
  "walk4",
  "walk5",
  "walk6",
];

export const MUTEKI_PET_WALK_FRAME_MS = 125;

export type PetFacing = "left" | "right";

export type PetMotion =
  | "idle"
  | "working"
  | "waiting"
  | "done"
  | "walk"
  | "coffee"
  | "giggle"
  | "music"
  | "stretch"
  | "doze"
  | "eureka"
  | "drag";

export type PetAccent = "none" | "steam" | "music" | "spark" | "sleep" | "curious" | "celebrate";

export type IdleActivityKind = "walk" | "coffee" | "music" | "stretch" | "curious" | "eureka";

export const ALL_IDLE_ACTIVITIES: readonly IdleActivityKind[] = [
  "walk",
  "coffee",
  "music",
  "stretch",
  "curious",
  "eureka",
];

export interface MutekiPetOffset {
  readonly right: number;
  readonly bottom: number;
}

export interface MutekiPetPrefs {
  readonly collapsed: boolean;
  readonly strollEnabled: boolean;
  readonly offset: MutekiPetOffset;
}

export const MUTEKI_PET_ENABLED_KEY = "muteki:pet:enabled:v1";
export const MUTEKI_PET_STORAGE_KEY = "muteki:pet:prefs:v1";
export const MUTEKI_PET_SIZE = 104;
export const MUTEKI_PET_DEFAULT_OFFSET: MutekiPetOffset = { right: 24, bottom: 72 };
export const MUTEKI_PET_MIN_MARGIN = 12;
export const MUTEKI_PET_STROLL_MARGIN = 24;
export const MUTEKI_PET_STROLL_SPEED_PX_PER_SEC = 48;
export const MUTEKI_PET_DOZE_AFTER_MS = 180_000;
export const MUTEKI_PET_WELCOME_AWAY_MS = 120_000;
export const MUTEKI_PET_LONG_DRAG_PX = 160;

export const MUTEKI_PET_LINES: Record<MascotState, readonly string[]> = {
  idle: [
    "有啥想法随时叫我～",
    "累了就先歇口气，杂活丢给我就行",
    "今天进展咋样呀",
    "我就在这儿待命，不急哈",
  ],
  working: ["正在跑着呢，弄好了喊你", "稍等一下，我在帮你盯进度", "马上就好，喝口水歇会儿吧"],
  waiting: ["这边有件事等你拍板哟～", "等你点个头，咱们就接着往下走", "不急，有空看一眼确认下就好"],
  done: ["搞定啦，快来看看效果咋样～", "这块顺利收尾咯，验收一下呗", "弄好放这儿啦，直接用就行"],
};

export const MUTEKI_PET_ACTION_LINES = {
  coffee: [
    "趁空喝口热的，你也别老盯着屏幕啦～",
    "缓一缓，歇两分钟思路更顺哟",
    "给你留半杯精气神，慢慢来不急",
  ],
  giggle: [
    "嘿嘿，戳我干嘛呀～有事直接说",
    "哈哈，在呢在呢，随时听你差遣",
    "抓到你摸鱼啦～要不要顺手聊两句",
    "哟，精神不错嘛，咱们接下来干啥",
  ],
  combo: [
    "哈哈别连戳啦，痒～有急事直接派活呗",
    "好好好，我醒得透透的，说吧要搞啥大工程～",
    "三连击收到！这就打起十二分精神",
  ],
  walk: [
    "顺道溜达两步，活动下筋骨～",
    "巡个逻，看看哪儿还有活要搭把手",
    "在这边晃悠一下，喊我随时停住哦",
  ],
  cheer: [
    "漂亮！今天也是顺顺利利的一天～",
    "干得不错，继续保持这股劲头哟",
    "状态拉满啦，有啥想试的尽管上",
  ],
  music: [
    "哼两句小调，写代码节奏都顺手多啦",
    "这会儿挺安静，正好放松下耳朵～",
    "轻轻摇两下，灵感说不定自己就蹦出来了",
  ],
  stretch: [
    "伸个懒腰～你也顺便活动下肩颈呗",
    "坐久了容易僵，抬抬头看会儿远处哟",
    "呼，松快多了，接着来！",
  ],
  curious: [
    "唔，让我看看这边有啥新动静",
    "刚才那个点子好像挺有意思的哦",
    "在想下一块怎么拆更省事呢",
  ],
  eureka: [
    "噢！刚才灵光一闪，感觉有更巧的解法",
    "有想法了，等你想聊随时喊我～",
    "叮！突然想到个小窍门",
  ],
  doze: ["有点安静，先眯一小会儿……喊我马上醒", "呼……待机充电中，有事随时叫我"],
  wake: ["醒啦醒啦！刚刚打了个小盹，咱们接着来", "诶，你忙完回来啦？有啥要搭手的直接说"],
  moved: ["搬家咯～这边视野还挺不错嘛", "换个舒服角落蹲着，有事照旧喊我"],
  welcome_back: ["回来啦～刚才歇得咋样，接着推进还是先聊会儿？", "哟，好久不见，这边都稳着呢"],
} as const;

export type PetActionLineKey = keyof typeof MUTEKI_PET_ACTION_LINES;

export function pickPetLine(state: MascotState, index: number): string {
  const pool = MUTEKI_PET_LINES[state];
  return pool[Math.abs(index) % pool.length] ?? pool[0]!;
}

export function pickActionLine(action: PetActionLineKey, index: number): string {
  const pool = MUTEKI_PET_ACTION_LINES[action];
  return pool[Math.abs(index) % pool.length] ?? pool[0]!;
}

/**
 * Selects the next autonomous idle behavior while avoiding recent repeats so the pet
 * feels organic over long sessions rather than looping the same 2-3 motions.
 */
export function pickNextIdleActivity(
  recentHistory: readonly IdleActivityKind[],
  canStroll: boolean,
  rand: () => number = Math.random,
): IdleActivityKind {
  const eligible = canStroll
    ? ALL_IDLE_ACTIVITIES
    : ALL_IDLE_ACTIVITIES.filter((item) => item !== "walk");
  const cooldownWindow = Math.min(3, Math.max(1, eligible.length - 2));
  const recentSet = new Set(recentHistory.slice(-cooldownWindow));
  const fresh = eligible.filter((item) => !recentSet.has(item));
  const pool = fresh.length > 0 ? fresh : eligible;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rand())) * pool.length);
  return pool[idx] ?? pool[0]!;
}

export function clampPetOffset(
  offset: MutekiPetOffset,
  viewport: { readonly width: number; readonly height: number },
  petSize = MUTEKI_PET_SIZE,
): MutekiPetOffset {
  const maxRight = Math.max(
    MUTEKI_PET_MIN_MARGIN,
    viewport.width - petSize - MUTEKI_PET_MIN_MARGIN,
  );
  const maxBottom = Math.max(
    MUTEKI_PET_MIN_MARGIN,
    viewport.height - petSize - MUTEKI_PET_MIN_MARGIN,
  );
  return {
    right: Math.round(Math.min(maxRight, Math.max(MUTEKI_PET_MIN_MARGIN, offset.right))),
    bottom: Math.round(Math.min(maxBottom, Math.max(MUTEKI_PET_MIN_MARGIN, offset.bottom))),
  };
}

/**
 * Advances horizontal position by one stroll tick (using `right` CSS offset).
 * Moving left increases `right`; moving right decreases `right`.
 * Automatically reverses facing cleanly when reaching the stroll margin.
 */
export function stepPetStroll(input: {
  readonly right: number;
  readonly facing: PetFacing;
  readonly deltaSec: number;
  readonly viewportWidth: number;
  readonly speedPxPerSec?: number;
  readonly petSize?: number;
}): { readonly right: number; readonly facing: PetFacing; readonly bounced: boolean } {
  const petSize = input.petSize ?? MUTEKI_PET_SIZE;
  const speed = input.speedPxPerSec ?? MUTEKI_PET_STROLL_SPEED_PX_PER_SEC;
  const minRight = MUTEKI_PET_STROLL_MARGIN;
  const maxRight = Math.max(minRight, input.viewportWidth - petSize - MUTEKI_PET_STROLL_MARGIN);
  if (maxRight <= minRight) {
    return { right: minRight, facing: input.facing, bounced: false };
  }

  const direction = input.facing === "left" ? 1 : -1;
  const rawNext = input.right + direction * speed * Math.max(0, input.deltaSec);

  if (rawNext >= maxRight) {
    return { right: maxRight, facing: "right", bounced: true };
  }
  if (rawNext <= minRight) {
    return { right: minRight, facing: "left", bounced: true };
  }
  return { right: rawNext, facing: input.facing, bounced: false };
}

export function resolvePetFacingForTarget(
  currentRight: number,
  viewportWidth: number,
  preferred: PetFacing,
  petSize = MUTEKI_PET_SIZE,
): PetFacing {
  const maxRight = Math.max(
    MUTEKI_PET_STROLL_MARGIN,
    viewportWidth - petSize - MUTEKI_PET_STROLL_MARGIN,
  );
  if (currentRight <= MUTEKI_PET_STROLL_MARGIN + 36) return "left";
  if (currentRight >= maxRight - 36) return "right";
  return preferred;
}

export function nextWalkFrameIndex(
  current: number,
  frameCount = MUTEKI_PET_WALK_FRAMES.length,
): number {
  const safeCount = Math.max(1, Math.floor(frameCount));
  return (((Math.floor(current) + 1) % safeCount) + safeCount) % safeCount;
}

export function resolveWalkPose(frameIndex: number): PetPose {
  const len = MUTEKI_PET_WALK_FRAMES.length;
  const idx = ((Math.floor(frameIndex) % len) + len) % len;
  return MUTEKI_PET_WALK_FRAMES[idx] ?? "walk1";
}

export function parsePetPrefs(raw: string | null): MutekiPetPrefs {
  if (!raw) {
    return { collapsed: false, strollEnabled: true, offset: MUTEKI_PET_DEFAULT_OFFSET };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MutekiPetPrefs>;
    const right =
      typeof parsed.offset?.right === "number" && Number.isFinite(parsed.offset.right)
        ? parsed.offset.right
        : MUTEKI_PET_DEFAULT_OFFSET.right;
    const bottom =
      typeof parsed.offset?.bottom === "number" && Number.isFinite(parsed.offset.bottom)
        ? parsed.offset.bottom
        : MUTEKI_PET_DEFAULT_OFFSET.bottom;
    return {
      collapsed: Boolean(parsed.collapsed),
      strollEnabled: typeof parsed.strollEnabled === "boolean" ? parsed.strollEnabled : true,
      offset: { right, bottom },
    };
  } catch {
    return { collapsed: false, strollEnabled: true, offset: MUTEKI_PET_DEFAULT_OFFSET };
  }
}
