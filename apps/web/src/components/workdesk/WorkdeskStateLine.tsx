import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useWorkdeskRows } from "./useWorkdesk";
import { findRowForThread, workStateLine } from "./workdeskLogic";

const TONE_DOT = {
  warn: "bg-warning",
  info: "bg-info",
  success: "bg-success",
  danger: "bg-destructive",
  muted: "bg-muted-foreground/50",
} as const;

/**
 * 「● 在做」 beside the work item's title: one dot and one word, so a long title keeps the room.
 * Who holds the work, what it waits on and when it last moved are in the hover (the full line).
 */
export function WorkdeskStateLine({ threadKey }: { readonly threadKey: string }) {
  const { rows, nowMs } = useWorkdeskRows();
  const row = findRowForThread(rows, threadKey);
  if (!row) return null;
  const line = workStateLine(row, nowMs);
  const full = `${line.text}${line.time ? ` · ${line.time}` : ""}`;
  return (
    <SharedTooltipTrigger
      render={
        <span
          data-workdesk-state-line={line.tone}
          // Left out when the header is narrow (terminal and side panel open): the title keeps the
          // room, and no lone dot is left behind.
          className="ml-1.5 hidden shrink-0 items-center gap-1.5 text-[12.5px] whitespace-nowrap text-muted-foreground [-webkit-app-region:no-drag] @min-[40rem]/quota-header:inline-flex"
        />
      }
      label={full}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[line.tone])} />
      <span>{line.short}</span>
    </SharedTooltipTrigger>
  );
}
