import { DecisionSheet } from "../workdesk/WorkdeskSignalStrip";
import { uiText } from "../../i18n";
import type { OrgDecision, OrgRoundStatus, OrgSnapshot } from "@t3tools/contracts";
import { CheckIcon, ChevronRightIcon, Clock3Icon, PlayIcon } from "~/components/stardust-icons";

import { cn } from "../../lib/utils";
import { useOrgSnapshot } from "../../state/organization";
import { useAnswerDecision } from "./OrgOverview";
import {
  botShortName,
  formatUsd,
  roundCardModel,
  threadOrgContext,
  threadStatsSegment,
  workStatusPill,
  type OrgThreadContext,
} from "./orgLogic";
import { LiveAssistantAvatar } from "../workdesk/AssistantAvatar";
import { DecisionCard, ORG_CARD_CLASS, OrgPill } from "./OrgUi";
import { resultItemForDecision } from "./resultCard/resultCardModel";

/** The Bot work a thread belongs to, or null for the user's own threads. */
export function useOrgThreadContext(threadId: string | null | undefined): {
  readonly context: OrgThreadContext | null;
  readonly snapshot: OrgSnapshot;
} {
  const { snapshot, live } = useOrgSnapshot();
  return { context: live ? threadOrgContext(snapshot, threadId) : null, snapshot };
}

/**
 * 「本轮状态」: what the Bot handed the system at the end of a run. Its shape comes from the
 * `org_report_round` tool, not from prose, so it always reads the same way.
 */
export function RoundStatusCard({
  round,
  snapshot,
}: {
  readonly round: OrgRoundStatus;
  readonly snapshot: OrgSnapshot;
}) {
  const bot = snapshot.bots.find((candidate) => candidate.id === round.botId);
  const model = roundCardModel(round, snapshot);
  return (
    <section
      aria-label="本轮状态"
      data-org-round={round.id}
      className={cn(
        ORG_CARD_CLASS,
        "flex flex-col px-4 py-3 shadow-[0_0_0_1px_color-mix(in_srgb,var(--stardust-accent,#6d5ce8)_32%,transparent),0_6px_20px_rgb(0_0_0/6%)]",
      )}
    >
      <div className="mb-1.5 flex items-center gap-2">
        {bot ? <LiveAssistantAvatar bot={bot} size={24} /> : null}
        <span className="text-[13px] font-semibold text-foreground">本轮状态</span>
        <span className="flex-1" />
        <span className="text-[11px] text-muted-foreground">
          {model.missing ? "Bot 没有交本轮状态，系统代记" : "由 Bot 交给系统，不是一段话"}
        </span>
      </div>
      {model.completed.length > 0 ? (
        <div className="flex gap-2 py-1.5 text-[13px] text-foreground">
          <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-success" />
          <span>完成：{model.completed.join("；")}</span>
        </div>
      ) : null}
      {model.started.length > 0 ? (
        <div className="flex gap-2 border-t border-border/60 py-2 text-[13px] text-foreground">
          <PlayIcon className="mt-1 size-3 shrink-0 fill-info text-info" />
          <span className="min-w-0">
            已自动开工 {model.started.length} 项
            <span className="block text-xs text-muted-foreground">
              {model.started
                .map((entry) => (entry.worker ? `${entry.title} · ${entry.worker}` : entry.title))
                .join("  |  ")}
            </span>
          </span>
        </div>
      ) : null}
      {model.nextWake ? (
        <div className="flex gap-2 pb-2 text-xs text-muted-foreground">
          <Clock3Icon className="mt-0.5 size-3 shrink-0" />
          <span>{model.nextWake}</span>
        </div>
      ) : null}
      {model.waitingNote ? (
        <div className="flex gap-2 border-t border-border/60 pt-2 text-[13px] text-foreground">
          <span className="w-3.5 shrink-0 text-center font-semibold text-warning">?</span>
          <span>{model.waitingNote}</span>
        </div>
      ) : null}
    </section>
  );
}

