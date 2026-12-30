import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { WorkdeskBotHeader } from "./WorkdeskBotHeader";

it("follows the conversation model and falls back to the assistant preset", async () => {
  const bot = sampleOrgSnapshot().bots.find((item) => item.isChief)!;
  expect(bot.modelSelection?.model).toBe("claude-opus-5-5");
  const header = (model: string | null) => <WorkdeskBotHeader bot={bot} model={model} />;
  await using view = await render(header("claude-opus-5-6"), { router: false });
  const label = () => view.container.querySelector("[data-workdesk-bot-model]")?.textContent;
  expect(label()).toBe("Opus 5.6");
  await view.rerender(header("claude-sonnet-5-5"));
  expect(label()).toBe("Sonnet 5.5");
  await view.rerender(header(null));
  expect(label()).toBe("Opus 5.5");
  expect(bot.modelSelection?.model).toBe("claude-opus-5-5");
});
