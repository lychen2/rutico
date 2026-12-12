import { Image } from "expo-image";
import { use, useEffect, useId } from "react";
import { Animated, StyleSheet, useAnimatedValue, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";

import { useAppearancePreferences } from "../features/settings/appearance/AppearancePreferencesProvider";
import { useAppActive, useReduceMotionEnabled } from "../lib/appState";
import { startNativePulseLoop } from "../lib/mobileMotion";
import { DEFAULT_MOBILE_THEME_ID } from "../lib/mobileTheme";
import { NativeWorkspaceTabActivityContext } from "../native/v5-workspace-context";

const MOBILE_HERO_SOURCE = require("../../assets/rutico-hero-mobile.webp");

export type RuticoBackdropVariant = "hero" | "canvas" | "drawer" | "header";

const IMAGE_OPACITY: Readonly<Record<RuticoBackdropVariant, { light: number; dark: number }>> = {
  hero: { light: 0.9, dark: 0.52 },
  canvas: { light: 0.78, dark: 0.38 },
  drawer: { light: 0.68, dark: 0.34 },
  header: { light: 0.56, dark: 0.3 },
};

const SCRIM_STOPS: Readonly<
  Record<
    RuticoBackdropVariant,
    {
      readonly light: readonly [number, number, number];
      readonly dark: readonly [number, number, number];
    }
  >
> = {
  hero: { light: [0.48, 0.24, 0.06], dark: [0.62, 0.36, 0.16] },
  canvas: { light: [0.72, 0.44, 0.14], dark: [0.82, 0.58, 0.32] },
  drawer: { light: [0.58, 0.36, 0.18], dark: [0.8, 0.58, 0.38] },
  header: { light: [0.56, 0.38, 0.24], dark: [0.72, 0.54, 0.34] },
};

export function RuticoMobileBackdrop(
  props: {
    readonly variant?: RuticoBackdropVariant;
    readonly active?: boolean;
  } = {},
) {
  const { themeAppearance, themeId, themeVariables } = useAppearancePreferences();
  const appActive = useAppActive();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const variant = props.variant ?? "hero";
  const isActive = (props.active ?? true) && tabActive;
  const isDark = themeAppearance === "dark";
  const isDefaultTheme = themeId === DEFAULT_MOBILE_THEME_ID;
  const reducedMotion = useReduceMotionEnabled();
  const shouldAnimate = isActive && appActive && variant !== "header" && !reducedMotion;
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const scrimGradientId = `rutico-scrim-${safeId}`;
  const auroraGradientId = `rutico-aurora-${safeId}`;

  const drift = useAnimatedValue(0, { useNativeDriver: true });

  // Uses RN Animated (useNativeDriver: true) to stay safe with DISABLE_COMMIT_PAUSING_MECHANISM.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives continuous ambient floating animation on the backdrop only while tab is active, visible, and foregrounded
  useEffect(() => {
    if (!shouldAnimate) {
      drift.setValue(0);
      return;
    }
    return startNativePulseLoop(drift, {
      active: shouldAnimate,
      minValue: 0,
      maxValue: 1,
      duration: 9200,
      mode: "breathe",
    });
  }, [drift, shouldAnimate]);

  const imageMotionStyle =
    variant === "header"
      ? { transform: [{ scale: 1.02 }] }
      : {
          transform: [
            { scale: drift.interpolate({ inputRange: [0, 1], outputRange: [1.03, 1.068] }) },
            { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) },
            { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) },
          ],
        };

  const auroraMinOpacity = isDefaultTheme ? 0.14 : 0.08;
  const auroraMaxOpacity = isDefaultTheme ? 0.28 : 0.16;
  const auroraStyle = {
    opacity:
      variant === "header"
        ? auroraMinOpacity
        : drift.interpolate({
            inputRange: [0, 1],
            outputRange: [auroraMinOpacity, auroraMaxOpacity],
          }),
  };

  const imageOpacity = isDark ? IMAGE_OPACITY[variant].dark : IMAGE_OPACITY[variant].light;
  const stops = isDark ? SCRIM_STOPS[variant].dark : SCRIM_STOPS[variant].light;
  const scrimHex = isDefaultTheme
    ? isDark
      ? "#141022"
      : "#FAF5FF"
    : themeVariables["--color-screen"];
  const auroraPrimary = isDefaultTheme
    ? isDark
      ? "#C77DFF"
      : "#EE93B2"
    : themeVariables["--color-primary"];
  const auroraSecondary = isDefaultTheme ? "#B7A3F5" : themeVariables["--color-focus"];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} className="overflow-hidden">
      <Animated.View style={[StyleSheet.absoluteFill, imageMotionStyle]}>
        <Image
          source={MOBILE_HERO_SOURCE}
          contentFit="cover"
          contentPosition={variant === "header" ? "right center" : "bottom center"}
          accessibilityIgnoresInvertColors
          style={[StyleSheet.absoluteFill, { opacity: imageOpacity }]}
        />
      </Animated.View>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id={scrimGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor={scrimHex} stopOpacity={stops[0]} />
            <Stop offset="48%" stopColor={scrimHex} stopOpacity={stops[1]} />
            <Stop offset="100%" stopColor={scrimHex} stopOpacity={stops[2]} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${scrimGradientId})`} />
      </Svg>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, auroraStyle]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={StyleSheet.absoluteFill}
        >
          <Defs>
            <RadialGradient id={auroraGradientId} cx="82%" cy="22%" r="60%">
              <Stop offset="0%" stopColor={auroraPrimary} stopOpacity="0.65" />
              <Stop offset="55%" stopColor={auroraSecondary} stopOpacity="0.24" />
              <Stop offset="100%" stopColor={auroraSecondary} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${auroraGradientId})`} />
        </Svg>
      </Animated.View>
    </View>
  );
}
