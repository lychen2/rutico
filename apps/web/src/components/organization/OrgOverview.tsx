import { useWorkdeskCopy } from "../workdesk/useWorkdeskCopy";
import type { OrgDecision, OrgSnapshot } from "@t3tools/contracts";
import { CheckIcon, ChevronRightIcon, PlayIcon } from "~/components/stardust-icons";
import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { useOrgCommands, useOrgPrefs } from "../../state/organization";
import { toastManager } from "../ui/toast";
import {
  awaySummary,
  greeting,
  overviewFooter,
  overviewLanes,
  type ProgressEntry,
} from "./orgLogic";
import { DecisionCard, ORG_CARD_CLASS } from "./OrgUi";

export function useAnswerDecision() {
  const commands = useOrgCommands();
  const [busyId, setBusyId] = useState<string | null>(null);
  const answer = async (
    decision: OrgDecision,
    reply: { optionId: string | null; text: string | null },
  ) => {
    setBusyId(decision.id);
    const result = await commands.answerDecision({ decisionId: decision.id, ...reply });
    setBusyId(null);
    if (!result.ok) {
      toastManager.add({ type: "error", title: "回答没有送到", description: result.message });
      return;
    }
    toastManager.add({ type: "success", title: "已回答，助手会接着做" });
  };
  return { answer, busyId };
}

function LaneHeading({ title, count }: { readonly title: string; readonly count: string }) {
  return (
    <h2 className="mb-2 flex items-baseline gap-1.5 text-[13px] font-semibold text-foreground">
      {title}
      <span className="text-[11px] font-normal text-muted-foreground">{count}</span>
    </h2>
  );
}

