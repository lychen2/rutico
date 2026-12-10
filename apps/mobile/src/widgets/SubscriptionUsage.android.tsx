import {
  Box,
  Button,
  Column,
  getMaterialColors,
  Image,
  Row,
  Spacer,
  Text,
} from "@expo/ui/jetpack-compose";
import {
  background,
  cornerRadius,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  paddingAll,
  size,
  width,
} from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type {
  SubscriptionUsageSnapshot as SubscriptionUsageProps,
  WidgetLimitAccount,
} from "./subscriptionUsageSnapshot";

export function SubscriptionUsage(props: SubscriptionUsageProps, environment: WidgetEnvironment) {
  "widget";
  // The widget runtime evaluates this function without the app's module scope.
  const now = Date.now();
  const mode = props.theme?.mode;
  const appearance =
    mode === "light" || mode === "dark"
      ? mode
      : environment.colorScheme === "dark"
        ? "dark"
        : "light";
  const palette = props.theme?.[appearance];
  const material = getMaterialColors({ scheme: appearance });
  const isDark = appearance === "dark";
  const colors = palette
    ? {
        surface: palette.background,
        surfaceTonal: material.surfaceContainerHigh,
        onSurface: palette.foreground,
        muted: palette.secondary,
        track: palette.track,
        error: palette.danger,
        healthy: isDark ? "#34D399" : "#15803D",
        warning: isDark ? "#FBBF24" : "#D97706",
        staleContainer: isDark ? "#3F2A14" : "#FEF3C7",
        onStaleContainer: isDark ? "#FDE68A" : "#92400E",
      }
    : {
        surface: material.surfaceContainer,
        surfaceTonal: material.surfaceContainerHigh,
        onSurface: material.onSurface,
        muted: material.onSurfaceVariant,
        track: material.surfaceVariant,
        error: material.error,
        healthy: isDark ? "#34D399" : "#15803D",
        warning: isDark ? "#FBBF24" : "#D97706",
        staleContainer: material.errorContainer,
        onStaleContainer: material.onErrorContainer,
      };
  // Normalize #RRGGBB and #RRGGBBAA hex strings before applying an alpha channel.
  const withHexAlpha = (hex: string, alphaHex: string) => {
    const base = hex.length === 9 ? hex.slice(0, 7) : hex;
    return base.length === 7 ? `${base}${alphaHex}` : hex;
  };
  const rateColor = (remaining: number) =>
    remaining <= 10 ? colors.error : remaining <= 40 ? colors.warning : colors.healthy;
  // English until the app publishes its first snapshot in the UI language.
  const text = props.text ?? {
    refresh: "Open Muteki to refresh",
    left: "left",
    asOf: "As of {time}",
    tapToConnect: "Tap to connect in Muteki",
    moreInApp: {} as Record<string, string>,
  };
  const providers = props.providers ?? [
    {
      name: "Codex",
      // oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text
      detail: "Open Muteki to connect",
      windows: [],
      expiresAt: 0,
      totalWindows: 0,
    },
    {
      name: "Claude",
      // oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text
      detail: "Open Muteki to connect",
      windows: [],
      expiresAt: 0,
      totalWindows: 0,
    },
  ];

  const pad = 16;
  const labelWidth = 96;
  const footer = 18;
  const widgetWidth = environment.width ?? 320;
  const widgetHeight = environment.height ?? 200;
  const contentWidth = Math.max(0, widgetWidth - pad * 2);
  const contentHeight = Math.max(0, widgetHeight - pad * 2 - footer);
  const kindOrder: Record<string, number> = { session: 0, weekly: 1 };

  type Line =
    | {
        type: "window";
        provider: string;
        color: string;
        window: SubscriptionUsageProps["providers"][number]["windows"][number];
      }
    | { type: "note"; provider: string; color: string; text: string; stale: boolean };
  const lines: Line[] = providers.flatMap((provider): Line[] => {
    const providerColor = provider.colors?.[appearance] ?? colors.onSurface;
    const stale =
      provider.windows.length > 0 && provider.expiresAt > 0 && now >= provider.expiresAt;
    if (stale || provider.windows.length === 0)
      return [
        {
          type: "note",
          provider: provider.name,
          color: providerColor,
          text: stale ? text.refresh : provider.detail,
          stale,
        },
      ];
    return [...provider.windows]
      .sort((a, b) => (kindOrder[a.kind ?? ""] ?? 2) - (kindOrder[b.kind ?? ""] ?? 2))
      .map((window) => ({
        type: "window",
        provider: provider.name,
        color: providerColor,
        window,
      }));
  });
  const hasStaleReading = lines.some((line) => line.type === "note" && line.stale);

  // The snapshot keeps a few windows per provider; the rest still count toward "N more".
  const dropped = providers.reduce(
    (sum, provider) =>
      lines.some((line) => line.type === "window" && line.provider === provider.name)
        ? sum + Math.max(0, (provider.totalWindows ?? 0) - provider.windows.length)
        : sum,
    0,
  );
  const slots = lines.length + (dropped > 0 ? 1 : 0);
  // Narrow widgets stack the label above a full-width bar so bars and reset badges fit without clipping.
  const narrow = contentWidth < 250;
  const stackedRow = 48;
  const wideRow = 34;
  const compactRow = 20;
  const layout: "stacked" | "wide" | "compact" = narrow
    ? slots * stackedRow <= contentHeight
      ? "stacked"
      : "compact"
    : slots * wideRow <= contentHeight
      ? "wide"
      : "compact";
  const minRow = layout === "stacked" ? stackedRow : layout === "wide" ? wideRow : compactRow;
  // Glance columns hold at most ten children, the overflow note included.
  const capacity = Math.max(1, Math.min(9, Math.floor(contentHeight / minRow)));
  const shown = slots > capacity ? lines.slice(0, capacity - 1) : lines;
  const hidden = lines.length - shown.length + dropped;
  const visibleSlots = Math.max(1, shown.length + (hidden > 0 ? 1 : 0));
  // Share spare height across rows and center short lists so tall widgets do not leave a bottom void.
  const maxRowHeight = layout === "stacked" ? 88 : layout === "wide" ? 80 : 30;
  const rowHeight = Math.min(maxRowHeight, contentHeight / visibleSlots);
  const rowBarHeight =
    layout === "stacked"
      ? rowHeight >= 68
        ? 24
        : rowHeight >= 52
          ? 20
          : 18
      : rowHeight >= 68
        ? 24
        : 20;
  const stackedSpacerHeight = rowHeight >= 52 ? 4 : 2;
  const estimateSuffixWidth = (value: string) => {
    if (!value) return 0;
    let total = 8;
    for (let i = 0; i < value.length; i += 1) {
      total += value.charCodeAt(i) > 0x2e7f ? 11 : 6.5;
    }
    return Math.ceil(total);
  };
  const stackedHeaderGap = 6;
  const showStackedLeft =
    contentWidth - 48 - estimateSuffixWidth(`${text.left} ↗`) - stackedHeaderGap >= 64;

  const timeLeft = (account: WidgetLimitAccount) =>
    account.resetsAt && account.durationMs
      ? Math.max(0, Math.min(1, (account.resetsAt - now) / account.durationMs))
      : null;
  const paceArrow = (accounts: WidgetLimitAccount[]) => {
    const timed = accounts.flatMap((account) => {
      const left = timeLeft(account);
      return left === null || account.remaining === undefined
        ? []
        : [{ used: 100 - account.remaining, elapsed: 1 - left }];
    });
    if (timed.length === 0) return "";
    const gap = timed.reduce((sum, t) => sum + t.used - t.elapsed * 100, 0) / timed.length;
    return gap > 5 ? " ↗" : gap < -5 ? " ↘" : " →";
  };

  const segment = (
    account: WidgetLimitAccount,
    fallbackColor: string,
    segmentWidth: number,
    barHeight: number,
    labels: { name: boolean; percent: boolean; reset: boolean },
    fillWidth: boolean,
  ) => {
    const safeWidth = Math.max(0, segmentWidth);
    const frameModifiers = fillWidth
      ? [fillMaxWidth(), height(barHeight)]
      : [size(safeWidth, barHeight)];
    if (account.remaining === undefined)
      return <Spacer key={account.name} modifiers={frameModifiers} />;
    const barRadius = barHeight >= 16 ? 8 : 4;
    const fill = Math.max(0, Math.min(safeWidth, (safeWidth * account.remaining) / 100));
    const refill = Math.max(
      0,
      Math.min(
        safeWidth,
        (safeWidth * Math.min(100 - account.remaining, account.refill ?? 0)) / 100,
      ),
    );
    const left = timeLeft(account);
    const tick =
      left === null || safeWidth < 5
        ? null
        : Math.max(0, Math.min(safeWidth - 5, safeWidth * left - 2.5));
    const resetPillWidth = account.reset ? account.reset.length * 5.6 + 20 : 0;
    const showReset = Boolean(labels.reset && account.reset && safeWidth >= resetPillWidth + 24);
    const showTick = tick !== null && (!showReset || tick + 5 < safeWidth - resetPillWidth - 4);
    const fullFill = fillWidth && account.remaining >= 100;
    const semanticColor = rateColor(account.remaining);
    const fillTint = withHexAlpha(semanticColor, "66");
    const hatchTint = account.color ?? fallbackColor;
    return (
      <Box
        key={account.name}
        modifiers={[...frameModifiers, background(colors.track), cornerRadius(barRadius)]}
      >
        {fullFill || fill > 0 ? (
          <Box
            modifiers={[
              fullFill ? fillMaxSize() : size(fill, barHeight),
              background(fillTint),
              cornerRadius(barRadius),
            ]}
          />
        ) : null}
        {refill > 0 ? (
          <Box contentAlignment="centerEnd" modifiers={[fillMaxSize()]}>
            <Image
              source={{ uri: "t3_widget_hatch" }}
              tint={hatchTint}
              alpha={0.22}
              contentScale="fillBounds"
              modifiers={[size(refill, barHeight)]}
            />
          </Box>
        ) : null}
        {showTick ? (
          <Row modifiers={[fillMaxSize()]}>
            <Spacer modifiers={[width(tick)]} />
            <Box
              contentAlignment="center"
              modifiers={[size(5, barHeight), background(colors.surface)]}
            >
              <Box
                modifiers={[
                  size(2, Math.max(2, barHeight - 4)),
                  background(colors.onSurface),
                  cornerRadius(1),
                ]}
              />
            </Box>
          </Row>
        ) : null}
        {labels.percent ? (
          <Row verticalAlignment="center" modifiers={[fillMaxSize(), padding(6, 0, 6, 0)]}>
            {labels.name ? (
              <Text color={colors.onSurface} maxLines={1} style={{ fontSize: 10 }}>
                {`${account.name} `}
              </Text>
            ) : null}
            <Text
              color={account.remaining <= 40 ? semanticColor : colors.onSurface}
              maxLines={1}
              style={{ fontSize: 10, fontWeight: "bold" }}
            >
              {`${account.remaining}%`}
            </Text>
          </Row>
        ) : null}
        {showReset ? (
          <Box contentAlignment="centerEnd" modifiers={[fillMaxSize(), padding(0, 0, 4, 0)]}>
            <Box modifiers={[background(colors.surface), cornerRadius(6), padding(4, 1, 4, 1)]}>
              <Text color={colors.onSurface} maxLines={1} style={{ fontSize: 9 }}>
                {`↻ ${account.reset}`}
              </Text>
            </Box>
          </Box>
        ) : null}
      </Box>
    );
  };

  const bar = (
    line: Extract<Line, { type: "window" }>,
    barWidth: number,
    barHeight: number,
    fillWidth: boolean,
  ) => {
    const fallback: WidgetLimitAccount = { name: line.provider, remaining: line.window.remaining };
    const listed = line.window.accounts ?? [];
    // Glance rows hold at most ten children: five segments and their gaps.
    const accounts = listed.length > 0 && listed.length <= 5 ? listed : [fallback];
    const safeBarWidth = Math.max(0, barWidth);
    const gap = 3;
    const segmentWidth = Math.max(
      0,
      (safeBarWidth - gap * (accounts.length - 1)) / accounts.length,
    );
    const multi = accounts.length > 1;
    if (!multi) {
      const account = accounts[0] ?? fallback;
      return segment(
        account,
        account.color ?? line.color,
        safeBarWidth,
        barHeight,
        {
          percent: false,
          name: false,
          reset: barHeight >= 16,
        },
        fillWidth,
      );
    }
    return (
      <Row modifiers={[size(safeBarWidth, barHeight)]}>
        {accounts.flatMap((account, index) => [
          index > 0 ? <Spacer key={`gap-${account.name}`} modifiers={[width(gap)]} /> : null,
          segment(
            account,
            account.color ?? line.color,
            segmentWidth,
            barHeight,
            {
              percent: barHeight >= 16 && segmentWidth >= 34,
              name: segmentWidth >= 76,
              reset: false,
            },
            false,
          ),
        ])}
      </Row>
    );
  };

  const percentText = (remaining: number, fontSize: number) => (
    <Text
      color={remaining <= 40 ? rateColor(remaining) : colors.onSurface}
      maxLines={1}
      style={{ fontSize, fontWeight: "bold" }}
    >
      {`${remaining}%`}
    </Text>
  );

  const row = (line: Line) => {
    const label = `${line.provider} ${line.type === "window" ? line.window.label : ""}`.trim();
    if (line.type === "note")
      return (
        <Row
          key={`${line.provider}-note`}
          verticalAlignment="center"
          modifiers={[fillMaxWidth(), height(rowHeight)]}
        >
          <Box modifiers={[size(6, 6), background(line.color), cornerRadius(3)]} />
          <Spacer modifiers={[width(6)]} />
          <Text color={colors.onSurface} maxLines={1} style={{ fontSize: 11, fontWeight: "bold" }}>
            {`${line.provider}  `}
          </Text>
          {line.stale ? (
            <Box
              modifiers={[background(colors.staleContainer), cornerRadius(10), padding(6, 1, 6, 1)]}
            >
              <Text
                color={colors.onStaleContainer}
                maxLines={1}
                style={{ fontSize: 10, fontWeight: "bold" }}
              >
                {line.text}
              </Text>
            </Box>
          ) : (
            <Text color={colors.muted} maxLines={1} style={{ fontSize: 11 }}>
              {line.text}
            </Text>
          )}
        </Row>
      );
    if (layout === "compact") {
      const compactGap = 4;
      const percentWidth = 40;
      const compactLabelWidth = Math.min(labelWidth, Math.floor(contentWidth * 0.45));
      return (
        <Row key={label} verticalAlignment="center" modifiers={[fillMaxWidth(), height(rowHeight)]}>
          <Box modifiers={[size(5, 5), background(line.color), cornerRadius(3)]} />
          <Spacer modifiers={[width(5)]} />
          <Text
            color={colors.muted}
            maxLines={1}
            style={{ fontSize: 10 }}
            modifiers={[width(Math.max(0, compactLabelWidth - 10))]}
          >
            {label}
          </Text>
          <Spacer modifiers={[width(compactGap)]} />
          {bar(line, contentWidth - compactLabelWidth - compactGap - percentWidth, 8, false)}
          <Box contentAlignment="centerEnd" modifiers={[width(percentWidth)]}>
            {percentText(line.window.remaining, 10)}
          </Box>
        </Row>
      );
    }
    if (layout === "stacked") {
      const arrow = paceArrow(line.window.accounts ?? []);
      const suffix = showStackedLeft ? `${text.left}${arrow}` : arrow.trim();
      const metricWidth = `${line.window.remaining}%`.length * 10 + 8 + estimateSuffixWidth(suffix);
      const stackedLabelWidth = Math.max(0, contentWidth - metricWidth - stackedHeaderGap);
      return (
        <Column
          key={label}
          verticalAlignment="center"
          modifiers={[fillMaxWidth(), height(rowHeight)]}
        >
          <Row verticalAlignment="center" modifiers={[fillMaxWidth()]}>
            <Text
              color={colors.muted}
              maxLines={1}
              style={{ fontSize: 11 }}
              modifiers={[width(stackedLabelWidth)]}
            >
              {label}
            </Text>
            <Spacer modifiers={[width(stackedHeaderGap)]} />
            <Box contentAlignment="centerEnd" modifiers={[fillMaxWidth()]}>
              <Row verticalAlignment="bottom">
                {percentText(line.window.remaining, 15)}
                {suffix ? (
                  <Text
                    color={colors.muted}
                    maxLines={1}
                    style={{ fontSize: 10 }}
                    modifiers={[padding(3, 0, 0, 2)]}
                  >
                    {suffix}
                  </Text>
                ) : null}
              </Row>
            </Box>
          </Row>
          <Spacer modifiers={[height(stackedSpacerHeight)]} />
          {bar(line, contentWidth, rowBarHeight, true)}
        </Column>
      );
    }
    return (
      <Row key={label} verticalAlignment="center" modifiers={[fillMaxWidth(), height(rowHeight)]}>
        <Column modifiers={[width(labelWidth)]}>
          <Row verticalAlignment="center">
            <Box modifiers={[size(6, 6), background(line.color), cornerRadius(3)]} />
            <Spacer modifiers={[width(5)]} />
            <Text color={colors.muted} maxLines={1} style={{ fontSize: 10 }}>
              {label}
            </Text>
          </Row>
          <Row verticalAlignment="bottom">
            {percentText(line.window.remaining, 18)}
            <Text
              color={colors.muted}
              maxLines={1}
              style={{ fontSize: 10 }}
              modifiers={[padding(3, 0, 0, 3)]}
            >
              {`${text.left}${paceArrow(line.window.accounts ?? [])}`}
            </Text>
          </Row>
        </Column>
        <Spacer modifiers={[width(8)]} />
        {bar(line, contentWidth - labelWidth - 8, rowBarHeight, true)}
      </Row>
    );
  };

  return (
    // The native SubscriptionUsageProvider (via withAndroidWidgetDeepLink.cjs) binds this root
    // Button to a BAL-compliant Activity actionStartActivity PendingIntent so cold-start taps open Usage.
    <Button
      colors={{ containerColor: colors.surface }}
      modifiers={[fillMaxSize(), cornerRadius(24)]}
      onClick={() => {}}
    >
      <Column modifiers={[fillMaxSize(), paddingAll(pad)]}>
        <Column verticalAlignment="center" modifiers={[fillMaxWidth(), height(contentHeight)]}>
          {shown.map(row)}
          {hidden > 0 ? (
            <Text color={colors.muted} maxLines={1} style={{ fontSize: 10 }}>
              {/* oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text */}
              {text.moreInApp[String(hidden)] ?? `${hidden} more in Muteki`}
            </Text>
          ) : null}
        </Column>
        <Row verticalAlignment="center" modifiers={[fillMaxWidth(), height(footer)]}>
          <Text color={colors.muted} maxLines={1} style={{ fontSize: 10 }}>
            {props.checkedAt
              ? text.asOf.replace(
                  "{time}",
                  new Date(props.checkedAt).toLocaleString(undefined, {
                    hour: "numeric",
                    minute: "2-digit",
                    month: "short",
                    day: "numeric",
                  }),
                )
              : text.tapToConnect}
          </Text>
          {hasStaleReading ? (
            <Box modifiers={[padding(6, 0, 0, 0)]}>
              <Box
                modifiers={[
                  background(colors.staleContainer),
                  cornerRadius(8),
                  padding(5, 1, 5, 1),
                ]}
              >
                <Text
                  color={colors.onStaleContainer}
                  maxLines={1}
                  style={{ fontSize: 9, fontWeight: "bold" }}
                >
                  {"↻"}
                </Text>
              </Box>
            </Box>
          ) : null}
        </Row>
      </Column>
    </Button>
  );
}

export default createWidget("SubscriptionUsage", SubscriptionUsage);
