import * as Haptics from "expo-haptics";
import { useState } from "react";
import { I18nManager, Platform, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  withSpring,
} from "react-native-reanimated";

import { cn } from "../../lib/cn";
import { segmentedControlColors } from "./segmentedControlColors";
import { AppText } from "./AppText";
import { useControlTheme } from "./useControlTheme";
import type { SegmentedControlProps } from "./SegmentedControl.types";

export type { SegmentedControlProps } from "./SegmentedControl.types";

const THUMB_SPRING_CONFIG = {
  damping: 32,
  stiffness: 360,
  mass: 0.7,
  reduceMotion: ReduceMotion.System,
} as const;

function computeSegmentWidths(
  innerWidth: number,
  optionCount: number,
  measuredWidths: ReadonlyArray<number> | null,
): number[] {
  if (optionCount === 0 || innerWidth <= 0) return [];
  const equalWidth = innerWidth / optionCount;
  if (!measuredWidths || measuredWidths.length !== optionCount) {
    return Array.from({ length: optionCount }, () => equalWidth);
  }
  const widest = Math.max(...measuredWidths);
  if (widest <= equalWidth) {
    return Array.from({ length: optionCount }, () => equalWidth);
  }
  const totalNatural = measuredWidths.reduce((sum, width) => sum + width, 0);
  if (totalNatural <= 0) {
    return Array.from({ length: optionCount }, () => equalWidth);
  }
  if (totalNatural <= innerWidth) {
    const slack = (innerWidth - totalNatural) / optionCount;
    return measuredWidths.map((width) => width + slack);
  }
  return measuredWidths.map((width) => (width / totalNatural) * innerWidth);
}