function ProgressRow({
  entry,
  onOpen,
}: {
  readonly entry: ProgressEntry;
  readonly onOpen: (threadId: string) => void;
}) {
  const content = (
    <>
      <span className="mt-0.5 shrink-0">
        {entry.state === "done" ? (
          <CheckIcon className="size-3.5 text-success" />
        ) : (
          <PlayIcon className="size-3 fill-info text-info" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block text-[12.5px] leading-5 text-foreground">{entry.title}</span>
        {entry.sub ? (
          <span className="block truncate text-[11px] leading-4 text-muted-foreground">
            {entry.sub}
          </span>
        ) : null}
      </span>
    </>
  );
  const className = "flex w-full gap-2 border-b border-border/60 py-2 text-left last:border-b-0";
  return entry.threadId ? (
    <button
      type="button"
      data-org-progress={entry.id}
      onClick={() => onOpen(entry.threadId!)}
      className={cn(className, "cursor-pointer hover:opacity-85")}
    >
      {content}
    </button>
  ) : (
    <div data-org-progress={entry.id} className={className}>
      {content}
    </div>
  );
}

/**
 * 今日简报: what happened while you were away and three lanes — 需要你决定 / 需要你帮忙 /
 * 成果与进展. The shared composer under it tells the chief a new goal (see WorkdeskBriefing).
 * Process stays in the footer link.
 */
export function OrgOverview({
  snapshot,
  nowMs,
  needYou,
  judgment = [],
  onOpenThread,
  onOpenAllWork,
}: {
  readonly snapshot: OrgSnapshot;
  readonly nowMs: number;
  /** The workbench's 等你判断 count, so the briefing and the sidebar say the same number. */
  readonly needYou?: number;
  /** 等你判断 entries that are not decisions (验收 / 卡住 / 继续？), one line each. */
  readonly judgment?: ReadonlyArray<{
    readonly id: string;
    readonly tag: string;
    readonly onOpen?: () => void;
    readonly title: string;
    readonly threadId: string | null;
    readonly environmentId: string | null;
  }>;
  readonly onOpenThread: (threadId: string, environmentId?: string | null) => void;
  readonly onOpenAllWork: () => void;
}) {
  const { choose } = useWorkdeskCopy();
  const lastSeen = useOrgPrefs((state) => state.lastOverviewAt);
  const markSeen = useOrgPrefs((state) => state.markOverviewSeen);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaving the overview stamps the visit, so the next 「你离开的这段时间」 starts from here
  useEffect(() => () => markSeen(new Date().toISOString()), [markSeen]);
  const since = (() => {
    const parsed = lastSeen ? Date.parse(lastSeen) : Number.NaN;
    if (Number.isFinite(parsed) && parsed < nowMs) return parsed;
    const midnight = new Date(nowMs);
    midnight.setHours(0, 0, 0, 0);
    return midnight.getTime();
  })();
  const away = awaySummary(snapshot, since);
  const lanes = overviewLanes(snapshot, nowMs);
  const footer = overviewFooter(snapshot);
  const needYouCount = needYou ?? away.needYou;
  const { answer, busyId } = useAnswerDecision();

  return (
    <div data-org-overview="" className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto px-8 pb-4">
        <div className="mx-auto flex max-w-[68rem] flex-col">
          <h1 className="text-[22px] font-bold tracking-tight text-foreground">
            {choose(greeting(nowMs), new Date(nowMs).getHours() < 5 || new Date(nowMs).getHours() >= 18 ? "Good evening" : new Date(nowMs).getHours() < 12 ? "Good morning" : "Good afternoon")}
          </h1>
          <p data-org-away="" className="mt-1 mb-4 text-[13px] text-muted-foreground">
            {choose("你离开的这段时间：", "While you were away, ")}
            <b className="font-semibold text-foreground">{choose(`完成 ${away.done} 项`, `${away.done} completed`)}</b>
            {" · "}
            {choose(`${away.running} 项还在跑`, `${away.running} still running`)}
            {needYouCount > 0 ? (
              <>
                {" · "}
                <b data-org-need-you={needYouCount} className="font-semibold text-warning">
                  {choose(`${needYouCount} 件事需要你`, `${needYouCount} need your attention`)}
                </b>
              </>
            ) : null}
          </p>

          {/* Fixed lanes, each left out while it has nothing (DESIGN.md 原则 5: never 「没有…」). */}
          <div className="mt-1 grid grid-cols-1 gap-3 lg:grid-cols-3">
            {lanes.decide.length > 0 ? (
              <section aria-label={choose("需要你决定", "Decisions")} data-org-lane="decide">
                <LaneHeading title={choose("需要你决定", "Decisions")} count={String(lanes.decide.length)} />
                <div className="flex flex-col gap-2.5">
                  {lanes.decide.map((decision) => (
                    <DecisionCard
                      key={decision.id}
                      decision={decision}
                      snapshot={snapshot}
                      busy={busyId === decision.id}
                      onAnswer={(reply) => void answer(decision, reply)}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {lanes.help.length > 0 ? (
              <section aria-label={choose("需要你帮忙", "Needs your help")} data-org-lane="help">
                <LaneHeading title={choose("需要你帮忙", "Needs your help")} count={String(lanes.help.length)} />
                <div className="flex flex-col gap-2.5">
                  {lanes.help.map((decision) => (
                    <DecisionCard
                      key={decision.id}
                      decision={decision}
                      snapshot={snapshot}
                      busy={busyId === decision.id}
                      onAnswer={(reply) => void answer(decision, reply)}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {judgment.length > 0 ? (
              <section aria-label={choose("等你判断", "Needs your review")} data-org-lane="judgment">
                <LaneHeading title={choose("等你判断", "Needs your review")} count={String(judgment.length)} />
                <div className={cn(ORG_CARD_CLASS, "px-1.5 py-1")}>
                  {judgment.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      data-org-judgment={entry.id}
                      disabled={!entry.onOpen && entry.threadId === null}
                      onClick={() =>
                        entry.onOpen ? entry.onOpen() : entry.threadId && onOpenThread(entry.threadId, entry.environmentId)
                      }
                      className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2 text-left text-[12.5px] text-foreground transition-colors hover:bg-accent/60 active:bg-accent"
                    >
                      <span className="inline-flex h-[18px] shrink-0 items-center rounded-[5px] bg-[rgb(120_120_128/12%)] px-1.5 text-[11px] font-semibold text-muted-foreground">
                        {entry.tag}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {lanes.progress.length > 0 ? (
              <section aria-label={choose("成果与进展", "Results and progress")} data-org-lane="progress">
                <LaneHeading title={choose("成果与进展", "Results and progress")} count={choose("今天", "Today")} />
                <div className={cn(ORG_CARD_CLASS, "px-3.5 py-1")}>
                  {lanes.progress.map((entry) => (
                    <ProgressRow key={entry.id} entry={entry} onOpen={onOpenThread} />
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </div>
      <div className="shrink-0 px-8 pb-4">
        <div
          data-org-overview-footer=""
          className="mx-auto flex max-w-[68rem] items-center justify-between gap-3 rounded-xl bg-muted/45 px-3.5 py-2 text-xs text-muted-foreground shadow-[0_0_0_0.5px_var(--border)]"
        >
          <span>
            {choose("正在运行", "Running")} <b className="font-semibold text-foreground">{footer.running}</b> · {choose("子任务", "Subtasks")}{" "}
            <b className="font-semibold text-foreground">{footer.children}</b>
          </span>
          <button
            type="button"
            onClick={onOpenAllWork}
            className="inline-flex cursor-pointer items-center gap-0.5 hover:text-foreground"
          >
            {choose("查看全部工作项、会话和日志", "View all work items, conversations and logs")}
            <ChevronRightIcon className="size-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
