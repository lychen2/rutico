import { judgmentLabel } from "./workdeskLogic";
import { usePhoneShell } from "./phoneContext";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useEffect, useRef, useState } from "react";

import { uiText } from "../../i18n";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useThreadActions } from "../../hooks/useThreadActions";
import { MOTION, scrollBehavior, usePresence, useReducedMotion } from "../../lib/workbenchMotion";
import { useOrgSnapshot } from "../../state/organization";
import { disclosureProps } from "../sidebar/WorkbenchDisclosure";
import { focusComposerSoon, openChiefDesk } from "./workdeskActions";
import { DecisionSheet } from "./WorkdeskSignalStrip";
import { JudgmentCard } from "./JudgmentCard";
import { useParams } from "@tanstack/react-router";
import { threadResultItems } from "../organization/resultCard/resultCardModel";
import { revealResultCard } from "../organization/resultCard/resultCardStore";
import { useDeskInbox, useOpenWorkThread } from "./useWorkdesk";
import { useWorkdeskStore } from "./workdeskStore";

type InboxAction = ReturnType<typeof useDeskInbox>["actions"][number];

/** What the chief's chat asks about, minus the question already open above the composer. */
export function chiefJudgmentQueue(
  actions: readonly InboxAction[],
  questionThreadKey: string | null,
) {
  return actions.filter(
    (e) =>
      !e.id.startsWith("workflow:") &&
      !e.boardFolder &&
      !e.automationId &&
      !(questionThreadKey && e.signal?.id === `thread:${questionThreadKey}`),
  );
}

const judgmentItemId = (entry: InboxAction) =>
  entry.itemId ?? entry.row?.item?.id ?? entry.signal?.decision?.workItemId;

/** Tasks whose result card is in this conversation: asked there, never a second time below. */
function useCardedItemIds(): ReadonlySet<string> {
  const { snapshot } = useOrgSnapshot();
  const threadId = useParams({ strict: false, select: (params) => params.threadId });
  return new Set(
    threadId ? threadResultItems(snapshot, threadId).map((item) => item.id) : [],
  );
}

/** The tasks the cards already speak for: their receipt rows would say the same thing twice. */
export function useChiefJudgedItemIds(questionThreadKey: string | null): ReadonlySet<string> {
  const { actions } = useDeskInbox();
  return new Set(
    chiefJudgmentQueue(actions, questionThreadKey).flatMap((e) => judgmentItemId(e) ?? []),
  );
}