export function SegmentedControl<Value extends string | number>(
  props: SegmentedControlProps<Value>,
) {
  const { colorScheme, colors, themeId } = useControlTheme();
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const optionsKey = `${props.size ?? "default"}\0${props.options.map((option) => option.label).join("\0")}`;
  const [measured, setMeasured] = useState<{
    readonly key: string;
    readonly widths: Readonly<Record<number, number>>;
  }>({ key: optionsKey, widths: {} });
  const { width } = layout;
  const innerWidth = Math.max(0, width - 6);
  const reduceMotion = useReducedMotion();
  const selectedIndex = props.options.findIndex((option) => option.value === props.selected);
  const activeWidths = measured.key === optionsKey ? measured.widths : {};
  const allMeasured =
    props.options.length > 0 &&
    props.options.every((_, index) => typeof activeWidths[index] === "number");
  const segmentWidths = computeSegmentWidths(
    innerWidth,
    props.options.length,
    allMeasured ? props.options.map((_, index) => activeWidths[index]!) : null,
  );
  const segmentOffsets: number[] = [];
  let runningOffset = 0;
  for (const segmentWidth of segmentWidths) {
    segmentOffsets.push(runningOffset);
    runningOffset += segmentWidth;
  }
  const direction = I18nManager.isRTL ? -1 : 1;
  // The index animates, not the offset, so a resize moves the selection without sliding it.
  const selectedPosition = useDerivedValue(() =>
    reduceMotion ? selectedIndex : withSpring(selectedIndex, THUMB_SPRING_CONFIG),
  );
  const selectionStyle = useAnimatedStyle(() => {
    const count = segmentWidths.length;
    if (count === 0) {
      return { width: 0, transform: [{ translateX: 0 }] };
    }
    const clamped = Math.max(0, Math.min(count - 1, selectedPosition.get()));
    const lower = Math.floor(clamped);
    const upper = Math.ceil(clamped);
    const progress = clamped - lower;
    const lowerOffset = segmentOffsets[lower] ?? 0;
    const upperOffset = segmentOffsets[upper] ?? lowerOffset;
    const lowerWidth = segmentWidths[lower] ?? 0;
    const upperWidth = segmentWidths[upper] ?? lowerWidth;
    return {
      width: lowerWidth + (upperWidth - lowerWidth) * progress,
      transform: [
        { translateX: (lowerOffset + (upperOffset - lowerOffset) * progress) * direction },
      ],
    };
  });
  const { trackColor, selectedColor, selectedTextColor, mutedColor } = segmentedControlColors(
    colors,
    colorScheme,
    props.variant,
    Platform.OS,
    themeId,
  );
  const minHeight = props.size === "compact" ? 32 : Platform.OS === "android" ? 40 : 36;
  const targetHitHeight = Platform.OS === "android" ? 48 : 44;
  // Reserve full 48dp/44pt height on the parent container so RN hit-testing never clips touch area.
  const verticalTouchPadding = Math.max(0, Math.ceil((targetHitHeight - minHeight) / 2));
  const thumbRimColor =
    colorScheme === "dark" ? "rgba(255, 255, 255, 0.09)" : "rgba(0, 0, 0, 0.06)";
  const thumbElevationStyle =
    Platform.OS === "android"
      ? { elevation: 1 }
      : {
          shadowColor: "#000000",
          shadowOpacity: colorScheme === "dark" ? 0.18 : 0.06,
          shadowRadius: 3,
          shadowOffset: { width: 0, height: 1 },
        };

  return (
    <View
      collapsable={false}
      className={props.className}
      style={{ minHeight: targetHitHeight, justifyContent: "center" }}
    >
      {/* Measure natural single-line widths off-flow so long labels borrow slack from short ones. */}
      <View
        key={optionsKey}
        aria-hidden
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        className="absolute flex-row opacity-0"
        style={{ width: 10_000 }}
      >
        {props.options.map((option, index) => (
          <View
            key={`${typeof option.value}:${option.value}`}
            className="px-2 py-1"
            onLayout={(event) => {
              const nextWidth = Math.ceil(event.nativeEvent.layout.width) + 2;
              setMeasured((current) => {
                const base = current.key === optionsKey ? current.widths : {};
                if (base[index] === nextWidth) return current;
                return { key: optionsKey, widths: { ...base, [index]: nextWidth } };
              });
            }}
          >
            <AppText textRole="footnote" className="font-t3-bold" numberOfLines={1}>
              {option.label}
            </AppText>
          </View>
        ))}
      </View>
      <View
        onLayout={(event) => setLayout(event.nativeEvent.layout)}
        className="relative flex-row px-[3px]"
        style={{ minHeight: targetHitHeight }}
      >
        <View
          pointerEvents="none"
          className="absolute inset-x-0 rounded-full"
          style={{
            top: verticalTouchPadding,
            bottom: verticalTouchPadding,
            minHeight,
            backgroundColor: trackColor,
          }}
        >
          {selectedIndex >= 0 && width > 0 ? (
            <Animated.View
              pointerEvents="none"
              className="absolute bottom-[3px] start-[3px] top-[3px] rounded-full"
              style={[
                {
                  backgroundColor: selectedColor,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: thumbRimColor,
                },
                thumbElevationStyle,
                selectionStyle,
              ]}
            />
          ) : null}
        </View>
        {props.options.map((option, index) => {
          const selected = option.value === props.selected;
          const segmentWidth = segmentWidths[index];
          return (
            <Pressable
              key={`${typeof option.value}:${option.value}`}
              accessibilityRole={props.role ?? "button"}
              accessibilityLabel={option.accessibilityLabel ?? option.label}
              accessibilityState={{ selected }}
              onPress={() => {
                if (!selected) {
                  void Haptics.selectionAsync().catch(() => undefined);
                }
                props.onSelect(option.value);
              }}
              className={cn(
                segmentWidth === undefined && "flex-1",
                "items-center justify-center rounded-full px-2 active:opacity-70",
              )}
              style={{
                minHeight: targetHitHeight,
                paddingVertical: verticalTouchPadding + 4,
                ...(segmentWidth !== undefined ? { width: segmentWidth } : undefined),
              }}
            >
              <AppText
                textRole="footnote"
                className={cn("text-center", selected ? "font-t3-bold" : "font-t3-medium")}
                style={{
                  color: selected ? selectedTextColor : mutedColor,
                }}
              >
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
