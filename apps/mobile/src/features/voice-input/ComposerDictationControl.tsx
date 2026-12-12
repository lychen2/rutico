import type { VoiceInputErrorCode, VoiceInputState } from "@t3tools/client-runtime/voice-input";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { memo, use, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Linking,
  Platform,
  Pressable,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { ComposerSurface } from "../../components/ComposerSurface";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { cn } from "../../lib/cn";
import { SPRING_EFFECTS_FAST } from "../../lib/mobileMotion";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { VOICE_WAVEFORM_SAMPLE_COUNT } from "./voiceInputMetering";
import { voiceInputAtom } from "./VoiceInputProvider";

const WAVEFORM_BAR_HEIGHT = 32;
const WAVEFORM_MIN_BAR_HEIGHT = 2;
const WAVEFORM_BAR_SPACING = 5;
const WAVEFORM_TIMING = {
  duration: 100,
  easing: Easing.out(Easing.quad),
  reduceMotion: ReduceMotion.System,
} as const;

const WaveformBar = memo(function WaveformBar(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
  readonly sampleIndex: number;
  readonly height?: number;
  readonly weight?: number;
  readonly reducedMotion?: boolean;
}) {
  const { audioLevels, sampleIndex, reducedMotion = false } = props;
  const height = props.height ?? WAVEFORM_BAR_HEIGHT;
  const weight = props.weight ?? 1;
  const animatedStyle = useAnimatedStyle(() => {
    const levels = audioLevels.get();
    const rawLevel = levels[sampleIndex] ?? 0;
    const level = Math.max(0, Math.min(1, rawLevel * weight));
    const targetScale =
      (WAVEFORM_MIN_BAR_HEIGHT + level * (height - WAVEFORM_MIN_BAR_HEIGHT)) / height;
    if (reducedMotion) {
      return {
        opacity: 0.35 + level * 0.65,
        transform: [{ scaleY: Math.max(0.28, targetScale) }],
      };
    }
    return {
      opacity: withTiming(0.24 + level * 0.76, WAVEFORM_TIMING),
      transform: [
        {
          scaleY:
            Platform.OS === "android"
              ? withSpring(targetScale, SPRING_EFFECTS_FAST)
              : withTiming(targetScale, WAVEFORM_TIMING),
        },
      ],
    };
  });

  return (
    <Animated.View
      className="w-0.5 rounded-full bg-foreground"
      style={[{ height }, animatedStyle]}
    />
  );
});

const REACTIVE_SPRING_BARS = [
  { id: "spectrum-0", weight: 0.68, offset: 0 },
  { id: "spectrum-1", weight: 0.9, offset: 1 },
  { id: "spectrum-2", weight: 1.0, offset: 2 },
  { id: "spectrum-3", weight: 0.9, offset: 3 },
  { id: "spectrum-4", weight: 0.68, offset: 4 },
] as const;
const REACTIVE_SPRING_BAR_HEIGHT = 18;

/**
 * 5-bar real-time dB spring spectrum driven directly from the audioLevels SharedValue
 * with zero React re-renders; degrades cleanly to static level indicators under ReduceMotion.
 */
export const ReactiveSpringWaveform = memo(function ReactiveSpringWaveform(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
  readonly height?: number;
  readonly barClassName?: string;
}) {
  const reducedMotion = useReducedMotion();
  const height = props.height ?? REACTIVE_SPRING_BAR_HEIGHT;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="flex-row items-center gap-[3px]"
      style={{ height }}
    >
      {REACTIVE_SPRING_BARS.map((bar) => (
        <ReactiveSpectrumBar
          key={bar.id}
          audioLevels={props.audioLevels}
          sampleIndex={Math.max(0, VOICE_WAVEFORM_SAMPLE_COUNT - 5 + bar.offset)}
          height={height}
          weight={bar.weight}
          reducedMotion={reducedMotion}
          barClassName={props.barClassName}
        />
      ))}
    </View>
  );
});

