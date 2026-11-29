import type { WorkflowBeat, WorkflowFeedRow } from "@t3tools/client-runtime/workflows";
import { describe, expect, it } from "vite-plus/test";

import {
  buildWorkflowNodeGraphLayout,
  WORKFLOW_GRAPH_COL_GAP,
  WORKFLOW_GRAPH_NODE_WIDTH,
  WORKFLOW_GRAPH_PAD_X,
} from "./WorkflowNodeGraph.logic";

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
    endMs: 2_500,
    thread: null,
    childRun: null,
    parallel: false,
    ...overrides,
  };
}

describe("buildWorkflowNodeGraphLayout", () => {
  it("lays out sequential and parallel columns with fan-out and fan-in edges", () => {
    const rows: ReadonlyArray<WorkflowFeedRow> = [
      makeBeat({ name: "plan", kind: "agent", said: "Read repository" }),
      {
        kind: "together",
        beats: [
          makeBeat({ name: "lint", kind: "step", status: "completed", parallel: true }),
          makeBeat({ name: "review", kind: "agent", status: "running", parallel: true }),
        ],
      },
      makeBeat({ name: "ship", kind: "step", status: "completed" }),
    ];

    const layout = buildWorkflowNodeGraphLayout({
      rows,
      askingNames: new Set(),
      endLabel: "Finished",
      endCompleted: true,
      activeKey: "step:review",
      quickLabel: (count) => `${count} quick steps`,
    });

    expect(layout.nodes).toHaveLength(5);
    expect(layout.nodes.map((node) => node.key)).toEqual([
      "step:plan",
      "step:lint",
      "step:review",
      "step:ship",
      "end",
    ]);

    const plan = layout.nodes[0]!;
    const lint = layout.nodes[1]!;
    const review = layout.nodes[2]!;
    const ship = layout.nodes[3]!;
    const end = layout.nodes[4]!;

    expect(plan.x).toBe(WORKFLOW_GRAPH_PAD_X);
    expect(plan.hasInPort).toBe(false);
    expect(plan.hasOutPort).toBe(true);

    expect(lint.x).toBe(WORKFLOW_GRAPH_PAD_X + WORKFLOW_GRAPH_NODE_WIDTH + WORKFLOW_GRAPH_COL_GAP);
    expect(review.x).toBe(lint.x);
    expect(review.y).toBeGreaterThan(lint.y);

    expect(end.hasInPort).toBe(true);
    expect(end.hasOutPort).toBe(false);
    expect(ship.tone).toBe("done");

    // 1->2 fan-out (2 edges) + 2->1 fan-in (2 edges) + 1->1 end (1 edge) = 5 edges.
    expect(layout.edges).toHaveLength(5);
    const activeEdges = layout.edges.filter((edge) => edge.tone === "active");
    expect(activeEdges.map((edge) => edge.id)).toEqual([
      "step:plan->step:review",
      "step:review->step:ship",
    ]);
  });

  it("returns an empty layout when there are no rows or end node", () => {
    const layout = buildWorkflowNodeGraphLayout({
      rows: [],
      askingNames: new Set(),
      endLabel: null,
      endCompleted: false,
      activeKey: null,
      quickLabel: (count) => `${count} quick steps`,
    });

    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(0);
  });
});
