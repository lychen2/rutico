import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "../../index.css";
import { sampleOrgSnapshot } from "./orgFixtures";

const answers = vi.hoisted(() => [] as unknown[]);

vi.mock(import("../../state/organization"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useOrgCommands: () =>
      ({
        answerDecision: async (input: unknown) => {
          answers.push(input);
          return { ok: true as const, value: { ok: true } };
        },
      }) as never,
  };
});

import { useOrgSnapshotOverride } from "../../state/organization";
import { threadOrgContext } from "./orgLogic";
import { orgPanelItems, OrgStatsSegment, OrgThreadCards, OrgWorkItemsPanel } from "./OrgThread";

async function expectText(element: Element | null, text: string) {
  await vi.waitFor(() => expect(element?.textContent ?? "").toContain(text));
}

describe("Bot thread", () => {
  it("renders the round status card and answers its decision inline", async () => {
    await page.viewport(1100, 800);
    useOrgSnapshotOverride.setState({ snapshot: sampleOrgSnapshot() });
    using _reset = {
      [Symbol.dispose]: () => useOrgSnapshotOverride.setState({ snapshot: null }),
    };
    await using screen = await render(
      <div className="w-[760px]">
        <OrgThreadCards threadId="thread-duty-demo" />
        <div data-testid="stats">
          <OrgStatsSegment threadId="thread-duty-demo" />
        </div>
      </div>,
    );
    const round = screen.getByRole("region", { name: "本轮状态" });
    await expectText(round.element(), "完成：确认安装状态；35 个改动分 6 次提交");
    await expectText(round.element(), "已自动开工 2 项");
    await expectText(round.element(), "样例列表图标被裁 · Codex 修 → Sonnet 复核");
    await expectText(round.element(), "今晚 01:00 继续");
    await expectText(round.element(), "等你决定 1 项，见下方。不影响上面 2 项继续");

    const decision = screen.container.querySelector('[data-org-decision="dec-demo-board"]');
    await expectText(decision, "需要你决定");
    await expectText(decision, "影响选「是」会开始整理移植到正式版，约半天");
    await userEvent.click(screen.getByRole("button", { name: "按推荐" }));
    await vi.waitFor(() =>
      expect(answers.at(-1)).toEqual({ decisionId: "dec-demo-board", optionId: "opt-rec", text: null }),
    );

    await expectText(
      screen.getByTestId("stats").element(),
      "子任务 2 在跑 · 本轮 $0.82 / 职责预算 $5",
    );
  });

  it("lists the work a Bot thread sent out in the right panel", async () => {
    useOrgSnapshotOverride.setState({ snapshot: sampleOrgSnapshot() });
    using _reset = {
      [Symbol.dispose]: () => useOrgSnapshotOverride.setState({ snapshot: null }),
    };
    const opened: string[] = [];
    await using screen = await render(
      <div className="w-[320px]">
        <OrgWorkItemsPanel threadId="thread-duty-demo" onOpenThread={(id) => opened.push(id)} />
      </div>,
    );
    await expectText(screen.container, "样例列表图标被裁");
    await expectText(screen.container, "复核中");
    await expectText(screen.container, "样例看板 是否作为正式方向");
    await expectText(screen.container, "只卡这一项");
    await expectText(screen.container, "本轮用量 $0.82 · 职责预算 $5/轮");
    await userEvent.click(
      screen.container.querySelector<HTMLElement>('[data-org-panel-item="wi-jitter"]')!,
    );
    expect(opened).toEqual(["thread-jitter"]);
  });

  it("shows nothing for the user's own threads", async () => {
    useOrgSnapshotOverride.setState({ snapshot: sampleOrgSnapshot() });
    using _reset = {
      [Symbol.dispose]: () => useOrgSnapshotOverride.setState({ snapshot: null }),
    };
    await using screen = await render(<OrgThreadCards threadId="thread-mine" />);
    expect(screen.container.textContent).toBe("");
  });
});

it("lists a task once while keeping both of its pending decisions", () => {
  const snapshot = sampleOrgSnapshot();
  const item = snapshot.workItems[0]!;
  const decisions = ["first", "second"].map((id) => ({
    ...snapshot.decisions[0]!,
    id,
    status: "open" as const,
    workItemId: item.id,
  }));
  const context = { ...threadOrgContext(snapshot, "thread-duty-demo")!, workItems: [], decisions };
  expect(orgPanelItems(context, snapshot)).toEqual([item]);
  expect(context.decisions).toHaveLength(2);
});