const ReactiveSpectrumBar = memo(function ReactiveSpectrumBar(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
  readonly sampleIndex: number;
  readonly height: number;
  readonly weight: number;
  readonly reducedMotion: boolean;
  readonly barClassName?: string;
}) {
  const { audioLevels, sampleIndex, height, weight, reducedMotion } = props;
  const animatedStyle = useAnimatedStyle(() => {
    const levels = audioLevels.get();
    const rawLevel = levels[sampleIndex] ?? 0;
    const weighted = Math.max(0, Math.min(1, rawLevel * weight));
    const minFraction = 0.22;
    const targetScale = minFraction + weighted * (1 - minFraction);
    if (reducedMotion) {
      return {
        opacity: 0.4 + weighted * 0.6,
        transform: [{ scaleY: Math.max(0.32, Math.round(targetScale * 4) / 4) }],
      };
    }
    return {
      opacity: withSpring(0.35 + weighted * 0.65, SPRING_EFFECTS_FAST),
      transform: [{ scaleY: withSpring(targetScale, SPRING_EFFECTS_FAST) }],
    };
  });

  return (
    <Animated.View
      className={cn("w-[3px] rounded-full bg-primary", props.barClassName)}
      style={[{ height }, animatedStyle]}
    />
  );
});

const COMPACT_WAVEFORM_BAR_COUNT = 8;
const COMPACT_WAVEFORM_BAR_HEIGHT = 14;

export const CompactVoiceWaveform = memo(function CompactVoiceWaveform(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
}) {
  const reducedMotion = useReducedMotion();
  if (Platform.OS === "android") {
    return <ReactiveSpringWaveform audioLevels={props.audioLevels} height={14} />;
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="flex-row items-center gap-0.5"
      style={{ height: COMPACT_WAVEFORM_BAR_HEIGHT }}
    >
      {Array.from({ length: COMPACT_WAVEFORM_BAR_COUNT }, (_, index) => (
        <WaveformBar
          key={index}
          audioLevels={props.audioLevels}
          height={COMPACT_WAVEFORM_BAR_HEIGHT}
          sampleIndex={VOICE_WAVEFORM_SAMPLE_COUNT - COMPACT_WAVEFORM_BAR_COUNT + index}
          reducedMotion={reducedMotion}
        />
      ))}
    </View>
  );
});

export const VoiceWaveform = memo(function VoiceWaveform(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
  readonly height?: number;
}) {
  const height = Math.max(
    WAVEFORM_MIN_BAR_HEIGHT,
    Math.min(WAVEFORM_BAR_HEIGHT, props.height ?? WAVEFORM_BAR_HEIGHT),
  );
  const [barCount, setBarCount] = useState(0);
  const handleLayout = (event: LayoutChangeEvent) => {
    setBarCount(
      Math.max(
        1,
        Math.min(
          VOICE_WAVEFORM_SAMPLE_COUNT,
          Math.floor(event.nativeEvent.layout.width / WAVEFORM_BAR_SPACING),
        ),
      ),
    );
  };

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="min-w-0 flex-1 flex-row items-center justify-between overflow-hidden"
      style={{ height }}
      onLayout={handleLayout}
    >
      {Array.from({ length: barCount }, (_, index) => (
        <WaveformBar
          key={index}
          audioLevels={props.audioLevels}
          height={height}
          sampleIndex={VOICE_WAVEFORM_SAMPLE_COUNT - barCount + index}
        />
      ))}
    </View>
  );
});

const DICTATION_ERROR_ENTERING = FadeIn.duration(160).reduceMotion(ReduceMotion.System);
const DICTATION_ERROR_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);
const LEVEL_PILL_WIDTH = 160;
const LEVEL_PILL_BAR_HEIGHT = 20;

/** The level for a draft that already had text when dictation began, floated above the composer. */
export function ComposerDictationLevelPill(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
}) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="items-center"
    >
      <ComposerSurface
        animateLayout={false}
        style={{ borderRadius: 18, borderCurve: "circular", paddingHorizontal: 12 }}
      >
        <View className="h-9 flex-row items-center" style={{ width: LEVEL_PILL_WIDTH }}>
          <VoiceWaveform audioLevels={props.audioLevels} height={LEVEL_PILL_BAR_HEIGHT} />
        </View>
      </ComposerSurface>
    </View>
  );
}

function VoiceActionButton(props: {
  readonly size?: "regular" | "large";
  readonly accessibilityLabel: string;
  readonly disabled?: boolean;
  readonly icon: AppSymbolName;
  readonly loading?: boolean;
  readonly onPress: () => void;
  readonly onCancel?: (() => void) | undefined;
}) {
  const { scale } = useAndroidControlSizing();
  const gt = useGT();
  const loading = props.loading === true;
  const touchIcon = useRef<AppSymbolName | null>(null);
  const iconSize = Math.round((props.size === "large" ? 24 : 20) * scale);

  return (
    <Pressable
      accessibilityLabel={props.accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ busy: props.loading, disabled: props.disabled && !loading }}
      className={cn(
        "size-[44px] shrink-0 items-center justify-center",
        !props.disabled && "active:opacity-70",
      )}
      accessibilityActions={
        props.onCancel ? [{ name: "cancel", label: gt`Cancel dictation` }] : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "cancel") props.onCancel?.();
      }}
      onLongPress={props.onCancel}
      disabled={props.disabled && !loading}
      onTouchStart={() => {
        touchIcon.current = props.disabled ? null : props.icon;
      }}
      onPress={(event) => {
        // Keep the native button focused, but never let a cancelled Stop gesture start the mic.
        if (typeof event.nativeEvent.identifier === "number" && touchIcon.current !== props.icon)
          return;
        if (!props.disabled) props.onPress();
      }}
      style={{ opacity: props.disabled && !props.loading ? 0.4 : 1 }}
    >
      {props.loading ? (
        <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
      ) : (
        <SymbolView
          name={props.icon}
          size={iconSize}
          tintColorClassName="accent-icon"
          type="monochrome"
        />
      )}
    </Pressable>
  );
}

