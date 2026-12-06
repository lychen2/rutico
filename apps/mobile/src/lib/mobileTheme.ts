import {
  DEFAULT_MOBILE_THEME_ID,
  MOBILE_THEME_OPTIONS as SHARED_MOBILE_THEME_OPTIONS,
  themeColorWithAlpha,
  type MobileThemeAppearance,
} from "@t3tools/shared/mobileTheme";

// The theme derivation is shared with apps/mobile-nitro.
export * from "@t3tools/shared/mobileTheme";

export const MOBILE_THEME_OPTIONS = SHARED_MOBILE_THEME_OPTIONS.map((option) =>
  option.id === DEFAULT_MOBILE_THEME_ID
    ? // oxlint-disable-next-line t3code/no-untranslated-copy -- product theme name
      { ...option, label: "Rutico" }
    : option,
);

export const GLASS_BLUR_VEIL_ALPHA = {
  dark: 0.48,
  light: 0.56,
} as const;

export const GLASS_FALLBACK_VEIL_ALPHA = {
  dark: 0.76,
  light: 0.82,
} as const;

/** Lowers the veil alpha over native iOS BlurView so underlying content genuinely blurs through. */
export function resolveGlassBackdropTintColor(
  color: string,
  appearance: MobileThemeAppearance,
  supportsBlur: boolean,
): string {
  const alpha = supportsBlur
    ? GLASS_BLUR_VEIL_ALPHA[appearance]
    : GLASS_FALLBACK_VEIL_ALPHA[appearance];
  return themeColorWithAlpha(color, alpha);
}
