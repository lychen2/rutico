import { deskText } from "./deskText";
import type { OrgBot, OrgDecision } from "@t3tools/contracts";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { create } from "zustand";

import { uiText } from "../../i18n";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useOrgCommands, useOrgSnapshot } from "../../state/organization";
import { resultItemForDecision } from "../organization/resultCard/resultCardModel";
import { useShowResult } from "../organization/resultCard/ResultDecisionStub";
import { toastManager } from "../ui/toast";
import { DraftPair } from "./DraftPair";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";
import { EvidenceText } from "./EvidenceText";
import {
  choicesFitButtons,
  JudgmentBasis,
  JudgmentButtons,
  JudgmentCard,
  JudgmentImpacts,
  JudgmentRows,
  JudgmentSuggestion,
  type JudgmentPager,
} from "./JudgmentCard";
import styles from "./chiefDesk.module.css";

type Reply = {
  writing?: boolean;
  text?: string;
  busy?: boolean;
  expanded?: boolean;
};

// The desk remounts between assistants. Keep drafts and pending sends in memory only,
// keyed by the original decision (including its generation), never by row or assistant.
const empty: Reply = {};
const useReplies = create<{ entries: ReadonlyMap<string, Reply> }>(() => ({ entries: new Map() }));
function change(key: string, patch: Reply | null) {
  useReplies.setState(({ entries }) => {
    const next = new Map(entries);
    if (patch) next.set(key, { ...next.get(key), ...patch });
    else next.delete(key);
    return { entries: next };
  });
}

interface Props {
  decision: OrgDecision;
  progress?: string | undefined;
  editingDelivery?: boolean;
  acceptActions?: ((begin: () => void) => void) | undefined;
  onAnswered?: () => void;
  bot?: OrgBot | undefined;
  project?: string | undefined;
  onOpenWork: (() => void) | null;
  onSnooze?: (() => void) | undefined;
  onDetails: (() => void) | null;
  pager?: JudgmentPager | undefined;
  tag?: string | undefined;
  swapped?: boolean | undefined;
  /** A Bot can ask outside any conversation; the desk's cards answer those too. */
  threadless?: boolean | undefined;
}

