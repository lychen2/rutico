import type { OrgBot } from "@t3tools/contracts";
import type { CSSProperties } from "react";
import { mascotId, type MascotState } from "./assistantMascotState";
import chiefAvatar from "./avatars/chief.webp";
import computeAvatar from "./avatars/compute.webp";
import designAvatar from "./avatars/design.webp";
import execAvatar from "./avatars/exec.webp";
import researchAvatar from "./avatars/research.webp";
import reviewAvatar from "./avatars/review.webp";
import writingAvatar from "./avatars/writing.webp";
import "./sidebarAssistantAvatar.css";

const identities = {
  xingbao: ["chief", "#8b7ae8", "#b4a5ff", chiefAvatar],
  fabanguan: ["review", "#e08a58", "#f6a979", reviewAvatar],
  zhubian: ["writing", "#d97196", "#f395b6", writingAvatar],
  xunjian: ["research", "#44a590", "#6fd0b9", researchAvatar],
  zhixing: ["exec", "#3b78d8", "#6ea4f5", execAvatar],
  jisuan: ["compute", "#68789e", "#97a8cf", computeAvatar],
  sheji: ["design", "#d99b38", "#f4c063", designAvatar],
} as const;

const customShapes = ["petal", "gem", "orb", "prism"] as const;
const customColors = [
  ["#6d88cf", "#93aee8"],
  ["#899954", "#acc074"],
  ["#a87f9f", "#cb9fc1"],
  ["#6c97a8", "#8ebbd0"],
] as const;

type Bot = Pick<OrgBot, "id" | "isChief"> & { readonly name?: string | undefined };

export function sidebarAvatarAppearance(bot: Bot) {
  const id = mascotId(bot);
  if (id !== "default") {
    const [shape, light, dark] = identities[id];
    return [shape, light, dark] as const;
  }

  let hash = 2166136261;
  for (const character of (bot.name || bot.id).normalize("NFC")) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  }
  const key = hash >>> 0;
  const shape = customShapes[key % customShapes.length]!;
  const [light, dark] = customColors[Math.floor(key / customShapes.length) % customColors.length]!;
  return [shape, light, dark] as const;
}

export function sidebarAvatarState(state: MascotState | "thinking" = "idle") {
  return state;
}

function monogramFor(bot: Bot): string {
  const text = (bot.name || bot.id).trim();
  const first = Array.from(text)[0];
  return first ? first.toUpperCase() : "M";
}

export function SidebarAssistantAvatar({
  bot,
  state,
  size,
}: {
  bot: Bot;
  size?: number | undefined;
  state?: MascotState | "thinking" | undefined;
}) {
  const id = mascotId(bot);
  const [shape, light, dark] = sidebarAvatarAppearance(bot);
  const portrait = id === "default" ? null : identities[id][3];

  return (
    <span
      aria-hidden="true"
      className="sidebar-assistant-avatar"
      data-assistant-mascot={id}
      data-assistant-mascot-state={sidebarAvatarState(state)}
      data-shape={shape}
      style={
        {
          "--avatar-light": light,
          "--avatar-dark": dark,
          "--sz": size === undefined ? undefined : `${size}px`,
        } as CSSProperties
      }
    >
      <span className="muteki-avatar-frame" data-assistant-mascot-visible="" data-crew-pose="">
        {portrait ? (
          <img
            src={portrait}
            alt=""
            className="muteki-avatar-img"
            draggable={false}
            decoding="async"
          />
        ) : (
          <span className="muteki-avatar-monogram">{monogramFor(bot)}</span>
        )}
      </span>
      <span className="badge" />
    </span>
  );
}
