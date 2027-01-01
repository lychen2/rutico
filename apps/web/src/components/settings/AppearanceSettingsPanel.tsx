import type { CSSProperties } from "react";
import { useState, useSyncExternalStore } from "react";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE,
  DEFAULT_UNIFIED_SETTINGS,
  type ChatWidth,
  type HtmlPreviewWidth,
  type EffortDisplay,
  type EnvironmentIdentificationMode,
  MAX_APPEARANCE_CONTRAST,
  MAX_GLASS_OPACITY,
  MAX_PANEL_ANIMATION_DURATION_MS,
  MIN_APPEARANCE_CONTRAST,
  MIN_GLASS_OPACITY,
  MIN_PANEL_ANIMATION_DURATION_MS,
} from "@t3tools/contracts/settings";
import {
  resolveSidebarStageBackdropVariant,
  type SidebarStageBackdropVariant,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { useCustomThemes } from "../../hooks/useCustomThemes";
import {
  DEFAULT_BACKDROP_PRESET,
  type BackdropPreset,
  useBackdropPreset,
} from "../../hooks/useBackdropPreset";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useTheme } from "../../hooks/useTheme";
import { MUTEKI_PET_ENABLED_KEY } from "../workdesk/mutekiPetLogic";
import { isElectron } from "~/env";
import { cn } from "../../lib/utils";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { ThemeLibrary } from "./ThemeSettings";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { AdvancedSettings } from "./AdvancedSettings";
import { PanelAnimationsPreview } from "./PanelAnimationsPreview";
import { TypographySection } from "./TypographySettings";
import { ThreadDetailsItemsRow } from "./ThreadDetailsItemsRow";
import { SidebarRowLayoutRow } from "./SidebarRowLayoutRow";

const ENVIRONMENT_IDENTIFICATION_LABELS: Record<EnvironmentIdentificationMode, string> = {
  artwork: msg("Artwork"),
  "nightly-artwork": msg("Nightly artwork"),
  "dev-artwork": msg("Dev artwork"),
  pill: msg("Version pill"),
  none: msg("None"),
};

