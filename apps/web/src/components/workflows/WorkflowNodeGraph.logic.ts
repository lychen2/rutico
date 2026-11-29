import type { WorkflowBeat, WorkflowFeedRow } from "@t3tools/client-runtime/workflows";

export const WORKFLOW_GRAPH_NODE_WIDTH = 180;
export const WORKFLOW_GRAPH_NODE_HEIGHT = 78;
export const WORKFLOW_GRAPH_COL_GAP = 48;
const WORKFLOW_GRAPH_ROW_GAP = 16;
export const WORKFLOW_GRAPH_PAD_X = 20;
const WORKFLOW_GRAPH_PAD_Y = 20;

export type WorkflowGraphNodeTone = "done" | "working" | "input" | "failed" | "quiet";

export interface WorkflowGraphNodeItem {
  readonly key: string;
  readonly kind: WorkflowBeat["kind"] | "quick" | "end";
  readonly title: string;
  readonly subtitle: string | null;
  readonly durationMs: number | null;
  readonly tone: WorkflowGraphNodeTone;
  readonly column: number;
  readonly x: number;
  readonly y: number;
  readonly hasInPort: boolean;
  readonly hasOutPort: boolean;
}

export interface WorkflowGraphEdge {
  readonly id: string;
  readonly fromKey: string;
  readonly toKey: string;
  readonly d: string;
  readonly tone: "done" | "active" | "idle";
}

export interface WorkflowGraphLayout {
  readonly nodes: ReadonlyArray<WorkflowGraphNodeItem>;
  readonly edges: ReadonlyArray<WorkflowGraphEdge>;
  readonly width: number;
  readonly height: number;
}

interface DraftNode {
  readonly key: string;
  readonly kind: WorkflowGraphNodeItem["kind"];
  readonly title: string;
  readonly subtitle: string | null;
  readonly durationMs: number | null;
  readonly tone: WorkflowGraphNodeTone;
}

function beatTone(beat: WorkflowBeat, asksInput: boolean): WorkflowGraphNodeTone {
  if (asksInput) return "input";
  if (beat.status === "failed") return "failed";
  if (beat.status === "running") {
    return beat.kind === "sleep" || beat.kind === "wait" || beat.kind === "queue"
      ? "quiet"
      : "working";
  }
  return beat.status === "completed" ? "done" : "quiet";
}

function beatSubtitle(beat: WorkflowBeat): string | null {
  if (beat.childRun !== null) return beat.childRun.title;
  if (beat.detail !== null && beat.detail.trim() !== "") return beat.detail.trim();
  if (beat.said !== null && beat.said.trim() !== "") return beat.said.trim();
  return null;
}

function cubicPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(24, (x2 - x1) * 0.55);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function buildWorkflowNodeGraphLayout(input: {
  readonly rows: ReadonlyArray<WorkflowFeedRow>;
  readonly askingNames: ReadonlySet<string>;
  readonly endLabel: string | null;
  readonly endCompleted: boolean;
  readonly activeKey: string | null;
  readonly quickLabel: (count: number) => string;
}): WorkflowGraphLayout {
  const columns: Array<ReadonlyArray<DraftNode>> = [];

  for (const row of input.rows) {
    if (row.kind === "quick") {
      const first = row.steps[0];
      if (!first) continue;
      columns.push([
        {
          key: `quick:${first.name}`,
          kind: "quick",
          title: input.quickLabel(row.steps.length),
          subtitle: first.name,
          durationMs: Math.max(0, row.endMs - row.startMs),
          tone: "done",
        },
      ]);
      continue;
    }

    if (row.kind === "together") {
      columns.push(
        row.beats.map((beat) => ({
          key: `step:${beat.name}`,
          kind: beat.kind,
          title: beat.name,
          subtitle: beatSubtitle(beat),
          durationMs: Math.max(0, beat.endMs - beat.startMs),
          tone: beatTone(beat, input.askingNames.has(beat.name)),
        })),
      );
      continue;
    }

    columns.push([
      {
        key: `step:${row.name}`,
        kind: row.kind,
        title: row.name,
        subtitle: beatSubtitle(row),
        durationMs: Math.max(0, row.endMs - row.startMs),
        tone: beatTone(row, input.askingNames.has(row.name)),
      },
    ]);
  }

  if (input.endLabel !== null) {
    columns.push([
      {
        key: "end",
        kind: "end",
        title: input.endLabel,
        subtitle: null,
        durationMs: null,
        tone: input.endCompleted ? "done" : "quiet",
      },
    ]);
  }

  if (columns.length === 0) {
    return { nodes: [], edges: [], width: 0, height: 0 };
  }

  const maxRows = columns.reduce((max, column) => Math.max(max, column.length), 1);
  const contentHeight =
    maxRows * WORKFLOW_GRAPH_NODE_HEIGHT + Math.max(0, maxRows - 1) * WORKFLOW_GRAPH_ROW_GAP;
  const height = contentHeight + WORKFLOW_GRAPH_PAD_Y * 2;
  const width =
    WORKFLOW_GRAPH_PAD_X * 2 +
    columns.length * WORKFLOW_GRAPH_NODE_WIDTH +
    Math.max(0, columns.length - 1) * WORKFLOW_GRAPH_COL_GAP;

  const placedByColumn: Array<Array<WorkflowGraphNodeItem>> = [];
  const nodes: Array<WorkflowGraphNodeItem> = [];

  for (const [colIndex, column] of columns.entries()) {
    const colHeight =
      column.length * WORKFLOW_GRAPH_NODE_HEIGHT +
      Math.max(0, column.length - 1) * WORKFLOW_GRAPH_ROW_GAP;
    const startY = WORKFLOW_GRAPH_PAD_Y + Math.round((contentHeight - colHeight) / 2);
    const x =
      WORKFLOW_GRAPH_PAD_X + colIndex * (WORKFLOW_GRAPH_NODE_WIDTH + WORKFLOW_GRAPH_COL_GAP);
    const placed: Array<WorkflowGraphNodeItem> = [];

    for (const [rowIndex, draft] of column.entries()) {
      const y = startY + rowIndex * (WORKFLOW_GRAPH_NODE_HEIGHT + WORKFLOW_GRAPH_ROW_GAP);
      const item: WorkflowGraphNodeItem = {
        ...draft,
        column: colIndex,
        x,
        y,
        hasInPort: colIndex > 0,
        hasOutPort: colIndex < columns.length - 1,
      };
      placed.push(item);
      nodes.push(item);
    }
    placedByColumn.push(placed);
  }

  const edges: Array<WorkflowGraphEdge> = [];
  for (let colIndex = 0; colIndex < placedByColumn.length - 1; colIndex += 1) {
    const left = placedByColumn[colIndex] ?? [];
    const right = placedByColumn[colIndex + 1] ?? [];
    for (const from of left) {
      for (const to of right) {
        const isActive =
          input.activeKey !== null && (from.key === input.activeKey || to.key === input.activeKey);
        const isDone = from.tone === "done" && (to.tone === "done" || to.tone === "working");
        edges.push({
          id: `${from.key}->${to.key}`,
          fromKey: from.key,
          toKey: to.key,
          d: cubicPath(
            from.x + WORKFLOW_GRAPH_NODE_WIDTH,
            from.y + WORKFLOW_GRAPH_NODE_HEIGHT / 2,
            to.x,
            to.y + WORKFLOW_GRAPH_NODE_HEIGHT / 2,
          ),
          tone: isActive ? "active" : isDone ? "done" : "idle",
        });
      }
    }
  }

  return { nodes, edges, width, height };
}