export function ChiefDecision({
  decision: d,
  progress,
  editingDelivery,
  acceptActions,
  onAnswered,
  bot,
  project,
  onOpenWork,
  onDetails,
  onSnooze,
  pager,
  tag,
  swapped,
  threadless,
}: Props) {
  const env = usePrimaryEnvironmentId();
  const commands = useOrgCommands();
  const key = JSON.stringify([env, d.id, d.createdAt, d.workItemId]);
  const reply = useReplies((s) => s.entries.get(key) ?? empty);
  const { writing = false, busy = false, text = "", expanded = false } = reply;
  const update = (patch: Reply) => change(key, patch);
  const delivery = d.id.startsWith("org-accept:");
  const resultItem = resultItemForDecision(d, useOrgSnapshot().snapshot);
  const showResult = useShowResult(resultItem);
  const options = d.options.toSorted(
    (a, b) => Number(b.id === d.recommendedOptionId) - Number(a.id === d.recommendedOptionId),
  );
  const accept = options.find((o) => o.id === "accept");
  const revise = options.find((o) => o.id === "return");
  const fallback = d.kind === "help" ? uiText("I’m done. Continue") : uiText("Not at this time");
  async function send(optionId: string | null, message: string | null = null) {
    if (!env || d.status !== "open" || useReplies.getState().entries.get(key)?.busy) return;
    update({ busy: true });
    try {
      const result = await commands.answerDecision({ decisionId: d.id, optionId, text: message });
      if (!result.ok) {
        toastManager.add({
          type: "error",
          title: uiText("Could not complete the action"),
          description: result.message,
        });
        update({ busy: false });
        return;
      }
      change(key, null);
      onAnswered?.();
      toastManager.add({
        type: "success",
        title: !delivery
          ? uiText("Decision saved")
          : optionId === "accept"
            ? uiText("Accepted and saved")
            : uiText("Sent back to the original assignee"),
      });
    } catch {
      update({ busy: false });
      toastManager.add({
        type: "error",
        title: uiText("Submission unconfirmed. Refresh the task log."),
      });
    }
  }
  const begin = () => update({ writing: true });
  const cancel = () => update({ writing: false });
  const submit = () => {
    if (!text.trim() || (delivery && !revise)) return;
    void send(delivery ? "return" : null, text.trim());
  };
  const disabled = busy || !env || (!d.threadId && !threadless) || d.status !== "open";
  // A result card is accepted or sent back on the card itself; the server refuses it anywhere else.
  if (resultItem && acceptActions)
    return (
      <button className={styles["cd-btn"]} data-tone="primary" onClick={showResult}>
        {deskText("看结果", "View result")}
      </button>
    );
  if (resultItem)
    return (
      <div data-chief-decision={d.id} data-delivery="">
        <JudgmentCard
          data-workdesk-decision-sheet={d.id}
          tag={tag ?? uiText("Acceptance")}
          title={d.question}
          pager={pager}
          snooze={onSnooze ? { onClick: onSnooze } : undefined}
        >
          <div className="jc-acts">
            <button type="button" className="jc-btn" data-primary="" onClick={showResult}>
              {deskText("看结果", "View result")}
            </button>
          </div>
        </JudgmentCard>
      </div>
    );
  if (acceptActions && accept)
    return (
      <>
        <button
          className={styles["cd-btn"]}
          data-tone={editingDelivery ? "secondary" : "primary"}
          disabled={disabled}
          onClick={() => void send(accept.id)}
        >
          {uiText("Accept delivery")}
        </button>
        {revise && (
          <button
            className={styles["cd-btn"]}
            data-tone="secondary"
            disabled={disabled}
            data-return-delivery=""
            aria-expanded={editingDelivery}
            onClick={() => acceptActions(begin)}
          >
            {uiText("Return to revise")}
          </button>
        )}
      </>
    );
  const summary = d.background?.trim();
  const preview = summary && summary.length > 160 ? summary.slice(0, 160) + "…" : summary;
  // Short evidence reads on the card; long evidence stays one click away.
  const evidence = d.evidence?.trim();
  const shortEvidence = evidence && evidence.length <= 160 && !evidence.includes("\n");
  const canExpand = (evidence && !shortEvidence) || preview !== summary;
  const impact = writing ? revise?.impact : (accept?.impact ?? revise?.impact);
  const choices = delivery
    ? []
    : options.map((o) => ({
        id: o.id,
        label: o.label,
        impact: o.impact,
        recommended: d.recommendedOptionId === o.id,
      }));
  const buttons = choices.length > 0 && choicesFitButtons(choices);
  const choose = (id: string) => void send(id);
  const body = (
    <JudgmentCard
      data-workdesk-decision-sheet={d.id}
      data-swap={swapped ? "" : undefined}
      aria-busy={busy}
      tag={
        tag ??
        (delivery
          ? accept
            ? uiText("Acceptance")
            : uiText("Needs your decision")
          : uiText("Your call"))
      }
      title={d.question}
      snooze={onSnooze && !writing ? { onClick: onSnooze, disabled: busy } : undefined}
      pager={pager}
      meta={
        bot || project || progress || onDetails || onOpenWork ? (
          <>
            {bot && <SidebarAssistantAvatar bot={bot} size={18} />}
            {(bot || project || progress) && (
              <span>{[bot?.name, project, progress].filter(Boolean).join(" · ")}</span>
            )}
            {onDetails ? (
              <button type="button" className="jc-link" onClick={onDetails}>
                {uiText("Full record")}
                <ChevronRight aria-hidden />
              </button>
            ) : onOpenWork ? (
              <button
                type="button"
                className="jc-link"
                data-workdesk-open-work=""
                onClick={onOpenWork}
              >
                {uiText("Full record")}
                <ChevronRight aria-hidden />
              </button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {delivery && impact && <p className="jc-rec">{impact}</p>}
      <JudgmentSuggestion choices={choices} />
      {buttons && !writing && <JudgmentImpacts choices={choices} />}
      {(summary || evidence) && (
        <JudgmentBasis>
          {summary && <span>{expanded ? summary : preview}</span>}
          {summary && shortEvidence ? "\n" : null}
          {evidence && (shortEvidence || expanded) && (
            <div>
              <EvidenceText text={evidence} />
            </div>
          )}
          {canExpand && (
            <button
              type="button"
              className="jc-link"
              aria-expanded={expanded}
              onClick={() => update({ expanded: !expanded })}
            >
              {expanded ? uiText("Hide evidence") : uiText("View evidence")}
              {expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            </button>
          )}
        </JudgmentBasis>
      )}
      {writing ? (
        <textarea
          data-slot="textarea"
          ref={focusNote}
          rows={3}
          maxLength={2000}
          disabled={busy}
          aria-label={delivery ? uiText("Revision notes") : uiText("Your decision")}
          placeholder={delivery ? uiText("What is missing?") : uiText("Write your decision…")}
          value={text}
          onChange={(e) => update({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.stopPropagation();
              cancel();
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
      ) : !buttons && choices.length > 0 ? (
        <JudgmentRows choices={choices} disabled={disabled} onChoose={choose} />
      ) : null}
      <div className="jc-acts">
        {writing ? (
          <>
            <button type="button" className="jc-btn" disabled={busy} onClick={cancel}>
              {uiText("Cancel")}
            </button>
            <button
              type="button"
              className="jc-btn"
              data-primary=""
              disabled={disabled || !text.trim() || (delivery && !revise)}
              onClick={submit}
            >
              {delivery ? uiText("Submit revision notes") : uiText("Submit decision")}
            </button>
          </>
        ) : delivery ? (
          <>
            {revise && (
              <button type="button" className="jc-btn" disabled={disabled} onClick={begin}>
                {revise.label}
              </button>
            )}
            {accept && (
              <button
                type="button"
                className="jc-btn"
                data-primary=""
                disabled={disabled}
                onClick={() => void send(accept.id)}
              >
                {accept.label}
              </button>
            )}
          </>
        ) : (
          <>
            <button type="button" className="jc-link" disabled={disabled} onClick={begin}>
              {uiText("Write my own")}
            </button>
            {buttons ? (
              <JudgmentButtons choices={choices} disabled={disabled} onChoose={choose} />
            ) : choices.length === 0 ? (
              <button
                type="button"
                className="jc-btn"
                data-workdesk-choose=""
                data-primary=""
                disabled={disabled}
                onClick={() => void send(null, fallback)}
              >
                {fallback}
              </button>
            ) : null}
          </>
        )}
      </div>
    </JudgmentCard>
  );
  let content: ReactNode = body;
  if (
    !delivery &&
    !writing &&
    env &&
    d.threadId &&
    options.length === 2 &&
    options.every((o) => o.previewPath)
  ) {
    content = (
      <DraftPair
        decision={d}
        environmentId={env}
        threadId={d.threadId}
        busy={busy}
        onOpenWork={onOpenWork}
        onWrite={begin}
        onSelect={(id) => void send(id)}
      >
        {body}
      </DraftPair>
    );
  }
  return (
    <div data-chief-decision={d.id} data-delivery={delivery ? "" : undefined}>
      {content}
    </div>
  );
}

function focusNote(node: HTMLTextAreaElement | null) {
  node?.focus({ preventScroll: true });
}
