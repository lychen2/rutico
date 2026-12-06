import { uiText as copy } from "~/i18n";
import { UsageBusiestHour } from "./UsageBusiestHour";

import { useUsageDateFormat } from "./useUsageDateFormat";
import { UsageModelBars } from "./UsageModelBars";
import { UsageDetailsSheet } from "./UsageDetailsSheet";
import { UsageCount } from "./UsageMotion";
import { useUiText } from "~/i18n/useUiText";
import { T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { formatPercent, formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import { isModelCostUnknown, type ModelTotals } from "@t3tools/shared/usageMerge";

import { mergeAnsweredUsage, type EnvironmentUsageStatus } from "../../state/usage";
import { Button } from "../ui/button";
import type { UsageChartMetric } from "./UsageProviderChart";
import { UsageShareBar } from "./UsageShareBar";
import {
  cacheHitRate,
  costPerMillionTokens,
  costTypeSegments,
  speedCostSegments,
  tokenTypeSegments,
} from "./usageBreakdown";
import { PROVIDER_PRESENTATION } from "./usageProviders";

export interface UsageChartWindow {
  readonly periodLabel?: string;
  readonly selectedHour?: string | null;
  readonly days: readonly string[];
  readonly hours: readonly string[];
  readonly resolution: "day" | "hour";
  readonly timeZone: string;
  readonly referenceTime: string | undefined;
  readonly hour12: boolean;
}

export function UsageModelDialog({
  model,
  environments,
  metric,
  chartWindow,
  onSetPrice,
  onClose,
}: {
  readonly model: ModelTotals;
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly metric: UsageChartMetric;
  readonly chartWindow: UsageChartWindow;
  readonly onSetPrice: () => void;
  readonly onClose: () => void;
}) {
  const uiText = useUiText();
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const usd = (value: number) => formatUsd(value, locale);
  const percent = (value: number) => formatPercent(value, undefined, locale);
  const dateFormat = useUsageDateFormat();
  const usage = mergeAnsweredUsage(
    environments,
    (bucket) => bucket.provider === model.provider && bucket.model === model.model,
  );
  const presentation = PROVIDER_PRESENTATION[model.provider];
  const costUnknown = isModelCostUnknown(model);
  const hitRate = cacheHitRate(model);
  const perMillion = costPerMillionTokens(model);
  const busiest = usage.hourly.toSorted((a, b) => b.totalTokens - a.totalTokens)[0];
  const appleStats = [
    {
      label: copy("Tokens"),
      value: formatTokens(model.totalTokens),
      number: model.totalTokens,
      format: formatTokens,
    },
    {
      label: copy("Estimated cost"),
      value: costUnknown ? copy("Unpriced") : usd(model.costUsd),
      number: costUnknown ? null : model.costUsd,
      format: usd,
    },
    {
      label: copy("Share of tokens"),
      value: percent(model.tokenShare),
      number: model.tokenShare,
      format: percent,
    },
    {
      label: copy("Peak hour"),
      value:
        busiest && busiest.totalTokens > 0 ? (
          dateFormat.formatHourShort(busiest.hourStart, chartWindow.timeZone, chartWindow.hour12)
        ) : chartWindow.resolution === "day" ? (
          <UsageBusiestHour
            key={`${model.provider}:${model.model}:${chartWindow.days[0]}:${chartWindow.days.at(-1)}`}
            days={chartWindow.days}
            timeZone={chartWindow.timeZone}
            hour12={chartWindow.hour12}
            model={model}
            environments={environments}
          />
        ) : (
          copy("No hourly usage")
        ),
      number: null,
      format: formatTokens,
    },
  ];
  const period =
    chartWindow.periodLabel ??
    (chartWindow.resolution === "hour"
      ? copy("Last 24 hours")
      : copy("Last {count} days", { count: chartWindow.days.length }));
  const share =
    metric === "tokens"
      ? copy("{value} of tokens", { value: percent(model.tokenShare) })
      : costUnknown
        ? copy("Unpriced")
        : copy("{value} of cost", { value: percent(model.costShare) });

  return (
    <UsageDetailsSheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={model.model}
      description={`${presentation.label} · ${period} · ${share}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <dl className="usage-model-stats">
          {appleStats.map((stat) => (
            <div key={stat.label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{uiText(stat.label)}</dt>
              <dd>
                {stat.number === null ? (
                  <span data-text-stat>{stat.value}</span>
                ) : (
                  <UsageCount value={stat.number} format={stat.format} />
                )}
              </dd>
            </div>
          ))}
        </dl>

        {/* Unpriced cost is unknown, not zero, so its trend shows tokens. */}
        <UsageModelBars
          usage={usage}
          window={chartWindow}
          metric={costUnknown ? "tokens" : metric}
        />

        <section className="usage-analysis-panel">
          <div className="usage-type-table" role="table" aria-label={uiText("Tokens and costs")}>
            <div role="row" className="usage-type-row usage-type-head">
              <span>{uiText("Type")}</span>
              <span>{uiText("Share of tokens")}</span>
              <span>{uiText("Tokens")}</span>
              <span>{uiText("Cost")}</span>
            </div>
            {tokenTypeSegments(model.tokens)
              .map((row) => ({
                ...row,
                cost:
                  costTypeSegments(usage.categoryCost).find((cost) => cost.label === row.label)
                    ?.value ?? 0,
              }))
              .filter((row) => row.value > 0 || row.cost > 0)
              .toSorted((a, b) => b.value - a.value)
              .map((row) => (
                <div
                  role="row"
                  className="usage-type-row"
                  key={typeof row.label === "string" ? row.label : m(row.label)}
                >
                  <span>{typeof row.label === "string" ? uiText(row.label) : m(row.label)}</span>
                  <span className="usage-type-track">
                    <i
                      style={{
                        width: `${Math.max(1.5, model.totalTokens > 0 ? (row.value / model.totalTokens) * 100 : 0)}%`,
                      }}
                    />
                  </span>
                  <span>{formatTokens(row.value)}</span>
                  <span>{costUnknown ? uiText("Unpriced") : usd(row.cost)}</span>
                </div>
              ))}
            {usage.categoryCost.unsplit > 0 ? (
              <div role="row" className="usage-type-row">
                <span>{uiText("Unallocated")}</span>
                <span />
                <span>–</span>
                <span>{usd(usage.categoryCost.unsplit)}</span>
              </div>
            ) : null}
          </div>
        </section>
        {usage.speedCost.fast + usage.speedCost.ultrafast > 0 ? (
          <UsageShareBar
            label={gt`Cost by speed`}
            segments={speedCostSegments(usage.speedCost)}
            format={usd}
            aside={<SpeedPremium premiumUsd={usage.speedCost.premium} />}
          />
        ) : null}
      </div>

      <div className="usage-model-price-entry">
        <span className="usage-model-secondary">
          {copy("{price} per million tokens · {rate} cache hit rate", {
            price: perMillion === null ? uiText("Unpriced") : usd(perMillion),
            rate: hitRate === null ? uiText("No data yet") : percent(hitRate),
          })}
        </span>
        <Button variant="outline" size="sm" onClick={onSetPrice}>
          {uiText("Edit pricing…")}
        </Button>
      </div>
      {model.unpricedTokens > 0 ? (
        <p className="usage-model-secondary">
          {gt`${plural(
            { n: Math.round(model.unpricedTokens) },
            {
              one: part`${{ count: formatTokens(model.unpricedTokens) }} unpriced token`,
              other: part`${{ count: formatTokens(model.unpricedTokens) }} unpriced tokens`,
            },
          )}`}
        </p>
      ) : null}
    </UsageDetailsSheet>
  );
}

export function SpeedPremium({ premiumUsd }: { readonly premiumUsd: number }) {
  const locale = useLocale();
  return (
    <span className="text-xs text-muted-foreground">
      <T>
        Premium{" "}
        <span className="text-foreground tabular-nums">
          <Var>{formatUsd(premiumUsd, locale)}</Var>
        </span>
      </T>
    </span>
  );
}
