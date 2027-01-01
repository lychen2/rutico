import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import { PERSISTED_STATE_KEY, parsePersistedState, useUiStateStore } from "../../uiStateStore";
import { emptyOrgSnapshot } from "../organization/orgLogic";
import { WorkdeskFailures } from "./WorkdeskFailures";
import { projectInbox } from "./workdeskInbox";
import { buildWorkRows } from "./workdeskLogic";

const now = "2026-01-01T00:00:00.000Z";
const nowMs = Date.parse(now);
const snapshot = emptyOrgSnapshot();

function failed(id: string, run: string, environment = "local") {
  return makeThreadFixture({
    id: ThreadId.make(id),
    title: id,
    environmentId: EnvironmentId.make(environment),
    latestRun: {
      runId: RunId.make(run),
      status: "failed",
      requestedAt: now,
      startedAt: now,
      completedAt: now,
      assistantMessageId: null,
    },
  });
}

it("dismisses only this failure across reloads and excludes it from the chief's request", async () => {
  const ask = vi.fn(async (_brief: string) => {});
  const original = failed("共轭距离与图纸角度", "run-3");
  const other = failed("Other task", "run-3");
  function Inbox({ threads }: { threads: (typeof original)[] }) {
    const acknowledgedErrors = useUiStateStore((state) => state.acknowledgedErrorRunByThreadKey);
    const { failures } = projectInbox({
      rows: buildWorkRows({ threads, snapshot, nowMs, localVisits: {} }),
      snapshot,
      nowMs,
      owners: new Map(),
      visits: {},
      acknowledgedErrors,
      board: [],
      scheduled: [],
      answered: [],
      skipped: [],
    });
    return <WorkdeskFailures failures={failures} onAskChief={ask} />;
  }
  await using screen = await render(<Inbox threads={[original, other]} />, {
    router: false,
    locale: "en",
  });
  const dismiss = screen.getByRole("button", { name: /Dismiss this reminder · 共轭距离/ });
  await userEvent.click(dismiss);
  await expect.element(dismiss).not.toBeInTheDocument();
  expect(ask).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Ask the chief to help" }));
  expect(ask).toHaveBeenCalledOnce();
  expect(ask.mock.calls[0]?.[0]).toContain(other.id);
  expect(ask.mock.calls[0]?.[0]).not.toContain(original.id);

  window.dispatchEvent(new Event("beforeunload"));
  const restored = parsePersistedState(JSON.parse(localStorage.getItem(PERSISTED_STATE_KEY)!));
  useUiStateStore.setState(restored);
  await screen.rerender(<Inbox threads={[original]} />);
  expect(screen.container.querySelector("[data-desk-failures]")).toBeNull();
  await screen.rerender(<Inbox threads={[failed(original.id, "run-3", "remote")]} />);
  await expect.element(dismiss).toBeVisible();
  await screen.rerender(<Inbox threads={[failed(original.id, "run-5")]} />);
  await expect.element(dismiss).toBeVisible();
  await userEvent.click(dismiss);
  await expect.element(dismiss).not.toBeInTheDocument();
  expect(ask).toHaveBeenCalledOnce();
});
