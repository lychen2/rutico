import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { writeLocalStorageValue } from "../../hooks/useLocalStorage";
import { MutekiPet } from "./MutekiPet";
import { MUTEKI_PET_ENABLED_KEY, MUTEKI_PET_STORAGE_KEY } from "./mutekiPetLogic";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";

it("collapses and restores Muteki and honors the appearance switch while mounted", async () => {
  await page.viewport(1280, 800);
  await using view = await render(
    <>
      {["bot-exec", "bot-compute", "bot-design"].map((id) => (
        <SidebarAssistantAvatar key={id} bot={{ id, isChief: false }} size={40} />
      ))}
      <MutekiPet />
    </>,
    { router: false },
  );
  const pet = view.getByRole("button", { name: /^Muteki \(/ });
  await userEvent.click(pet, { button: "right" });
  const collapse = view.getByRole("button", { name: "收起 Muteki 桌宠" });
  await expect.element(collapse).toBeVisible();
  await Promise.all(Array.from(view.container.querySelectorAll("img"), (img) => img.decode()));
  await userEvent.click(view.getByRole("button", { name: /^(开启|关闭)自动散步$/ }));
  await userEvent.click(pet, { button: "right" });
  await userEvent.click(collapse);
  await userEvent.click(view.getByRole("button", { name: "叫出 Muteki 桌宠" }));
  await expect.element(pet).toBeVisible();
  await act(() => writeLocalStorageValue(MUTEKI_PET_ENABLED_KEY, false, true, Schema.Boolean));
  await expect.element(pet).not.toBeInTheDocument();
  localStorage.removeItem(MUTEKI_PET_ENABLED_KEY);
  localStorage.removeItem(MUTEKI_PET_STORAGE_KEY);
});
