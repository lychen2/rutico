import { GTProvider } from "gt-react";
import { memo } from "react";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import zh from "../../i18n/translations/zh.json";
import { useWorkdeskCopy } from "./useWorkdeskCopy";

const AssistantCopy = memo(function AssistantCopy() {
  const { text, name } = useWorkdeskCopy();
  return <><span>{[text("Stardust"), name({ id: "bot-chief", name: "星尘总管家" }), text("Tasks"), text("Configure assistant"), text("Connect an account to send messages.")].join("/")}</span><input defaultValue="draft" /></>;
});

it("switches workdesk labels in both directions without replacing the draft", async () => {
  const tree = (locale: string) => <GTProvider locale={locale} translations={{ zh, en: {} } as never}><AssistantCopy /></GTProvider>;
  await using screen = await render(tree("zh"), { router: false });
  const draft = screen.container.querySelector("input");
  expect(screen.container.textContent).toContain("星尘/星尘总管家/任务清单/设定/连接模型账号后，就能发送消息。");
  await screen.rerender(tree("en"));
  expect(screen.container.textContent).toContain("Stardust/Stardust chief/Tasks/Configure assistant/Connect an account to send messages.");
  await screen.rerender(tree("zh"));
  expect(screen.container.textContent).toContain("星尘/星尘总管家/任务清单/设定/连接模型账号后，就能发送消息。");
  expect(screen.container.querySelector("input")).toBe(draft);
  expect(draft?.value).toBe("draft");
});