/**
 * What a failed dictation has to say. Silence is not a failure: it is a quiet note that clears
 * itself. `floating` gives the row its own surface for use above the composer, so it adds no height.
 */
export function ComposerDictationError(props: {
  readonly error: string | null;
  readonly code?: VoiceInputErrorCode | undefined;
  readonly floating?: boolean;
  readonly onDismiss: () => void;
}) {
  const gt = useGT();
  const heardNothing = props.error !== null && props.code === "no-speech";
  const { session } = useAtomValue(voiceInputAtom);
  const note = heardNothing ? props.error : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- notify the session and VoiceOver when the note first becomes visible
  useEffect(() => {
    if (note === null || !session.showSilenceNote()) return;
    // Live regions reach TalkBack; VoiceOver needs an explicit announcement.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(note);
  }, [note, session]);
  if (!props.error) return null;
  return (
    <Animated.View
      entering={DICTATION_ERROR_ENTERING}
      exiting={DICTATION_ERROR_EXITING}
      className={cn(
        "min-w-0 flex-row items-center gap-2 px-4 py-3",
        props.floating && "rounded-3xl border border-border bg-card",
      )}
    >
      <Text
        accessibilityLiveRegion="polite"
        accessibilityRole={heardNothing ? undefined : "alert"}
        className={cn(
          "min-w-0 flex-1 text-sm",
          heardNothing ? "text-foreground-muted" : "text-danger-foreground",
        )}
      >
        {props.error}
      </Text>
      {heardNothing ? null : (
        <Pressable
          accessibilityLabel={gt`Dismiss voice input error`}
          accessibilityRole="button"
          className="size-7 items-center justify-center active:opacity-70"
          hitSlop={8}
          onPress={props.onDismiss}
        >
          <SymbolView
            name="xmark"
            size={12}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
        </Pressable>
      )}
    </Animated.View>
  );
}

/**
 * Single-slot dictation button: mic when idle or errored, stop while recording,
 * and a non-tappable spinner while preparing or finishing.
 */
export function ComposerDictationButton(props: {
  readonly size?: "regular" | "large";
  readonly state: VoiceInputState;
  readonly statusLabel: string | null;
  readonly isAvailable: boolean;
  readonly disabled?: boolean;
  readonly onStart: () => void;
  readonly onStop: () => void;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const phase = props.state.phase;
  if (!props.isAvailable) {
    if (phase !== "error" || props.state.errorCode === "no-speech") return null;
    const closeInspectorSheet = use(InspectorSheetContext);
    const openVoice = () => navigation.navigate("SettingsVoice");
    return (
      <VoiceActionButton
        size={props.size}
        accessibilityLabel={gt`Voice`}
        icon="gearshape"
        onPress={closeInspectorSheet ? () => closeInspectorSheet(openVoice) : openVoice}
      />
    );
  }

  const openSettings = phase === "error" && props.state.errorAction === "settings";
  const busy = phase === "preparing" || phase === "transcribing" || phase === "post-processing";
  const recording = phase === "recording";

  return (
    <VoiceActionButton
      size={props.size}
      accessibilityLabel={
        busy
          ? (props.statusLabel ?? gt`Preparing voice input`)
          : recording
            ? gt`Stop voice input`
            : openSettings
              ? gt`Open microphone settings`
              : gt`Start dictation`
      }
      disabled={busy || (!recording && props.disabled)}
      icon={recording ? "stop.fill" : "mic"}
      loading={busy}
      onCancel={busy || recording ? props.onCancel : undefined}
      onPress={
        recording
          ? props.onStop
          : openSettings
            ? () => {
                props.onCancel();
                void Linking.openSettings();
              }
            : props.onStart
      }
    />
  );
}