export function WorkdeskChiefJudgments({
  questionThreadKey,
}: {
  questionThreadKey: string | null;
}) {
  const phone = usePhoneShell();
  const { actions, suggestions } = useDeskInbox();
  const { snapshot } = useOrgSnapshot();
  const { settleThread } = useThreadActions();
  const openThread = useOpenWorkThread();
  const reduced = useReducedMotion();
  const target = useWorkdeskStore((state) => state.chiefJudgmentTarget);
  const cardRef = useRef<HTMLDivElement>(null);
  const [handledCount, setHandledCount] = useState(0);
  // Set while the user steps through the stack: the next card takes over at once.
  const [steppedTo, setSteppedTo] = useState<string | null>(null);
  const carded = useCardedItemIds();
  const suggestion = suggestions.find((e) => e.id === target?.id);
  const queue = (
    suggestion ? [suggestion] : chiefJudgmentQueue(actions, questionThreadKey)
  ).filter((e) => !carded.has(judgmentItemId(e) ?? ""));
  // Asked for from the sidebar: the question is on the task's own card, so go there.
  const targetEntry = target ? actions.find((e) => e.id === target.id) : undefined;
  const cardTarget = targetEntry ? (judgmentItemId(targetEntry) ?? "") : "";
  const goToCard = carded.has(cardTarget) ? cardTarget : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the sidebar's request to the card that owns the question
  useEffect(() => {
    if (!goToCard) return;
    revealResultCard(goToCard);
    useWorkdeskStore.getState().setChiefJudgmentTarget(null);
  }, [goToCard]);
  const targetIndex = target ? queue.findIndex((entry) => entry.id === target.id) : -1;
  const index = Math.max(0, targetIndex);
  const live = queue[index];

  if (!live && handledCount > 0) setHandledCount(0);

  // One card is on screen. It follows the queue, but a different card only takes its place after
  // the one showing has played its exit, so a handled card leaves before the next one arrives.
  const lane = usePresence(live !== undefined);
  const [shown, setShown] = useState(live ?? null);
  if (shown === null && live) setShown(live);
  if (shown !== null && !live && !lane.mounted) setShown(null);
  const stepping = live !== undefined && live.id === steppedTo;
  if (stepping && shown?.id !== live.id) setShown(live);
  const leaving = !stepping && shown !== null && live?.id !== shown.id;
  const entry = stepping || (shown !== null && live?.id === shown.id) ? live : shown;

  const liveId = live?.id;
  const swapIn = useStableCallback(() => {
    if (live) setShown(live);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- swaps in the next card once the showing one has finished leaving
  useEffect(() => {
    if (!leaving || liveId === undefined) return;
    const timer = setTimeout(swapIn, reduced ? 0 : MOTION.exit);
    return () => clearTimeout(timer);
  }, [leaving, liveId, reduced, swapIn]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reveals the entry requested by the sidebar or the next one after handling a card
  useEffect(() => {
    if (targetIndex < 0 && handledCount === 0) return;
    const frame = requestAnimationFrame(() => {
      cardRef.current?.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: scrollBehavior(),
      });
      cardRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a different card swapped in is revealed again
  }, [target, targetIndex, shown?.id, handledCount]);

  const shownId = lane.mounted ? entry?.id : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the sidebar which row the card is about
  useEffect(() => {
    useWorkdeskStore.setState({ shownJudgmentId: shownId ?? null });
    return () => {
      useWorkdeskStore.setState({ shownJudgmentId: null });
    };
  }, [shownId]);

  if (!lane.mounted || !entry) return null;

  const thread = entry.row?.thread;
  const threadId =
    entry.signal?.threadId ??
    thread?.id ??
    (phone ? snapshot.workItems.find((item) => item.id === entry.itemId)?.threadId : null);
  const open =
    !phone && entry.itemId && !entry.signal?.decision
      ? () => openChiefDesk(entry.itemId)
      : threadId
        ? () => openThread(threadId, thread?.environmentId)
        : null;
  const stale = entry.signal === null && entry.id.startsWith("stale:");
  const item = snapshot.workItems.find((candidate) => candidate.id === judgmentItemId(entry));
  const step = item?.progress ? uiText("{done} of {total} steps done", item.progress) : undefined;
  // Why it stopped, when the card has nothing else to say about it.
  const detail =
    entry.signal?.title && entry.signal.title !== entry.title
      ? entry.signal.title
      : item?.status === "blocked"
        ? item.resultSummary?.split("\n")[0]
        : undefined;
  const pager = {
    index,
    count: queue.length,
    label: `${handledCount + index + 1}/${handledCount + queue.length}`,
    move: (next: number) => {
      const id = queue[next]?.id;
      if (!id) return;
      setSteppedTo(id);
      useWorkdeskStore.getState().setChiefJudgmentTarget({ id });
    },
  };
  const swapped = entry.id === steppedTo;
  const advance = (skipped = false) => {
    const state = useWorkdeskStore.getState();
    if (
      state.answeredSignalIds.includes(entry.id) ||
      (state.deferredUntil[entry.id] ?? 0) > Date.now()
    )
      return;
    setHandledCount((count) => count + 1);
    setSteppedTo(null);
    if (skipped) state.skipJudgment(entry.id);
    else state.markAnswered(entry.id);
  };
  const skip = () => advance(true);

  return (
    <div {...disclosureProps(lane)}>
      <div>
        <div data-workdesk-chief-judgments="" className="chat-content-lane px-1 py-3">
          {/* A message of the chief's chat: same gutter as its text, no avatar of its own. */}
          <div data-chief-chat-row="star">
            <div
              key={entry.id}
              ref={cardRef}
              tabIndex={leaving ? undefined : -1}
              inert={leaving}
              data-workdesk-judgment-card={entry.id}
              data-leaving={leaving ? "" : undefined}
              className="workdesk-judgment-card rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              {entry.signal?.decision ? (
                <DecisionSheet
                  decision={entry.signal.decision}
                  snapshot={snapshot}
                  meta={judgmentLabel(entry.tag)}
                  pager={pager}
                  swapped={swapped}
                  onOpenWork={open}
                  onAnswered={advance}
                  onSkip={skip}
                />
              ) : (
                <JudgmentCard
                  data-swap={swapped ? "" : undefined}
                  tag={judgmentLabel(entry.tag)}
                  title={entry.title}
                  pager={pager}
                  snooze={{ onClick: skip }}
                  meta={
                    step || (open && !stale) ? (
                      <>
                        {step && <span>{step}</span>}
                        {open && !stale && (
                          <button
                            type="button"
                            className="jc-link"
                            data-workdesk-open-work=""
                            onClick={open}
                          >
                            {uiText("Full record")}
                          </button>
                        )}
                      </>
                    ) : undefined
                  }
                >
                  {detail ? <p className="jc-rec">{detail}</p> : null}
                  <div className="jc-acts">
                    {stale && thread ? (
                      <button
                        type="button"
                        className="jc-btn"
                        data-workdesk-finish={entry.id}
                        onClick={() =>
                          void settleThread(scopeThreadRef(thread.environmentId, thread.id)).then(
                            (result) => {
                              if (result._tag === "Success") advance();
                            },
                          )
                        }
                      >
                        {uiText("Finish conversation")}
                      </button>
                    ) : null}
                    {open ? (
                      <button
                        type="button"
                        className="jc-btn"
                        data-primary=""
                        data-workdesk-continue={stale ? entry.id : undefined}
                        onClick={() => {
                          if (stale) {
                            advance();
                            focusComposerSoon();
                          }
                          open();
                        }}
                      >
                        {stale ? uiText("Continue") : uiText("Open this work")}
                      </button>
                    ) : null}
                  </div>
                </JudgmentCard>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
