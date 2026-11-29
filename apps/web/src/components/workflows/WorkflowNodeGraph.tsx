import type { WorkflowBeat, WorkflowFeedRow } from "@t3tools/client-runtime/workflows";
import { formatDuration } from "@t3tools/shared/orchestrationTiming";
import { useGT } from "gt-react";

import { cn } from "../../lib/utils";
import {
  buildWorkflowNodeGraphLayout,
  WORKFLOW_GRAPH_NODE_HEIGHT,
  WORKFLOW_GRAPH_NODE_WIDTH,
  type WorkflowGraphNodeItem,
  type WorkflowGraphNodeTone,
} from "./WorkflowNodeGraph.logic";

const KIND_BADGE_TONE: Record<WorkflowGraphNodeTone, string> = {
  done: "bg-kawaii-mint/15 text-kawaii-mint",
  working: "bg-kawaii-pink/15 text-kawaii-pink",
  input: "bg-warning/15 text-warning-foreground",
  failed: "bg-destructive/15 text-destructive-foreground",
  quiet: "bg-kawaii-lavender/15 text-kawaii-lavender",
};

const PORT_TONE: Record<WorkflowGraphNodeTone, string> = {
  done: "border-kawaii-mint",
  working: "border-kawaii-pink",
  input: "border-warning",
  failed: "border-destructive",
  quiet: "border-kawaii-lavender",
};

function kindLabel(kind: WorkflowGraphNodeItem["kind"], gt: ReturnType<typeof useGT>): string {
  switch (kind) {
    case "agent":
      return gt("Agent");
    case "ask":
      return gt("Question");
    case "run":
      return gt("Sub-run");
    case "sleep":
      return gt("Sleep");
    case "wait":
      return gt("Wait");
    case "queue":
      return gt("Queue");
    case "quick":
      return gt("Quick");
    case "end":
      return gt("Result");
    default:
      return gt("Step");
  }
}

export function WorkflowNodeGraph({
  rows,
  askingBeats,
  selectedKey,
  endLabel,
  endCompleted,
  onPick,
}: {
  readonly rows: ReadonlyArray<WorkflowFeedRow>;
  readonly askingBeats: ReadonlyArray<WorkflowBeat>;
  readonly selectedKey: string | null;
  readonly endLabel: string | null;
  readonly endCompleted: boolean;
  readonly onPick: (key: string) => void;
}) {
  const gt = useGT();
  const askingNames = new Set(askingBeats.map((beat) => beat.name));
  const layout = buildWorkflowNodeGraphLayout({
    rows,
    askingNames,
    endLabel,
    endCompleted,
    activeKey: selectedKey,
    quickLabel: (count) =>
      count === 1 ? gt("1 quick step") : gt("{count} quick steps", { count }),
  });

  if (layout.nodes.length === 0) {
    return null;
  }

  return (
    <div
      data-slot="workflow-node-graph"
      aria-label={gt("Workflow node graph")}
      className="workflow-node-canvas relative overflow-x-auto rounded-xl border border-border/80 bg-background/55 backdrop-blur-xs"
    >
      <div
        className="relative shrink-0"
        style={{
          width: `${layout.width}px`,
          height: `${layout.height}px`,
        }}
      >
        <svg
          aria-hidden="true"
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          {layout.edges.map((edge) => (
            <path
              key={edge.id}
              d={edge.d}
              fill="none"
              strokeWidth={edge.tone === "active" ? 2 : 1.5}
              strokeLinecap="round"
              className={cn(
                "transition-[stroke,stroke-width] duration-150",
                edge.tone === "active"
                  ? "stroke-kawaii-pink"
                  : edge.tone === "done"
                    ? "stroke-kawaii-mint/70"
                    : "stroke-border",
              )}
            />
          ))}
        </svg>

        {layout.nodes.map((item) => {
          const isSelected = selectedKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              data-slot="workflow-graph-node"
              data-node-key={item.key}
              data-selected={isSelected ? "true" : "false"}
              aria-pressed={isSelected}
              onClick={() => onPick(item.key)}
              style={{
                left: `${item.x}px`,
                top: `${item.y}px`,
                width: `${WORKFLOW_GRAPH_NODE_WIDTH}px`,
                height: `${WORKFLOW_GRAPH_NODE_HEIGHT}px`,
              }}
              className={cn(
                "group absolute flex cursor-pointer flex-col justify-between rounded-xl border bg-card/85 px-3 py-2 text-start backdrop-blur-md outline-none transition-[transform,border-color,box-shadow,background-color] duration-150 hover:-translate-y-0.5 hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isSelected
                  ? "border-kawaii-pink shadow-sm ring-2 ring-inset ring-kawaii-pink/25"
                  : "border-border/90 shadow-xs",
              )}
            >
              {item.hasInPort ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute top-1/2 -left-1 size-2 -translate-y-1/2 rounded-full border-2 bg-card",
                    isSelected ? "border-kawaii-pink" : PORT_TONE[item.tone],
                  )}
                />
              ) : null}
              {item.hasOutPort ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute top-1/2 -right-1 size-2 -translate-y-1/2 rounded-full border-2 bg-card",
                    isSelected ? "border-kawaii-pink" : PORT_TONE[item.tone],
                  )}
                />
              ) : null}

              <div className="flex w-full items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-md px-1.5 py-0.5 text-3xs leading-none font-semibold tracking-wide uppercase",
                    KIND_BADGE_TONE[item.tone],
                  )}
                >
                  {kindLabel(item.kind, gt)}
                </span>
                {item.durationMs !== null ? (
                  <span className="font-mono text-3xs text-muted-foreground tabular-nums">
                    {formatDuration(item.durationMs)}
                  </span>
                ) : null}
              </div>

              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-foreground">{item.title}</div>
                {item.subtitle !== null ? (
                  <div className="truncate font-mono text-3xs text-muted-foreground">
                    {item.subtitle}
                  </div>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
