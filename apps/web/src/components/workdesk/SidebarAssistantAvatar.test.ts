import { expect, it } from "vite-plus/test";
import { sidebarAvatarAppearance, sidebarAvatarState } from "./SidebarAssistantAvatar";

it("keeps the completion gesture and defaults missing states to idle", () => {
  expect(
    ([undefined, "idle", "done", "working", "waiting", "thinking"] as const).map(
      sidebarAvatarState,
    ),
  ).toEqual(["idle", "idle", "done", "working", "waiting", "thinking"]);
});

it("assigns custom appearances by name and uses a distinct palette", () => {
  const bot = { id: "custom", isChief: false, name: "测试助手" };
  const appearance = sidebarAvatarAppearance(bot);
  expect(sidebarAvatarAppearance({ ...bot, id: "copied" })).toEqual(appearance);
  for (const id of ["bot-chief", "bot-release", "bot-media", "bot-radar"]) {
    const builtin = sidebarAvatarAppearance({ ...bot, id });
    expect(appearance[1]).not.toBe(builtin[1]);
    expect(appearance[2]).not.toBe(builtin[2]);
  }
});
