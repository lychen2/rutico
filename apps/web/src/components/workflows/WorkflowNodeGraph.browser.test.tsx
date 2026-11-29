import type { WorkflowBeat, WorkflowFeedRow } from "@t3tools/client-runtime/workflows";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { WorkflowNodeGraph } from "./WorkflowNodeGraph";

function makeBeat(overrides: Partial<WorkflowBeat> & { readonly name: string }): WorkflowBeat {
  return {
    kind: "agent",
    status: "completed",
    attempts: 1,
    detail: null,
    result: null,
    said: null,
    ahead: undefined,
    startMs: 1_000,
    endMs: 3_000,
    thread: null,
    childRun: null,
    parallel: false,
    ...overrides,
  };
}

describe("WorkflowNodeGraph", () => {
  it("renders connected workflow nodes and notifies onPick when clicked", async () => {
    const onPick = vi.fn();
    const rows: ReadonlyArray<WorkflowFeedRow> = [
      makeBeat({ name: "inspect", kind: "agent", said: "themePalettes.ts" }),
      {
        kind: "together",
        beats: [
          makeBeat({ name: "patch", kind: "step", status: "running", parallel: true }),
          makeBeat({ name: "verify", kind: "step", status: "completed", parallel: true }),
        ],
      },
    ];

    await using screen = await render(
      <WorkflowNodeGraph
        rows={rows}
        askingBeats={[]}
        selectedKey="step:patch"
        endLabel="Finished"
        endCompleted
        onPick={onPick}
      />,
    );

    const patchNode = screen.container.querySelector<HTMLButtonElement>(
      '[data-node-key="step:patch"]',
    );
    const verifyNode = screen.container.querySelector<HTMLButtonElement>(
      '[data-node-key="step:verify"]',
    );
    expect(patchNode?.getAttribute("data-selected")).toBe("true");
    expect(patchNode?.getAttribute("aria-pressed")).toBe("true");
    expect(verifyNode?.getAttribute("data-selected")).toBe("false");

    const paths = screen.container.querySelectorAll('[data-slot="workflow-node-graph"] svg path');
    expect(paths.length).toBe(4);

    await screen.getByRole("button", { name: /verify/i }).click();
    expect(onPick).toHaveBeenCalledWith("step:verify");
  });
});
