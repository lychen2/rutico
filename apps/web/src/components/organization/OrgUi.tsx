import type { OrgDecision, OrgSnapshot, OrgWorkItem } from "@t3tools/contracts";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

import { LiveAssistantAvatar } from "../workdesk/AssistantAvatar";
import { cn } from "../../lib/utils";
import { decisionMeta, type PillTone } from "./orgLogic";
import { resultItemForDecision } from "./resultCard/resultCardModel";
import { useShowResult } from "./resultCard/ResultDecisionStub";

/**
 * Small shared pieces of the organization pages. They sit on the app's own tokens
 * (card, border, muted, warning, info, success, the Stardust accent) so both themes work.
 */

export const ORG_CARD_CLASS =
  "rounded-2xl bg-card shadow-[0_0_0_0.5px_var(--border),0_6px_20px_rgb(0_0_0/5%)] dark:shadow-[inset_0_0.5px_0_0_rgb(255_255_255/8%),0_0_0_0.5px_var(--border),0_8px_24px_rgb(0_0_0/28%)]";

export const ORG_ACCENT = "var(--stardust-accent,#6d5ce8)";

const PILL_TONE: Record<PillTone, string> = {
  info: "bg-info/14 text-info",
  warn: "bg-warning/16 text-warning",
  success: "bg-success/14 text-success",
  danger: "bg-destructive/14 text-destructive",
  muted: "bg-muted text-muted-foreground",
};

export function OrgPill({
  tone,
  children,
  className,
}: {
  readonly tone: PillTone | "accent";
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-px text-[11px] leading-[17px] font-medium whitespace-nowrap",
        tone === "accent"
          ? "bg-[color-mix(in_srgb,var(--stardust-accent,#6d5ce8)_16%,transparent)] text-[var(--stardust-accent,#6d5ce8)]"
          : PILL_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function OrgButton({
  tone = "outline",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly tone?: "primary" | "neutral" | "outline" | "soft";
}) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default disabled:opacity-50",
        tone === "primary" &&
          "bg-[var(--stardust-accent,#6d5ce8)] font-semibold text-white hover:brightness-110",
        tone === "neutral" && "bg-foreground font-semibold text-background hover:opacity-90",
        tone === "outline" &&
          "border border-border bg-transparent text-foreground/90 hover:bg-accent hover:text-foreground",
        tone === "soft" && "bg-muted text-foreground hover:bg-accent",
        className,
      )}
    />
  );
}

/** A label/value line in a card: 背景 · 推荐 · 原因 · 证据. */
export function OrgKv({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex gap-2 text-xs leading-5 text-foreground/85">
      <span className="w-7 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

export function OrgAnnotationDot({ tone }: { readonly tone: "warn" | "info" | "success" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        tone === "warn" ? "bg-warning" : tone === "info" ? "bg-info" : "bg-success",
      )}
    />
  );
}

/**
 * A decision, help request or challenge: one-click answers that unblock only its own item.
 * Shown on the overview and inline in the Bot thread.
 */
