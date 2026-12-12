import { useUiText } from "~/i18n/useUiText";
import { formatPercent } from "@t3tools/shared/usageFormat";
import { useLocale, useMessages, type Msg } from "gt-react";
import { useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export interface ShareSegment {
  readonly label: string | Msg;
  readonly value: number;
  readonly color: string;
}

export function UsageShareBar({
  label,
  segments,
  format,
  aside,
}: {
  readonly label: string;
  readonly segments: readonly ShareSegment[];
  readonly format: (value: number) => string;
  readonly aside?: ReactNode;
}) {
  const uiText = useUiText();
  const m = useMessages();
  const locale = useLocale();
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const visible = segments.filter((segment) => segment.value > 0);
  const total = visible.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2.5" onMouseLeave={() => setHoveredLabel(null)}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-medium text-foreground">{uiText(label)}</h3>
        {aside}
      </div>
      {/* The legend below carries every figure; the bar's tooltips are pointer-only. */}
      <div aria-hidden className="flex h-2 gap-0.5">
        {visible.map((segment) => {
          const segmentKey =
            typeof segment.label === "string" ? uiText(segment.label) : m(segment.label);
          const isHovered = hoveredLabel === segmentKey;
          const isDimmed = hoveredLabel !== null && !isHovered;
          return (
            <SharedTooltipTrigger
              key={segmentKey}
              render={
                <div
                  onMouseEnter={() => setHoveredLabel(segmentKey)}
                  className={cn(
                    "h-full min-w-1 rounded-xs transition-[flex-grow,opacity,transform] duration-(--duration-fluid) ease-(--spring-fluid) first:rounded-l-full last:rounded-r-full motion-reduce:transition-none",
                    isHovered && "scale-y-125",
                    isDimmed && "opacity-40",
                  )}
                  // Grow by percent share: flex-grow values summing under 1 leave part of the track empty.
                  style={{
                    flex: `${(segment.value / total) * 100} 1 0`,
                    backgroundColor: segment.color,
                  }}
                />
              }
              label={
                <>
                  {segmentKey} · {format(segment.value)} ·{" "}
                  {formatPercent(segment.value / total, undefined, locale)}
                </>
              }
            />
          );
        })}
      </div>
      <ul aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {visible.map((segment) => {
          const segmentKey =
            typeof segment.label === "string" ? uiText(segment.label) : m(segment.label);
          const isHovered = hoveredLabel === segmentKey;
          const isDimmed = hoveredLabel !== null && !isHovered;
          return (
            <li
              key={segmentKey}
              onMouseEnter={() => setHoveredLabel(segmentKey)}
              className={cn(
                "flex items-center gap-1.5 transition-opacity duration-150 motion-reduce:transition-none",
                isDimmed && "opacity-45",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "size-2 rounded-xs transition-transform duration-150 motion-reduce:transition-none",
                  isHovered && "scale-125",
                )}
                style={{ backgroundColor: segment.color }}
              />
              <span className="text-muted-foreground">{segmentKey}</span>{" "}
              <span className="text-foreground tabular-nums">{format(segment.value)}</span>
              <span className="sr-only">
                , {formatPercent(segment.value / total, undefined, locale)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
