import { useRef, useState } from "react";
import { useUiStateStore } from "../../uiStateStore";
import { XIcon } from "../stardust-icons";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { useWorkdeskCopy } from "./useWorkdeskCopy";
import { failureBrief, localizedReason, type DeskFailure } from "./workdeskInbox";

export function WorkdeskFailures({
  failures,
  onAskChief,
}: {
  failures: readonly DeskFailure[];
  onAskChief: ((brief: string) => Promise<void>) | undefined;
}) {
  const { choose } = useWorkdeskCopy();
  const acknowledge = useUiStateStore((state) => state.acknowledgeThreadError);
  const sending = useRef(false);
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set());
  if (failures.length === 0) return null;

  // Removing one reminder must not enable a duplicate request for the remaining failures.
  const keys = failures.map(({ id, runToken, title }) => JSON.stringify([id, runToken, title]));
  const alreadySent = keys.every((key) => sent.has(key));
  const askChief = async () => {
    if (!onAskChief || sending.current || alreadySent) return;
    sending.current = true;
    try {
      await onAskChief(failureBrief(failures));
      setSent(new Set(keys));
    } catch {
      toastManager.add({
        type: "error",
        title: choose("没能交给总管家，请再试一次", "Could not send this to the chief. Try again."),
      });
    }
    sending.current = false;
  };

  const dismiss = choose("收起本次提醒", "Dismiss this reminder");
  const count = failures.length;
  return (
    <section data-desk-failures="" className="space-y-1 px-1.5 py-1 text-xs">
      <div className="font-medium">
        {choose(`${count} 个任务失败`, count === 1 ? "One task failed" : `${count} tasks failed`)}
      </div>
      <div className="max-h-40 overflow-y-auto text-sidebar-muted-foreground">
        {failures.map(({ id, row, title, runToken }) => {
          const reason = localizedReason(title);
          if (!row || !runToken) return <div key={id}>{reason}</div>;
          const name = row.thread.title || choose("未命名", "Untitled");
          return (
            <div key={id} className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sidebar-foreground">{name}</div>
                <div>{reason}</div>
              </div>
              <SharedTooltipTrigger
                label={dismiss + " · " + name}
                render={
                  <button
                    type="button"
                    className="flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                    aria-label={dismiss + " · " + name}
                    onClick={() => acknowledge(row.key, runToken)}
                  >
                    <XIcon className="size-4" weight="list" />
                  </button>
                }
              />
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="-ml-2 h-7 rounded-lg bg-accent px-2 hover:bg-accent/70"
        disabled={!onAskChief || alreadySent}
        onClick={() => void askChief()}
      >
        {alreadySent
          ? choose("已交给总管家", "Sent to the chief")
          : choose("请总管家帮忙", "Ask the chief to help")}
      </button>
    </section>
  );
}