export function DecisionCard({
  decision,
  snapshot,
  variant = "overview",
  onAnswer,
  busy = false,
}: {
  readonly decision: OrgDecision;
  readonly snapshot: OrgSnapshot;
  readonly variant?: "overview" | "thread";
  readonly onAnswer: (answer: { optionId: string | null; text: string | null }) => void;
  readonly busy?: boolean;
}) {
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState("");
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const bot = snapshot.bots.find((candidate) => candidate.id === decision.botId);
  const recommended =
    decision.options.find((option) => option.id === decision.recommendedOptionId) ?? null;
  const others = decision.options.filter((option) => option !== recommended);
  const impact = decision.options.find((option) => option.impact)?.impact ?? null;
  const hot = decision.kind === "decision";
  const answered = decision.status !== "open";
  const resultItem = resultItemForDecision(decision, snapshot);

  return (
    <div
      data-org-decision={decision.id}
      data-kind={decision.kind}
      className={cn(
        ORG_CARD_CLASS,
        "flex flex-col gap-1 px-3.5 py-3",
        hot &&
          "bg-[color-mix(in_srgb,var(--warning)_7%,var(--card))] shadow-[0_0_0_1px_color-mix(in_srgb,var(--warning)_38%,transparent),0_6px_20px_rgb(0_0_0/6%)]",
      )}
    >
      {variant === "overview" ? (
        <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {bot ? <LiveAssistantAvatar bot={bot} size={20} /> : null}
          <span className="truncate">{decisionMeta(decision, snapshot)}</span>
        </div>
      ) : (
        <div className="mb-0.5">
          <OrgPill tone={decision.kind === "challenge" ? "accent" : "warn"}>
            {decision.kind === "help"
              ? "需要你帮忙"
              : decision.kind === "challenge"
                ? "方向质疑"
                : "需要你决定"}
          </OrgPill>
        </div>
      )}
      <div className="text-[13px] leading-5 font-semibold text-foreground">{decision.question}</div>
      {decision.kind === "challenge" ? (
        <>
          {decision.evidence ? (
            <OrgKv label="证据">
              <span className={cn(!evidenceOpen && "line-clamp-2")}>{decision.evidence}</span>
            </OrgKv>
          ) : null}
          {decision.background ? <OrgKv label="替代">{decision.background}</OrgKv> : null}
        </>
      ) : decision.kind === "help" ? (
        decision.background ? (
          <OrgKv label="原因">{decision.background}</OrgKv>
        ) : null
      ) : (
        <>
          {decision.background && variant === "overview" ? (
            <OrgKv label="背景">{decision.background}</OrgKv>
          ) : null}
          {recommended ? <OrgKv label="推荐">{recommended.label}</OrgKv> : null}
          {impact && variant === "thread" ? <OrgKv label="影响">{impact}</OrgKv> : null}
        </>
      )}
      {answered ? (
        <div className="mt-1.5 text-xs text-muted-foreground">
          已回答
          {decision.answer?.optionId
            ? `：${decision.options.find((option) => option.id === decision.answer?.optionId)?.label ?? ""}`
            : decision.answer?.text
              ? `：${decision.answer.text}`
              : ""}
        </div>
      ) : resultItem ? (
        <div className="mt-2">
          <ShowResultButton item={resultItem} />
        </div>
      ) : writing ? (
        <form
          className="mt-2 flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text) return;
            onAnswer({ optionId: null, text });
            setWriting(false);
            setDraft("");
          }}
        >
          <input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setWriting(false);
              }
            }}
            aria-label="你的回答"
            placeholder="说说你的想法，助手会接着做……"
            className="h-7 min-w-0 flex-1 rounded-lg bg-muted/70 px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground/75 focus:ring-2 focus:ring-ring focus:ring-inset"
          />
          <OrgButton tone="primary" type="submit" disabled={busy || !draft.trim()}>
            回答
          </OrgButton>
        </form>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {decision.kind === "challenge" && decision.options.length === 0 ? (
            <>
              <OrgButton tone="soft" onClick={() => setEvidenceOpen((open) => !open)}>
                {evidenceOpen ? "收起论证" : "看完整论证"}
              </OrgButton>
              <OrgButton
                disabled={busy}
                onClick={() => onAnswer({ optionId: null, text: "暂不考虑" })}
              >
                暂不考虑
              </OrgButton>
            </>
          ) : (
            <>
              {recommended ? (
                <OrgButton
                  tone="neutral"
                  disabled={busy}
                  onClick={() => onAnswer({ optionId: recommended.id, text: null })}
                >
                  {decision.kind === "help" ? recommended.label : "按推荐"}
                </OrgButton>
              ) : null}
              {others.map((option, index) => (
                <OrgButton
                  key={option.id}
                  tone={recommended === null && index === 0 ? "primary" : "outline"}
                  disabled={busy}
                  onClick={() => onAnswer({ optionId: option.id, text: null })}
                >
                  {option.label}
                </OrgButton>
              ))}
              {decision.kind === "decision" && variant === "overview" ? (
                <OrgButton onClick={() => setWriting(true)}>我来说…</OrgButton>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ShowResultButton({ item }: { readonly item: OrgWorkItem }) {
  return (
    <OrgButton tone="neutral" onClick={useShowResult(item)}>
      看结果
    </OrgButton>
  );
}