// The default "artwork" follows the running channel, so it is labeled as that channel's art,
// or as "None" on Latest. The other channel's art is offered as a fixed choice.
function environmentIdentificationOptions(
  stageVariant: SidebarStageBackdropVariant | null,
): ReadonlyArray<readonly [EnvironmentIdentificationMode, string]> {
  if (stageVariant === "dev") {
    return [
      ["artwork", msg("Dev artwork")],
      ["nightly-artwork", msg("Nightly artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  if (stageVariant === "nightly") {
    return [
      ["artwork", msg("Nightly artwork")],
      ["dev-artwork", msg("Dev artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  return [
    ["artwork", msg("None")],
    ["nightly-artwork", msg("Nightly artwork")],
    ["dev-artwork", msg("Dev artwork")],
  ];
}

const CHAT_WIDTH_LABELS: Record<ChatWidth, string | Msg> = {
  comfortable: msg("Comfortable"),
  wide: msg("Wide"),
  full: msg({ context: "chat width" })`Full`,
};

const HTML_PREVIEW_WIDTH_LABELS: Record<HtmlPreviewWidth, string | Msg> = {
  chat: msg({ context: "HTML preview width" })`Match chat`,
  wide: CHAT_WIDTH_LABELS.wide,
  full: CHAT_WIDTH_LABELS.full,
};

const EFFORT_DISPLAY_LABELS: Record<EffortDisplay, string | Msg> = {
  label: msg({ context: "show effort as a word" })`Word`,
  bars: msg({ context: "show effort as bars" })`Bars`,
};

const BACKDROP_PRESET_LABELS: Record<BackdropPreset, string | Msg> = {
  muteki: msg("Muteki Twilight"),
  classic: msg("Classic artwork"),
};

const WINDOW_GLASS_PREFERENCE_KEY = "muteki:window-glass:v1";

function useMediaQueryMatch(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => undefined;
      }
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () =>
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia(query).matches
        : false,
    () => false,
  );
}

type DesktopWindowGlassBridge = {
  readonly setWindowGlass?: (enabled: boolean) => Promise<boolean>;
};

export function AppearanceSettingsPanel() {
  const searchableSetting = useSearchableSetting();
  const {
    appearanceMode,
    refreshTheme,
    resolvedTheme,
    setAppearanceMode,
    setTheme,
    setThemeHalf,
    theme,
    themeHalves,
  } = useTheme();
  const gt = useGT();
  const m = useMessages();
  const customThemes = useCustomThemes();
  const [backdropPreset, setBackdropPreset] = useBackdropPreset();
  const [windowGlassEnabled, setWindowGlassEnabled] = useLocalStorage(
    WINDOW_GLASS_PREFERENCE_KEY,
    true,
    Schema.Boolean,
  );
  const [mutekiPetEnabled, setMutekiPetEnabled] = useLocalStorage(
    MUTEKI_PET_ENABLED_KEY,
    true,
    Schema.Boolean,
  );
  const reducedTransparency = useMediaQueryMatch("(prefers-reduced-transparency: reduce)");
  const highContrast = useMediaQueryMatch("(prefers-contrast: more)");
  const desktopPlatform =
    typeof window !== "undefined" ? window.desktopBridge?.getClientPlatform?.() : undefined;
  const glassEffectAvailable =
    isElectron && (desktopPlatform === "darwin" || desktopPlatform === "win32");
  const glassEffectBlocked = reducedTransparency || highContrast;
  const [isImportThemeOpen, setIsImportThemeOpen] = useState(false);
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const environmentStageLabel = useEnvironmentStageLabel();
  const environmentStageVariant = resolveSidebarStageBackdropVariant(environmentStageLabel);
  const environmentIdentificationOptionList =
    environmentIdentificationOptions(environmentStageVariant);
  const environmentIdentificationLabel = m(
    environmentIdentificationOptionList.find(
      ([value]) => value === settings.environmentIdentificationMode,
    )?.[1] ?? ENVIRONMENT_IDENTIFICATION_LABELS[settings.environmentIdentificationMode],
  );
  const effectiveEnvironmentIdentificationMode = useEnvironmentIdentificationMode();
  const themeHidesEnvironmentArtwork =
    effectiveEnvironmentIdentificationMode === "pill" &&
    resolveSidebarStageBackdropVariant(
      environmentStageLabel,
      settings.environmentIdentificationMode,
    ) !== null;
  const environmentIdentificationDescription = themeHidesEnvironmentArtwork
    ? environmentStageVariant
      ? gt`Only built-in themes show artwork, so this theme shows the version pill.`
      : gt`Only built-in themes show artwork.`
    : environmentStageVariant
      ? gt`Choose how Dev and Nightly environments are identified.`
      : gt`Show Dev or Nightly artwork in the sidebar header.`;
  const sliderTrackPosition = (ratio: number) => `calc(${ratio * 100}% + ${0.5 - ratio}rem)`;
  const glassOpacityRatio =
    (settings.glassOpacity - MIN_GLASS_OPACITY) / (MAX_GLASS_OPACITY - MIN_GLASS_OPACITY);
  const defaultGlassOpacityRatio =
    (DEFAULT_UNIFIED_SETTINGS.glassOpacity - MIN_GLASS_OPACITY) /
    (MAX_GLASS_OPACITY - MIN_GLASS_OPACITY);
  const glassOpacityCustomized = settings.glassOpacity !== DEFAULT_UNIFIED_SETTINGS.glassOpacity;
  const glassOpacitySliderStyle = {
    "--settings-slider-progress": `${glassOpacityRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - glassOpacityRatio}rem`,
  } as CSSProperties;
  const appearanceContrastRatio =
    (settings.appearanceContrast - MIN_APPEARANCE_CONTRAST) /
    (MAX_APPEARANCE_CONTRAST - MIN_APPEARANCE_CONTRAST);
  const defaultAppearanceContrastRatio =
    (DEFAULT_UNIFIED_SETTINGS.appearanceContrast - MIN_APPEARANCE_CONTRAST) /
    (MAX_APPEARANCE_CONTRAST - MIN_APPEARANCE_CONTRAST);
  const appearanceContrastCustomized =
    settings.appearanceContrast !== DEFAULT_UNIFIED_SETTINGS.appearanceContrast;
  const appearanceContrastSliderStyle = {
    "--settings-slider-progress": `${appearanceContrastRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - appearanceContrastRatio}rem`,
  } as CSSProperties;
  const panelAnimationDurationRatio =
    (settings.panelAnimationDurationMs - MIN_PANEL_ANIMATION_DURATION_MS) /
    (MAX_PANEL_ANIMATION_DURATION_MS - MIN_PANEL_ANIMATION_DURATION_MS);
  const panelAnimationDurationSliderStyle = {
    "--settings-slider-progress": `${panelAnimationDurationRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - panelAnimationDurationRatio}rem`,
  } as CSSProperties;

  return (
    <SettingsPageContainer>
      <SettingsSection id="appearance" title={gt`Colors & themes`} variant="plain" hideTitle>
        <div id={searchableSetting("theme").id}>
          <ThemeLibrary
            appearanceMode={appearanceMode}
            customThemes={customThemes}
            initialAppearance={resolvedTheme}
            refreshTheme={refreshTheme}
            isImportOpen={isImportThemeOpen}
            setAppearanceMode={setAppearanceMode}
            setTheme={setTheme}
            setThemeHalf={setThemeHalf}
            theme={theme}
            themeHalves={themeHalves}
            onImportOpenChange={setIsImportThemeOpen}
          />
        </div>
      </SettingsSection>

      <SettingsSection id="appearance-interface" title={gt`Interface`}>
        <SettingsRow
          {...searchableSetting("setting-appearance-contrast")}
          description={gt`Adjust the contrast of colors and borders across the interface.`}
          resetAction={
            settings.appearanceContrast !== DEFAULT_UNIFIED_SETTINGS.appearanceContrast ? (
              <SettingResetButton
                ariaLabel={gt`Reset contrast to default`}
                onClick={() =>
                  updateSettings({
                    appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className={cn(
                  "min-w-12 select-none rounded-md px-2 py-1 text-center font-mono text-xs font-medium tabular-nums transition-colors duration-150 ease-out motion-reduce:transition-none",
                  appearanceContrastCustomized
                    ? "cursor-pointer bg-primary/10 text-primary ring-1 ring-inset ring-primary/20"
                    : "bg-muted text-foreground",
                )}
                htmlFor="appearance-contrast"
                onDoubleClick={
                  appearanceContrastCustomized
                    ? () =>
                        updateSettings({
                          appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
                        })
                    : undefined
                }
              >
                {settings.appearanceContrast}%
              </output>
              <div className="relative flex min-w-0 flex-1 items-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 h-1 w-px -translate-x-1/2 rounded-full bg-muted-foreground/45"
                  style={{ left: sliderTrackPosition(defaultAppearanceContrastRatio) }}
                />
                <input
                  aria-label={gt`Contrast`}
                  className="settings-slider min-w-0 flex-1"
                  id="appearance-contrast"
                  max={MAX_APPEARANCE_CONTRAST}
                  min={MIN_APPEARANCE_CONTRAST}
                  onChange={(event) => {
                    const appearanceContrast = Number(event.currentTarget.value);
                    if (
                      Number.isInteger(appearanceContrast) &&
                      appearanceContrast >= MIN_APPEARANCE_CONTRAST &&
                      appearanceContrast <= MAX_APPEARANCE_CONTRAST
                    ) {
                      updateSettings({ appearanceContrast });
                    }
                  }}
                  onDoubleClick={
                    appearanceContrastCustomized
                      ? () =>
                          updateSettings({
                            appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
                          })
                      : undefined
                  }
                  step={5}
                  style={appearanceContrastSliderStyle}
                  type="range"
                  value={settings.appearanceContrast}
                />
              </div>
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-glass-opacity")}
          description={gt`Higher values make menus, dialogs, and the composer more solid.`}
          resetAction={
            glassOpacityCustomized ? (
              <SettingResetButton
                ariaLabel={gt`Reset glass opacity to default`}
                onClick={() =>
                  updateSettings({ glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className={cn(
                  "min-w-12 select-none rounded-md px-2 py-1 text-center font-mono text-xs font-medium tabular-nums transition-colors duration-150 ease-out motion-reduce:transition-none",
                  glassOpacityCustomized
                    ? "cursor-pointer bg-primary/10 text-primary ring-1 ring-inset ring-primary/20"
                    : "bg-muted text-foreground",
                )}
                htmlFor="glass-opacity"
                onDoubleClick={
                  glassOpacityCustomized
                    ? () => updateSettings({ glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity })
                    : undefined
                }
              >
                {settings.glassOpacity}%
              </output>
              <div className="relative flex min-w-0 flex-1 items-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 h-1 w-px -translate-x-1/2 rounded-full bg-muted-foreground/45"
                  style={{ left: sliderTrackPosition(defaultGlassOpacityRatio) }}
                />
                <input
                  aria-label={gt`Glass opacity`}
                  className="settings-slider min-w-0 flex-1"
                  id="glass-opacity"
                  max={MAX_GLASS_OPACITY}
                  min={MIN_GLASS_OPACITY}
                  onChange={(event) => {
                    const glassOpacity = Number(event.currentTarget.value);
                    if (
                      Number.isInteger(glassOpacity) &&
                      glassOpacity >= MIN_GLASS_OPACITY &&
                      glassOpacity <= MAX_GLASS_OPACITY
                    ) {
                      updateSettings({ glassOpacity });
                    }
                  }}
                  onDoubleClick={
                    glassOpacityCustomized
                      ? () =>
                          updateSettings({ glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity })
                      : undefined
                  }
                  step={5}
                  style={glassOpacitySliderStyle}
                  type="range"
                  value={settings.glassOpacity}
                />
              </div>
            </div>
          }
        />

        {glassEffectAvailable ? (
          <SettingsRow
            id="setting-glass-effect"
            devicePreference
            title={gt`Glass effect`}
            description={gt`Show native desktop vibrancy or Mica behind translucent window surfaces. Turns off when Reduce transparency or Increase contrast is enabled.`}
            control={
              <Switch
                aria-label={gt`Glass effect`}
                checked={windowGlassEnabled && !glassEffectBlocked}
                disabled={glassEffectBlocked}
                onCheckedChange={(enabled) => {
                  setWindowGlassEnabled(enabled);
                  const bridge = window.desktopBridge as DesktopWindowGlassBridge | undefined;
                  void bridge?.setWindowGlass?.(enabled).catch(() => undefined);
                }}
              />
            }
          />
        ) : null}

        <SettingsRow
          {...searchableSetting("setting-backdrop-artwork")}
          description={gt`Choose the hero backdrop artwork behind translucent surfaces.`}
          resetAction={
            backdropPreset !== DEFAULT_BACKDROP_PRESET ? (
              <SettingResetButton
                ariaLabel={gt`Reset background artwork to default`}
                onClick={() => setBackdropPreset(DEFAULT_BACKDROP_PRESET)}
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-44">
              <Select
                value={backdropPreset}
                onValueChange={(value) => {
                  if (value === "muteki" || value === "classic") {
                    setBackdropPreset(value);
                  }
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt`Background artwork`}
                >
                  <SelectValue>{m(BACKDROP_PRESET_LABELS[backdropPreset])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="muteki">{m(BACKDROP_PRESET_LABELS.muteki)}</SelectItem>
                  <SelectItem value="classic">{m(BACKDROP_PRESET_LABELS.classic)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-muteki-pet")}
          devicePreference
          description={gt`Show the interactive Muteki companion in the corner of the workspace.`}
          control={
            <Switch
              aria-label={gt`Muteki desktop pet`}
              checked={mutekiPetEnabled}
              onCheckedChange={setMutekiPetEnabled}
            />
          }
        />

        <SettingsRow
          {...searchableSetting("chat-width")}
          description={gt`Set how wide messages and the composer can grow on large screens.`}
          resetAction={
            settings.chatWidth !== DEFAULT_UNIFIED_SETTINGS.chatWidth ? (
              <SettingResetButton
                ariaLabel={gt`Reset chat width to default`}
                onClick={() => updateSettings({ chatWidth: DEFAULT_UNIFIED_SETTINGS.chatWidth })}
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.chatWidth}
                onValueChange={(value) => {
                  if (value === "comfortable" || value === "wide" || value === "full")
                    updateSettings({ chatWidth: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Chat width`}>
                  <SelectValue>{m(CHAT_WIDTH_LABELS[settings.chatWidth])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="comfortable">{gt`Comfortable (default)`}</SelectItem>
                  <SelectItem value="wide">{m(CHAT_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(CHAT_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("html-preview-width")}
          description={gt`Let HTML previews in a chat grow wider than its messages, which stay centered.`}
          resetAction={
            settings.htmlPreviewWidth !== DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth ? (
              <SettingResetButton
                ariaLabel={gt`Reset HTML preview width to default`}
                onClick={() =>
                  updateSettings({ htmlPreviewWidth: DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.htmlPreviewWidth}
                onValueChange={(value) => {
                  if (value === "chat" || value === "wide" || value === "full")
                    updateSettings({ htmlPreviewWidth: value });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt`HTML preview width`}
                >
                  <SelectValue>
                    {m(HTML_PREVIEW_WIDTH_LABELS[settings.htmlPreviewWidth])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="chat">{gt`Match chat (default)`}</SelectItem>
                  <SelectItem value="wide">{m(HTML_PREVIEW_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(HTML_PREVIEW_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <ThreadDetailsItemsRow />
        <SidebarRowLayoutRow />
        <SettingsRow
          {...searchableSetting("effort-display")}
          description={gt`Show reasoning effort in the composer as its name, such as High, or as bars.`}
          resetAction={
            settings.effortDisplay !== DEFAULT_UNIFIED_SETTINGS.effortDisplay ? (
              <SettingResetButton
                ariaLabel={gt`Reset effort display to default`}
                onClick={() =>
                  updateSettings({ effortDisplay: DEFAULT_UNIFIED_SETTINGS.effortDisplay })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.effortDisplay}
                onValueChange={(value) => {
                  if (value === "bars" || value === "label")
                    updateSettings({ effortDisplay: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Effort display`}>
                  <SelectValue>{m(EFFORT_DISPLAY_LABELS[settings.effortDisplay])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="label">{gt`Word (default)`}</SelectItem>
                  <SelectItem value="bars">{m(EFFORT_DISPLAY_LABELS.bars)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("math-rendering")}
          description={gt`Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.`}
          resetAction={
            settings.mathRenderingEnabled !== DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled ? (
              <SettingResetButton
                ariaLabel={gt`Reset math rendering to default`}
                onClick={() =>
                  updateSettings({
                    mathRenderingEnabled: DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.mathRenderingEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ mathRenderingEnabled: Boolean(checked) })
              }
              aria-label={gt`Render math`}
            />
          }
        />
        <AdvancedSettings
          targetIds={[
            searchableSetting("panel-animations").id,
            searchableSetting("environment-identification").id,
            searchableSetting("composer-context").id,
          ]}
        >
          <SettingsRow
            {...searchableSetting("panel-animations")}
            description={gt`Set how fast panels open and close.`}
            control={
              <div className="flex w-full items-center gap-3 sm:w-52">
                <output
                  className="min-w-16 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                  htmlFor="panel-animation-duration"
                >
                  {settings.panelAnimationDurationMs} ms
                </output>
                <input
                  aria-label={gt`Panel animation duration`}
                  className="settings-slider min-w-0 flex-1"
                  id="panel-animation-duration"
                  max={MAX_PANEL_ANIMATION_DURATION_MS}
                  min={MIN_PANEL_ANIMATION_DURATION_MS}
                  onChange={(event) => {
                    const panelAnimationDurationMs = Number(event.currentTarget.value);
                    if (
                      Number.isInteger(panelAnimationDurationMs) &&
                      panelAnimationDurationMs >= MIN_PANEL_ANIMATION_DURATION_MS &&
                      panelAnimationDurationMs <= MAX_PANEL_ANIMATION_DURATION_MS
                    ) {
                      updateSettings({ panelAnimationDurationMs });
                    }
                  }}
                  step={25}
                  style={panelAnimationDurationSliderStyle}
                  type="range"
                  value={settings.panelAnimationDurationMs}
                />
              </div>
            }
            resetAction={
              settings.panelAnimationDurationMs !==
              DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs ? (
                <SettingResetButton
                  ariaLabel={gt`Reset panel animations to default`}
                  onClick={() =>
                    updateSettings({
                      panelAnimationDurationMs: DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs,
                    })
                  }
                />
              ) : null
            }
          >
            <PanelAnimationsPreview durationMs={settings.panelAnimationDurationMs} />
          </SettingsRow>
          <SettingsRow
            {...searchableSetting("environment-identification")}
            description={environmentIdentificationDescription}
            resetAction={
              settings.environmentIdentificationMode !== DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE ? (
                <SettingResetButton
                  ariaLabel={gt`Reset environment identification to default`}
                  onClick={() =>
                    updateSettings({
                      environmentIdentificationMode: DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE,
                    })
                  }
                />
              ) : null
            }
            control={
              <Select
                value={settings.environmentIdentificationMode}
                onValueChange={(value) => {
                  const option = environmentIdentificationOptionList.find(
                    ([optionValue]) => optionValue === value,
                  );
                  if (option) updateSettings({ environmentIdentificationMode: option[0] });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full sm:w-40"
                  aria-label={gt`Environment identification`}
                >
                  <SelectValue>{environmentIdentificationLabel}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {environmentIdentificationOptionList.map(([value, label]) => (
                    <SelectItem hideIndicator key={value} value={value}>
                      {m(label)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            }
          />
          <SettingsRow
            {...searchableSetting("composer-context")}
            description={gt`Keep branch and worktree controls below the composer after a thread starts.`}
            resetAction={
              settings.persistComposerContextStrip !==
              DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip ? (
                <SettingResetButton
                  ariaLabel={gt`Reset composer context to default`}
                  onClick={() =>
                    updateSettings({
                      persistComposerContextStrip:
                        DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={settings.persistComposerContextStrip}
                onCheckedChange={(checked) =>
                  updateSettings({ persistComposerContextStrip: Boolean(checked) })
                }
                aria-label={gt`Keep composer context visible in active threads`}
              />
            }
          />
        </AdvancedSettings>
      </SettingsSection>

      <TypographySection />
    </SettingsPageContainer>
  );
}
