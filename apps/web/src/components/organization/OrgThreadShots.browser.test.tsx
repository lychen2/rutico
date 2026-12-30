import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import stylesheet from "~/index.css?inline";
import { getRouter } from "~/router";
import { useOrgSnapshotOverride } from "~/state/organization";
import { applyThemePalette } from "~/themePalette";
import { useWorkbenchMode } from "~/workbenchMode";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import { testUiLocale } from "../../../test/uiLocale";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { sampleOrgSnapshot } from "./orgFixtures";

// The socket is the only fake layer.
vi.mock("../../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});
vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const SHOTS = import.meta.env.VITE_ORG_SHOTS;

/**
 * Screenshots of a Bot thread in the real app (header crumb, folded dispatch prompt, round
 * status, decision, composer with the Bot badge, stats segment, 工作项 tab) and the composer's
 * model picker, in both themes. Runs only with VITE_ORG_SHOTS set.
 */
it.skipIf(!SHOTS)("captures a Bot thread and its model picker in both themes", async () => {
  using _locale = testUiLocale("zh-CN");
  await page.viewport(1440, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const base = threadWithHistory("thread-duty-demo", 1);
  const goal = "从今天开始，你负责持续整理示例图库";
  const thread = {
    ...base,
    title: "持续整理示例图库",
    items: base.items.map((item) =>
      item.type === "user_message"
        ? {
            ...item,
            text: `【Bot · 星尘总管家】\n长期职责\n\n准则：示例准则\n记忆：示例记忆\n授权：可改代码、本地提交\n\n${goal}\n\n每轮结束调用 org_report_round 交本轮状态。`,
          }
        : item.type === "assistant_message"
          ? {
              ...item,
              text: "示例看板的修改已在本地保存，等待复核。",
            }
          : item,
    ),
  };
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const snapshot = sampleOrgSnapshot();
  const chief = snapshot.bots.find((bot) => bot.isChief)!;
  useOrgSnapshotOverride.setState({
    snapshot: {
      ...snapshot,
      bots: snapshot.bots.map((bot) =>
        bot.isChief ? { ...bot, modelSelection: base.modelSelection ?? chief.modelSelection } : bot,
      ),
    },
  });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setRailTab("org");
  useOrcaBotStore.getState().setActivePanel(null);

  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-duty-demo`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  await vi.waitFor(() => {
    expect(document.querySelector("[data-org-round]")).not.toBeNull();
    expect(document.querySelector("[data-org-dispatch-message]")).not.toBeNull();
    // The workbench names project › work item; the Bot shows in the state line and pill.
    expect(document.querySelector("[data-workdesk-state-line]")).not.toBeNull();
  });
  const toggle = () => document.querySelector<HTMLElement>("[data-thread-panel-toggle] button");
  await vi.waitFor(
    async () => {
      if (!document.querySelector("[data-org-work-items-panel]")) {
        const button = toggle();
        if (button && button.getAttribute("aria-pressed") !== "true") await userEvent.click(button);
      }
      expect(document.querySelector("[data-org-work-items-panel]")).not.toBeNull();
    },
    { timeout: 8000, interval: 800 },
  );
  // oxlint-disable-next-line t3code/no-real-time-wait-in-tests, t3code/no-frame-waits-in-browser-tests -- screenshot mode only: lets the theme repaint before the capture
  await new Promise((resolve) => setTimeout(resolve, 600));

  for (const appearance of ["dark", "light"] as const) {
    document.documentElement.classList.toggle("dark", appearance === "dark");
    applyThemePalette("stardust", appearance);
    // oxlint-disable-next-line t3code/no-real-time-wait-in-tests, t3code/no-frame-waits-in-browser-tests -- screenshot mode only: lets the theme repaint before the capture
    await new Promise((resolve) => setTimeout(resolve, 300));
    await page.screenshot({
      path: `__org_shots__/s3-bot-thread-${appearance}.png`,
      animations: "disabled",
    });
  }

  const trigger = document.querySelector<HTMLElement>(
    "button[data-chat-provider-model-picker], [data-chat-provider-model-picker] button",
  )!;
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(document.querySelector("[data-org-picker-bot]")).not.toBeNull());
  for (const appearance of ["dark", "light"] as const) {
    document.documentElement.classList.toggle("dark", appearance === "dark");
    applyThemePalette("stardust", appearance);
    // oxlint-disable-next-line t3code/no-real-time-wait-in-tests, t3code/no-frame-waits-in-browser-tests -- screenshot mode only: lets the theme repaint before the capture
    await new Promise((resolve) => setTimeout(resolve, 300));
    await page.screenshot({
      path: `__org_shots__/s4-model-picker-${appearance}.png`,
      animations: "disabled",
    });
  }
  document.documentElement.classList.remove("dark");
  useOrgSnapshotOverride.setState({ snapshot: null });
  useWorkbenchMode.getState().setMode("custom");
});
