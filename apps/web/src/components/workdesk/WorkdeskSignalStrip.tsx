import { usePrimaryEnvironmentId } from "../../state/environments";
import type { OrgDecision, OrgSnapshot } from "@t3tools/contracts";

import { uiText } from "../../i18n";
import { ChiefDecision } from "./ChiefDecision";
import type { JudgmentPager } from "./JudgmentCard";
import { botShortName } from "../organization/orgLogic";
import { useOpenWorkThread, useProjectTitle, useWorkdeskRows } from "./useWorkdesk";
import { buildSignals, relativeTimeZh, type WorkSignal } from "./workdeskLogic";
import { activeDeferrals, useWorkdeskStore } from "./workdeskStore";

/**
 * A decision asked outside its task page: the same card and the same answer path, so every entry
 * reads and settles one OrgDecision record.
 */
export function DecisionSheet({
  decision,
  snapshot,
  meta,
  progress,
  pager,
  swapped,
  onOpenWork,
  onAnswered,
  onSkip,
}: {
  readonly decision: OrgDecision;
  readonly snapshot: OrgSnapshot;
  readonly meta: string;
  readonly progress?: string | undefined;
  readonly pager?: JudgmentPager | undefined;
  readonly swapped?: boolean | undefined;
  readonly onOpenWork: (() => void) | null;
  readonly onAnswered: () => void;
  readonly onSkip?: () => void;
}) {
  const environmentId = usePrimaryEnvironmentId();
  const card = (
    <ChiefDecision
      decision={decision}
      tag={meta}
      progress={progress}
      pager={pager}
      swapped={swapped}
      bot={snapshot.bots.find((bot) => bot.id === decision.botId)}
      onOpenWork={onOpenWork}
      onDetails={null}
      onAnswered={onAnswered}
      onSnooze={onSkip}
      threadless
    />
  );
  return environmentId ? card : null;
}

/** The signals the 需要你 list and the sheet share, minus ones just answered here. */
function useWorkdeskSignals(activeThreadKey: string | null) {
  const { rows, nowMs, snapshot } = useWorkdeskRows(true);
  const projectTitle = useProjectTitle();
  const answered = useWorkdeskStore((state) => state.answeredSignalIds);
  const deferred = Object.keys(
    activeDeferrals(
      useWorkdeskStore((state) => state.deferredUntil),
      Date.now(),
    ),
  );
  const signals = buildSignals(rows, snapshot, activeThreadKey).filter(
    (signal) => !answered.includes(signal.id) && !deferred.includes(signal.id),
  );
  const metaOf = (signal: WorkSignal) => {
    const bot = snapshot.bots.find((candidate) => candidate.id === signal.decision?.botId);
    return [
      signal.row ? projectTitle(signal.row.thread) : null,
      signal.row?.thread.title,
      bot ? botShortName(bot) : null,
      relativeTimeZh(signal.atMs, nowMs),
    ]
      .filter(Boolean)
      .join(" · ");
  };
  return { signals, snapshot, metaOf };
}

/**
 * The open 拍板 sheet, laid over the top of the conversation lane (inside the chat canvas, so it
 * lines up with the messages and stays clear of the details panel).
 */
export function WorkdeskDecisionSheetSlot({
  activeThreadKey,
}: {
  readonly activeThreadKey: string | null;
}) {
  const { signals, snapshot, metaOf } = useWorkdeskSignals(activeThreadKey);
  const openThread = useOpenWorkThread();
  const openSignalId = useWorkdeskStore((state) => state.openSignalId);
  const setOpenSignalId = useWorkdeskStore((state) => state.setOpenSignalId);
  const markAnswered = useWorkdeskStore((state) => state.markAnswered);
  const openSignal = signals.find((signal) => signal.id === openSignalId) ?? null;
  if (!openSignal?.decision) return null;
  return (
    <div
      data-workdesk-sheet-slot=""
      className="absolute inset-x-0 top-0 z-30 ps-(--chat-lane-inset-start) pe-(--chat-lane-inset-end) pt-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          setOpenSignalId(null);
        }
      }}
    >
      <div className="chat-content-lane px-3 sm:px-0">
        <DecisionSheet
          key={openSignal.id}
          decision={openSignal.decision}
          snapshot={snapshot}
          meta={metaOf(openSignal)}
          onOpenWork={
            openSignal.row || openSignal.threadId
              ? () => {
                  setOpenSignalId(null);
                  openThread(
                    openSignal.row?.thread.id ?? openSignal.threadId!,
                    openSignal.row?.thread.environmentId ?? null,
                  );
                }
              : null
          }
          onAnswered={() => markAnswered(openSignal.id)}
        />
      </div>
    </div>
  );
}
