import {
  CalendarClockIcon,
  MoonIcon,
  GlobeIcon,
  ChevronDownIcon,
  Clock3Icon,
  WebhookIcon,
} from "~/components/stardust-icons";
import { useId, useState } from "react";
import { useUiText } from "../../i18n/useUiText";

import { Switch } from "../ui/switch";

type AutomationState = "ok" | "failed" | "disabled";

export function WorkdeskAutomationCard({
  id,
  title,
  timeline,
  state,
  attention,
  detail,
  kind,
  enabled,
  focusable,
  onToggle,
  onRetry,
  onOpen,
  openLabel,
}: {
  readonly id: string;
  readonly title: string;
  readonly timeline: string;
  readonly state: AutomationState;
  readonly attention?: string | undefined;
  readonly detail?: string | null | undefined;
  readonly kind: "interval" | "fixed_time" | "once" | "webhook";
  readonly enabled: boolean;
  readonly focusable?: boolean | undefined;
  readonly onToggle?: ((checked: boolean) => Promise<unknown>) | undefined;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly openLabel?: string | undefined;
}) {
  const uiText = useUiText();
  const [disclosure, setDisclosure] = useState<{ key: string; open: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const detailId = useId();
  const failed = state === "failed";
  const detailKey = failed ? `failed:${attention}:${timeline}` : state;
  const open = disclosure?.key === detailKey ? disclosure.open : failed;
  const symbol =
    kind === "webhook"
      ? "webhook"
      : /夜间|夜晚|晚间|凌晨|overnight|nightly/i.test(title)
        ? "night"
        : /官网|网站|网页|域名|website|domain/i.test(title)
          ? "web"
          : kind === "fixed_time" || /每周|每日|每月|日程|weekly|daily|monthly/i.test(title)
            ? "calendar"
            : "clock";
  const Icon = {
    webhook: WebhookIcon,
    night: MoonIcon,
    web: GlobeIcon,
    calendar: CalendarClockIcon,
    clock: Clock3Icon,
  }[symbol];
  const operate = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action().finally(() => setBusy(false));
  };

  return (
    <article
      data-slot="card"
      data-workdesk-automation-row={id}
      data-automation-state={state}
      data-schedule-kind={kind}
      data-automation-icon={symbol}
      tabIndex={focusable ? -1 : undefined}
      data-workdesk-warm-card=""
      className="px-3.5"
    >
      <div className="flex min-h-16 items-center gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setDisclosure({ key: detailKey, open: !open })}
          className="group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg py-3 text-left"
        >
          <span data-workdesk-warm-icon="" className="relative size-8" aria-hidden>
            <Icon className="size-4" strokeWidth={1.75} />
            {failed ? (
              <span data-workdesk-attention-dot="" className="absolute -top-0.5 -right-0.5" />
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{title}</span>
            <span className="block truncate text-xs text-muted-foreground">{timeline}</span>
          </span>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded:rotate-180"
          />
        </button>
        {onOpen ? (
          <button type="button" data-desk-result="" onClick={onOpen}>
            {openLabel ?? uiText("View conversation")}
          </button>
        ) : null}
        <Switch
          aria-label={uiText("Toggle {title}", { title })}
          checked={enabled}
          disabled={busy || !onToggle}
          onCheckedChange={(checked) => {
            if (onToggle) void operate(() => onToggle(checked));
          }}
          size="sm"
          data-workdesk-automation-switch=""
          className="[--thumb-size:16px] sm:[--thumb-size:16px]"
        />
      </div>
      <div id={detailId} hidden={!open}>
        <div className="border-t border-border/65 pt-2.5 pb-3">
          {failed ? (
            <p className="break-words text-sm leading-snug">
              <span className="font-semibold">{uiText("Needs your attention")}</span>
              <span className="text-muted-foreground"> · {attention}</span>
            </p>
          ) : detail ? (
            <p className="break-words text-sm leading-snug text-muted-foreground">{detail}</p>
          ) : null}
          {onRetry ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {onRetry ? (
                <button
                  type="button"
                  data-workdesk-warm-button=""
                  disabled={busy}
                  onClick={() => void operate(onRetry)}
                >
                  {failed ? uiText("Retry automation now") : uiText("Run now once")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </article>
  );
}