/** 「已决定 · 你选了…」: what the user decided, kept in the work item so every entry reads the same. */
export function DecidedRecord({ decision }: { readonly decision: OrgDecision }) {
  const option = decision.answer?.optionId
    ? decision.options.find((candidate) => candidate.id === decision.answer?.optionId)
    : null;
  const chosen = option?.label ?? decision.answer?.text ?? "";
  const at = decision.answer?.at ? new Date(decision.answer.at) : null;
  const time = at
    ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`
    : null;
  return (
    <div
      data-org-decided={decision.id}
      className={cn(
        ORG_CARD_CLASS,
        "flex items-center gap-3 px-4 py-2.5 text-[14px] text-foreground",
      )}
    >
      <span className="shrink-0 rounded-md bg-success/12 px-2 py-0.5 text-[12.5px] font-semibold text-success">
        已决定
      </span>
      <span className="min-w-0 flex-1">
        你{time ? `在 ${time} ` : ""}选了「{chosen}」
        <span className="text-muted-foreground"> · {decision.question}</span>
      </span>
      {option?.impact ? (
        <span className="hidden shrink-0 text-[12.5px] text-muted-foreground lg:inline">
          {option.impact}
        </span>
      ) : null}
    </div>
  );
}

/** The round cards a run reported, shown right after that run's last reply. */
export function OrgRunRoundCards({
  threadId,
  runId,
}: {
  readonly threadId: string;
  readonly runId: string;
}) {
  const { context, snapshot } = useOrgThreadContext(threadId);
  if (!context) return null;
  const rounds = context.rounds.filter((round) => round.runId === runId);
  if (rounds.length === 0) return null;
  return (
    <div data-org-run-rounds={runId} className="flex flex-col gap-3 pt-3">
      {rounds.map((round) => (
        <RoundStatusCard key={round.id} round={round} snapshot={snapshot} />
      ))}
    </div>
  );
}

/**
 * The end of a Bot thread: the latest round reported outside any run (rounds tied to a run sit
 * after that run's reply), open decisions, and the record of decisions already made.
 */
export function OrgThreadCards({
  threadId,
  showOpenDecisions = true,
  visualDecisions = false,
}: {
  readonly threadId: string;
  readonly showOpenDecisions?: boolean;
  readonly visualDecisions?: boolean;
}) {
  const { context, snapshot } = useOrgThreadContext(threadId);
  const { answer, busyId } = useAnswerDecision();
  if (!context) return null;
  // In the conversation that shows a task's result card, that card is the only place for it.
  const onCard = (decision: OrgDecision) =>
    resultItemForDecision(decision, snapshot)?.originThreadId === threadId;
  const looseRounds = context.rounds.filter((round) => round.runId === null);
  const latestLoose = looseRounds.at(-1);
  const open = showOpenDecisions
    ? context.decisions
        .filter((decision) => decision.status === "open" && !onCard(decision))
        .slice(0, 3)
    : [];
  const decided = context.decisions
    .filter(
      (decision) =>
        decision.status === "answered" && decision.answer !== null && !onCard(decision),
    )
    .toSorted((a, b) => Date.parse(a.answer!.at) - Date.parse(b.answer!.at))
    .slice(-3);
  if (!latestLoose && open.length === 0 && decided.length === 0) return null;
  return (
    <div data-org-thread-cards="" className="chat-content-lane flex flex-col gap-3 pb-3">
      {latestLoose ? <RoundStatusCard round={latestLoose} snapshot={snapshot} /> : null}
      {decided.map((decision) => (
        <DecidedRecord key={decision.id} decision={decision} />
      ))}
      {open.map((decision) =>
        visualDecisions &&
        decision.options.length === 2 &&
        decision.options.every((o) => o.previewPath) ? (
          <DecisionSheet
            key={decision.id}
            decision={decision}
            snapshot={snapshot}
            meta={uiText("Needs your input")}
            onOpenWork={null}
            onAnswered={() => {}}
          />
        ) : (
          <DecisionCard
            key={decision.id}
            decision={decision}
            snapshot={snapshot}
            variant="thread"
            busy={busyId === decision.id}
            onAnswer={(reply) => void answer(decision, reply)}
          />
        ),
      )}
    </div>
  );
}

/** True when the thread's footer should make room for its org cards. */
export function hasOrgThreadCards(context: OrgThreadContext | null): boolean {
  return context !== null && (context.rounds.length > 0 || context.decisions.length > 0);
}

/** The crumb that names the Bot and the kind of work: 「星尘总管家 / … 长期职责 · 第 2 轮」. */
export function OrgThreadPill({ context }: { readonly context: OrgThreadContext }) {
  const label =
    context.kind === "duty"
      ? context.roundNumber > 0
        ? `长期职责 · 第 ${context.roundNumber} 轮`
        : "长期职责"
      : context.kind === "task"
        ? "任务"
        : "商量";
  return (
    <OrgPill tone={context.kind === "task" ? "muted" : "accent"} className="ml-1.5">
      {label}
    </OrgPill>
  );
}

/** Appended to the session stats: 「子任务 n 在跑 · 本轮 $x / 职责预算 $y」. */
export function OrgStatsSegment({ threadId }: { readonly threadId: string }) {
  const { context } = useOrgThreadContext(threadId);
  if (!context) return null;
  const segment = threadStatsSegment(context);
  return (
    <>
      <span aria-hidden="true" data-v9-stats-sep />
      <span
        data-org-stats-segment=""
        className="px-2 text-xs whitespace-nowrap text-[var(--stardust-accent,#6d5ce8)]"
      >
        {segment.runningChildren > 0 ? `子任务 ${segment.runningChildren} 在跑 · ` : ""}
        本轮 {formatUsd(segment.roundCost)}
        {segment.budget !== null ? ` / ${segment.budgetLabel} ${formatUsd(segment.budget)}` : ""}
      </span>
    </>
  );
}

/** The work a thread sent out, plus the items waiting on the user's decisions. */
export function orgPanelItems(context: OrgThreadContext, snapshot: OrgSnapshot) {
  const items = new Map(context.workItems.map((item) => [item.id, item]));
  const byId = new Map(snapshot.workItems.map((item) => [item.id, item]));
  for (const decision of context.decisions) {
    if (decision.status !== "open" || !decision.workItemId || items.has(decision.workItemId)) continue;
    const item = byId.get(decision.workItemId);
    if (item) items.set(item.id, item);
  }
  return [...items.values()];
}

/** The right panel's 「工作项」 tab: what this thread sent out, who does it, how far it got. */
export function OrgWorkItemsPanel({
  threadId,
  onOpenThread,
}: {
  readonly threadId: string;
  readonly onOpenThread: (threadId: string) => void;
}) {
  const { context, snapshot } = useOrgThreadContext(threadId);
  if (!context) return null;
  const segment = threadStatsSegment(context);
  const nextWake = context.rounds.at(-1)?.nextWake ?? null;
  const items = orgPanelItems(context, snapshot);
  return (
    <div data-org-work-items-panel="" className="flex flex-col gap-1 px-3 pb-3">
      <div data-thread-details-group="">
        <div className="flex items-center gap-2 border-b border-border/60 px-2 py-2">
          <LiveAssistantAvatar bot={context.bot} size={24} />
          <span data-thread-details-row-label="" className="truncate text-[13px]">
            {context.bot.name}
          </span>
        </div>
        {items.length === 0 ? (
          <div className="px-1 py-3 text-xs text-muted-foreground">
            {botShortName(context.bot)}这一轮还没有派出工作
          </div>
        ) : (
          items.map((item) => {
            const pill = workStatusPill(item);
            return (
              <button
                key={item.id}
                type="button"
                data-org-panel-item={item.id}
                disabled={!item.threadId}
                onClick={() => item.threadId && onOpenThread(item.threadId)}
                className="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border-b border-border/60 px-2 py-2 text-left last:border-b-0 hover:bg-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="flex items-center gap-2">
                  <span
                    data-thread-details-row-label=""
                    className="min-w-0 flex-1 truncate text-[13px] text-foreground"
                  >
                    {item.title}
                  </span>
                  <span
                    data-thread-details-meta=""
                    className="flex shrink-0 items-center gap-1.5 text-muted-foreground"
                  >
                    {item.status === "waiting_user" ? (
                      <span data-thread-details-attention="" aria-hidden="true" />
                    ) : null}
                    {item.status === "waiting_user" ? "等你" : pill.label.replace(/ · .*$/, "")}
                  </span>
                </span>
                <span className="flex items-center gap-0.5 truncate text-xs text-muted-foreground">
                  {[
                    item.workerLabel,
                    item.progress ? `${item.progress.done}/${item.progress.total} 步` : null,
                    item.status === "waiting_user" ? "只卡这一项" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  {item.threadId ? (
                    <>
                      {" · 子会话"}
                      <ChevronRightIcon className="size-3" />
                    </>
                  ) : null}
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="mt-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs leading-5 text-muted-foreground">
        {nextWake ? <div>下次醒来：{nextWake}</div> : null}
        <div>
          本轮用量 {formatUsd(segment.roundCost)}
          {segment.budget !== null
            ? ` · ${segment.budgetLabel} ${formatUsd(segment.budget)}${context.kind === "duty" ? "/轮" : "/天"}`
            : ""}
        </div>
      </div>
    </div>
  );
}
