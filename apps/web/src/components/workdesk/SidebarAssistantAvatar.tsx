import type { OrgBot } from "@t3tools/contracts";
import type { CSSProperties } from "react";
import { mascotId, type MascotState } from "./assistantMascotState";
import { STARDUST_STAR_PATH } from "../starShape";
import "./sidebarAssistantAvatar.css";

const shapes = {
  crown: {
    d: "M9 38Q6 19 20 27L32 35Q36 38 39 32L46 17Q51 7 57 18L64 33Q66 38 71 35L83 27Q96 19 92 40L86 73Q84 86 72 86H29Q16 86 14 73Z",
    ey: 59,
    dx: 11,
    ex: 50,
  },
  launch: {
    d: "M15 55C13 37 33 14 45 7Q50 4 55 7C68 15 87 36 85 55L94 73Q98 85 85 82L71 79Q64 84 50 84Q36 84 29 79L15 82Q2 85 6 73Z M37 87Q50 92 63 87L57 94Q50 102 43 94Z",
    ey: 53,
    dx: 11,
    ex: 50,
  },
  page: {
    d: "M15 28Q15 12 31 12H57L57 30Q57 40 67 40H86V73Q86 89 70 89H30Q15 89 15 73Z M64 14L84 33H69Q64 33 64 28Z",
    ey: 57,
    dx: 11,
    ex: 47,
  },
  radar: {
    d: "M14 50Q15 32 35 29L47 28L58 15A8 8 0 1 1 64 20L58 28L66 29Q85 32 86 50L91 51Q96 52 96 59V65Q96 72 89 73L84 74Q80 88 63 89H37Q19 88 16 74L11 73Q4 72 4 65V59Q4 52 9 51Z",
    ey: 58,
    dx: 11,
    ex: 50,
  },
  star: {
    d: STARDUST_STAR_PATH,
    ey: 17.9,
    dx: 4.4,
  },
  sq: {
    d: "M12 3.5H20Q28.5 3.5 28.5 12V20Q28.5 28.5 20 28.5H12Q3.5 28.5 3.5 20V12Q3.5 3.5 12 3.5Z",
    ey: 16,
    dx: 4.9,
  },
  circ: {
    d: "M16 2.4A13.6 13.6 0 1 1 15.99 2.4Z",
    ey: 16,
    dx: 4.8,
  },
  hex: {
    d: "M12.36 3.5Q16 1.4 19.64 3.5L25.01 6.6Q28.64 8.7 28.64 12.9L28.64 19.1Q28.64 23.3 25.01 25.4L19.64 28.5Q16 30.6 12.36 28.5L6.99 25.4Q3.36 23.3 3.36 19.1L3.36 12.9Q3.36 8.7 6.99 6.6Z",
    ey: 16,
    dx: 4.8,
  },
} as const;

const identities = {
  xingbao: ["crown", "#8271e6", "#a492ff"],
  fabanguan: ["launch", "#df8050", "#f49b68"],
  zhubian: ["page", "#d66888", "#f086a7"],
  xunjian: ["radar", "#399885", "#64c4ad"],
} as const;

const customShapes = ["star", "sq", "circ", "hex"] as const;
const customColors = [
  ["#4F78B6", "#7096D1"],
  ["#7D893D", "#9AA956"],
  ["#887064", "#A98D7F"],
] as const;

type Bot = Pick<OrgBot, "id" | "isChief"> & { readonly name?: string | undefined };

export function sidebarAvatarAppearance(bot: Bot) {
  const id = mascotId(bot);
  if (id !== "default") return identities[id];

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

export function SidebarAssistantAvatar({
  bot,
  state,
  size,
}: {
  bot: Bot;
  size?: number | undefined;
  state?: MascotState | "thinking" | undefined;
}) {
  const [shape, light, dark] = sidebarAvatarAppearance(bot);
  const face = shapes[shape];
  const native = "ex" in face;
  const { d, ey, dx } = face;
  const x = native ? face.ex : 16;
  const width = native ? 10 : 3.4;
  const height = native ? 21.5 : 7.8;
  return (
    <span
      aria-hidden="true"
      className="sidebar-assistant-avatar"
      data-assistant-mascot={mascotId(bot)}
      data-assistant-mascot-state={sidebarAvatarState(state)}
      style={
        {
          "--avatar-light": light,
          "--avatar-dark": dark,
          "--sz": size === undefined ? undefined : size + "px",
        } as CSSProperties
      }
    >
      <svg viewBox="0 0 32 32" data-assistant-mascot-visible="" data-shape={shape}>
        <circle className="ring" cx="16" cy="16" r="14.6" />
        <g data-crew-pose="">
          <g transform={native ? "scale(.32)" : undefined}>
            <path className="body" d={d} />
            <g className="f">
              {[-1, 1].map((dir) => (
                <g className={dir === -1 ? "e l" : "e r"} key={dir}>
                  <rect
                    x={x + dir * dx - width / 2}
                    y={ey - height / 2}
                    width={width}
                    height={height}
                    rx={width / 2}
                  />
                </g>
              ))}
              <circle className="d3" cx={x} cy={ey} r={width / 2} />
            </g>
          </g>
        </g>
      </svg>
      <span className="badge" />
    </span>
  );
}
