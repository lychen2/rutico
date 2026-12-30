import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode } from "react";

import { uiText } from "../../i18n";
import "./judgmentCard.css";

export interface JudgmentPager {
  readonly index: number;
  readonly count: number;
  /** Absent when there is only a position to show. */
  readonly move?: ((index: number) => void) | undefined;
  /** The visible "2/3" when it counts handled cards too. */
  readonly label?: string | undefined;
}

export interface JudgmentChoice {
  readonly id: string;
  readonly label: string;
  readonly impact?: string | null | undefined;
  readonly recommended: boolean;
}

/**
 * Two or three short answers become plain buttons, the suggested one in ink on the right. Longer
 * or more numerous ones stay full rows.
 */
export function choicesFitButtons(choices: readonly JudgmentChoice[]): boolean {
  return choices.length <= 3 && choices.every((choice) => choice.label.length <= 14);
}

/**
 * Neither a held Return nor the second press of a double click may answer: both would land on
 * whatever card just took the last one's place.
 */
export const judgmentGuard = {
  onKeyDownCapture: (event: KeyboardEvent) => {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  },
  onClickCapture: (event: MouseEvent) => {
    if (event.detail > 1) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
};

export function JudgmentCard({
  tag,
  title,
  meta,
  pager,
  snooze,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title"> & {
  tag: ReactNode;
  title: string;
  meta?: ReactNode;
  pager?: JudgmentPager | undefined;
  snooze?: { readonly onClick: () => void; readonly disabled?: boolean } | undefined;
}) {
  const move = pager?.move;
  return (
    <section className="jc" aria-label={title} {...judgmentGuard} {...props}>
      <div className="jc-top">
        <span className="jc-tag">{tag}</span>
        {snooze && (
          <button
            type="button"
            className="jc-link"
            data-chief-snooze=""
            data-workdesk-skip=""
            disabled={snooze.disabled}
            onClick={snooze.onClick}
          >
            {uiText("Later")}
          </button>
        )}
        {pager && (
          <span className="jc-pager">
            {move && pager.count > 1 && (
              <button
                type="button"
                className="jc-icon"
                aria-label={uiText("Previous decision")}
                onClick={() => move((pager.index + pager.count - 1) % pager.count)}
              >
                <ChevronLeft aria-hidden />
              </button>
            )}
            <span data-judgment-position="">
              {pager.label ?? `${pager.index + 1}/${pager.count}`}
            </span>
            {move && pager.count > 1 && (
              <button
                type="button"
                className="jc-icon"
                aria-label={uiText("Next decision")}
                onClick={() => move((pager.index + 1) % pager.count)}
              >
                <ChevronRight aria-hidden />
              </button>
            )}
          </span>
        )}
      </div>
      <h3>{title}</h3>
      {meta ? <div className="jc-meta">{meta}</div> : null}
      {children}
    </section>
  );
}

/** What the answers not suggested would lead to, when a button cannot carry it. */
export function JudgmentImpacts({ choices }: { choices: readonly JudgmentChoice[] }) {
  return choices
    .filter((choice) => !choice.recommended && choice.impact)
    .map((choice) => (
      <p className="jc-why" key={choice.id}>
        <span>{choice.label}</span>
        <span>{choice.impact}</span>
      </p>
    ));
}

/** "建议上线。" and the reason, only when somebody actually suggested something. */
export function JudgmentSuggestion({ choices }: { choices: readonly JudgmentChoice[] }) {
  const suggested = choices.find((choice) => choice.recommended);
  if (!suggested) return null;
  return (
    <p className="jc-rec">
      <b>{uiText("Suggested: {label}.", { label: suggested.label })}</b>
      {suggested.impact}
    </p>
  );
}

export function JudgmentBasis({ children }: { children: ReactNode }) {
  return (
    <div className="jc-why">
      <span>{uiText("Based on")}</span>
      <div>{children}</div>
    </div>
  );
}

/** Full rows for answers that do not fit buttons. A click answers. */
export function JudgmentRows({
  choices,
  disabled,
  onChoose,
}: {
  choices: readonly JudgmentChoice[];
  disabled: boolean;
  onChoose: (id: string) => void;
}) {
  return (
    <div className="jc-options">
      {choices
        .toSorted((a, b) => Number(b.recommended) - Number(a.recommended))
        .map((choice) => (
          <button
            key={choice.id}
            type="button"
            className="jc-option"
            data-workdesk-option={choice.id}
            data-workdesk-choose={choice.recommended ? "" : undefined}
            disabled={disabled}
            onClick={() => onChoose(choice.id)}
          >
            <span>
              <strong>{choice.label}</strong>
              {choice.recommended && <em>{uiText("Recommended")}</em>}
            </span>
            {choice.impact && <small>{choice.impact}</small>}
          </button>
        ))}
    </div>
  );
}

export function JudgmentButtons({
  choices,
  disabled,
  onChoose,
}: {
  choices: readonly JudgmentChoice[];
  disabled: boolean;
  onChoose: (id: string) => void;
}) {
  return choices
    .toSorted((a, b) => Number(a.recommended) - Number(b.recommended))
    .map((choice) => (
      <button
        key={choice.id}
        type="button"
        className="jc-btn"
        data-workdesk-option={choice.id}
        data-workdesk-choose={choice.recommended ? "" : undefined}
        data-primary={choice.recommended ? "" : undefined}
        disabled={disabled}
        onClick={() => onChoose(choice.id)}
      >
        {choice.label}
      </button>
    ));
}
