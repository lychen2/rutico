import { Toolbar } from "@base-ui/react/toolbar";
import { type ProviderInstanceId } from "@t3tools/contracts";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { msg, T, useMessages } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, StarIcon } from "lucide-react";
import { Button } from "../ui/button";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useSharedIndicator } from "~/lib/motion/useSharedIndicator";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { MessageResolver } from "../../i18n/messages";
import {
  isProviderInstancePickerReady,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";

function describeUnavailableInstance(
  entry: ProviderInstanceEntry,
  resolve: MessageResolver,
): string {
  const label = entry.displayName;
  // An unavailable instance (a driver this build lacks or the policy leaves out) says why instead.
  if ((!entry.enabled && entry.isAvailable) || entry.status === "disabled") {
    return resolve(msg`${{ label }}: Disabled in settings.`);
  }
  if (entry.status === "ready" && entry.isAvailable) {
    return label;
  }
  const message = entry.snapshot.message?.trim();
  if (message) {
    return resolve(
      entry.status === "error"
        ? msg`${{ label }}: Unavailable. ${{ message }}`
        : entry.status === "warning"
          ? msg`${{ label }}: Limited. ${{ message }}`
          : msg`${{ label }}: Not ready. ${{ message }}`,
    );
  }
  return resolve(
    entry.status === "error"
      ? msg`${{ label }}: Unavailable.`
      : entry.status === "warning"
        ? msg`${{ label }}: Limited.`
        : msg`${{ label }}: Not ready.`,
  );
}

const PICKER_TOOLTIP_SIDE = "left" as const;
const PICKER_TOOLTIP_SIDE_OFFSET = 8;
const PROVIDER_ROW_CLASS_NAME =
  "relative isolate flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-md text-left text-xs text-muted-foreground transition-colors [--picker-provider-background:var(--popover)] enabled:hover:bg-accent enabled:hover:text-accent-foreground enabled:hover:[--picker-provider-background:var(--accent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none aria-pressed:bg-accent aria-pressed:font-medium aria-pressed:text-accent-foreground aria-pressed:[--picker-provider-background:var(--accent)] aria-pressed:after:absolute aria-pressed:after:inset-y-2 aria-pressed:after:end-0 aria-pressed:after:w-0.5 aria-pressed:after:rounded-full aria-pressed:after:bg-primary sm:justify-start sm:px-2";
const HORIZONTAL_PROVIDER_ROW_CLASS_NAME =
  "relative isolate flex h-7 max-w-64 cursor-pointer items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors duration-120 [--picker-provider-background:var(--popover)] enabled:hover:bg-accent enabled:hover:text-accent-foreground enabled:hover:[--picker-provider-background:var(--accent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:[--picker-provider-background:var(--foreground)]";

const ModelPickerSidebarItem = memo(function ModelPickerSidebarItem({
  entry,
  instanceEntries,
  selected,
  horizontal,
  rowClassName,
  tooltipSide,
  disabledInstanceIds,
  selectableUnavailableInstanceIds,
  getDisabledInstanceTooltip,
  messageResolver,
  onSelectInstance,
}: {
  entry: ProviderInstanceEntry;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  selected: boolean;
  horizontal: boolean | undefined;
  rowClassName: string;
  tooltipSide: "top" | "left";
  disabledInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  selectableUnavailableInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  getDisabledInstanceTooltip: ((entry: ProviderInstanceEntry) => string) | undefined;
  messageResolver: MessageResolver;
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
}) {
  const isUnavailable = !isProviderInstancePickerReady(entry);
  const isContextDisabled = disabledInstanceIds?.has(entry.instanceId) ?? false;
  const unavailableSelectionIsReachable =
    selectableUnavailableInstanceIds?.has(entry.instanceId) ?? false;
  const isDisabled = (isUnavailable && !unavailableSelectionIsReachable) || isContextDisabled;
  const showInstanceBadge = shouldShowInstanceBadge(entry, instanceEntries);

  const tooltip = isUnavailable
    ? describeUnavailableInstance(entry, messageResolver)
    : isContextDisabled
      ? (getDisabledInstanceTooltip?.(entry) ?? entry.displayName)
      : entry.displayName;

  const button = (
    <Toolbar.Button
      className={cn(rowClassName, isDisabled && "cursor-not-allowed opacity-50")}
      data-provider-accent-color={entry.accentColor}
      onClick={() => !isDisabled && onSelectInstance(entry.instanceId)}
      disabled={isDisabled}
      focusableWhenDisabled={!isDisabled}
      aria-pressed={selected}
      type="button"
      aria-label={isUnavailable || isContextDisabled ? tooltip : entry.displayName}
    >
      <ProviderInstanceIcon
        driverKind={entry.driverKind}
        displayName={entry.displayName}
        accentColor={entry.accentColor}
        acpRegistryAgentId={entry.acpRegistryAgentId}
        acpRegistryIconUrl={entry.acpRegistryIconUrl}
        showBadge={showInstanceBadge}
        className={horizontal ? "z-30 size-5" : "z-30 size-6"}
        iconClassName={horizontal ? "size-[17px]" : "size-5"}
        indicatorBackground="var(--picker-provider-background)"
        {...(entry.accentColor ? { badgeClassName: "h-3 min-w-3 px-0.5 text-5xs" } : {})}
      />
      <span className={horizontal ? "min-w-0 truncate" : "hidden min-w-0 truncate sm:block"}>
        {entry.displayName}
      </span>
    </Toolbar.Button>
  );

  const trigger = isDisabled ? <span className="relative block w-full">{button}</span> : button;

  return (
    <div
      className={cn("relative z-10", !horizontal && "w-full")}
      data-model-picker-provider={entry.instanceId}
    >
      <Tooltip>
        <TooltipTrigger render={trigger} />
        <TooltipPopup side={tooltipSide} sideOffset={PICKER_TOOLTIP_SIDE_OFFSET} align="center">
          {tooltip}
        </TooltipPopup>
      </Tooltip>
    </div>
  );
});

export const ModelPickerSidebar = memo(function ModelPickerSidebar(props: {
  selectedInstanceId: ProviderInstanceId | "favorites";
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  onFocusSearch: () => void;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  horizontal?: boolean;
  showFavorites?: boolean;
  disabledInstanceIds?: ReadonlySet<ProviderInstanceId>;
  selectableUnavailableInstanceIds?: ReadonlySet<ProviderInstanceId>;
  getDisabledInstanceTooltip?: (entry: ProviderInstanceEntry) => string;
  /** Pins an Add provider action under the scrolling provider list. */
  onAddProvider?: () => void;
}) {
  const m = useMessages();
  const showFavorites = props.showFavorites ?? true;
  const { horizontal } = props;
  const rowClassName = horizontal ? HORIZONTAL_PROVIDER_ROW_CLASS_NAME : PROVIDER_ROW_CLASS_NAME;
  const tooltipSide = horizontal ? "top" : PICKER_TOOLTIP_SIDE;
  const rowRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const providerIndicatorRef = useRef<HTMLSpanElement | null>(null);
  const [scrollPosition, setScrollPosition] = useState<"fit" | "start" | "middle" | "end">("fit");

  useSharedIndicator({
    containerRef: railRef,
    indicatorRef: providerIndicatorRef,
    activeSelector: 'button[aria-pressed="true"]',
    activeKey: props.selectedInstanceId,
    preset: "fluid",
    maxSquash: 0.14,
    axis: horizontal ? "x" : "y",
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- matches horizontal tab paging controls to measured widths and native scroll position
  useLayoutEffect(() => {
    if (!horizontal) {
      setScrollPosition("fit");
      return;
    }
    const row = rowRef.current;
    const strip = stripRef.current;
    const rail = railRef.current;
    if (!row || !strip || !rail) return;

    const measure = () => {
      // Compare with the whole row so the paging buttons never cause their own overflow.
      if (rail.scrollWidth <= row.clientWidth) setScrollPosition("fit");
      else if (strip.scrollLeft <= 1) setScrollPosition("start");
      else if (strip.scrollWidth - strip.clientWidth - strip.scrollLeft <= 1)
        setScrollPosition("end");
      else setScrollPosition("middle");
    };

    const stopObserving = observeResize([row, strip, rail], measure);
    strip.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      stopObserving();
      strip.removeEventListener("scroll", measure);
    };
  }, [horizontal, props.instanceEntries.length, showFavorites]);

  const pageTabs = (direction: number) => {
    const strip = stripRef.current;
    if (strip) strip.scrollBy({ left: direction * strip.clientWidth });
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the newly selected provider button into view without resetting manual scroll on other renders
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!horizontal || !strip) return;
    let selectedItem: HTMLElement | null = null;
    for (const item of strip.querySelectorAll<HTMLElement>("[data-model-picker-provider]")) {
      if (item.dataset.modelPickerProvider === props.selectedInstanceId) {
        selectedItem = item;
        break;
      }
    }
    const selected = selectedItem?.querySelector("button") ?? selectedItem;
    if (!selected) return;
    const viewport = strip.getBoundingClientRect();
    const button = selected.getBoundingClientRect();
    if (button.left < viewport.left) strip.scrollLeft += button.left - viewport.left;
    else if (button.right > viewport.right) strip.scrollLeft += button.right - viewport.right;
  }, [horizontal, props.selectedInstanceId]);

  return (
    <Toolbar.Root
      ref={rowRef}
      className={cn(
        "flex shrink-0 overflow-hidden bg-muted/30",
        horizontal ? "w-full items-center border-b border-border/70" : "w-11 flex-col sm:w-36",
      )}
      data-model-picker-sidebar="true"
      aria-label={m(msg("Providers"))}
      orientation={horizontal ? "horizontal" : "vertical"}
      onKeyDownCapture={(event) => {
        if (!horizontal || (event.key !== "Home" && event.key !== "End")) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>(
          "[data-model-picker-provider] button:not(:disabled)",
        );
        const button = event.key === "Home" ? buttons[0] : buttons[buttons.length - 1];
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        button.focus();
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== (horizontal ? "ArrowUp" : "ArrowRight")) return;
        event.preventDefault();
        props.onFocusSearch();
      }}
    >
      <div
        className={
          horizontal
            ? "min-w-0 flex-1 overflow-x-auto overscroll-x-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            : "min-h-0 flex-1 overflow-y-auto overscroll-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        }
        data-model-picker-tab-viewport={horizontal ? "true" : undefined}
        ref={stripRef}
        onFocus={(event) => {
          if (horizontal && event.target instanceof HTMLButtonElement) {
            event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
        }}
      >
        <div
          ref={railRef}
          data-model-picker-rail={horizontal ? "horizontal" : "vertical"}
          className={
            horizontal
              ? "relative flex min-h-10 w-max items-center gap-1 px-2 py-1"
              : "relative flex min-h-full flex-col gap-1 p-1"
          }
        >
          <span
            ref={providerIndicatorRef}
            aria-hidden="true"
            data-shared-indicator="model-picker-provider"
            className={cn(
              "pointer-events-none absolute top-0 left-0 z-0 opacity-0 will-change-transform forced-colors:bg-[Highlight]",
              horizontal ? "rounded-full bg-foreground" : "rounded-md bg-accent",
            )}
          />
          {showFavorites ? (
            <>
              <div
                className={cn("relative z-10", !horizontal && "w-full")}
                data-model-picker-provider="favorites"
              >
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toolbar.Button
                        className={cn(rowClassName, horizontal && "group")}
                        onClick={() => props.onSelectInstance("favorites")}
                        type="button"
                        aria-label={m(msg("Favorites"))}
                        aria-pressed={props.selectedInstanceId === "favorites"}
                      >
                        <StarIcon
                          className={
                            horizontal
                              ? "size-4 group-aria-pressed:fill-current"
                              : "mx-0.5 size-5 shrink-0 fill-current"
                          }
                          aria-hidden
                        />
                        <span
                          className={
                            horizontal ? "min-w-0 truncate" : "hidden min-w-0 truncate sm:block"
                          }
                        >
                          <T>Favorites</T>
                        </span>
                      </Toolbar.Button>
                    }
                  />
                  <TooltipPopup
                    side={tooltipSide}
                    sideOffset={PICKER_TOOLTIP_SIDE_OFFSET}
                    align="center"
                  >
                    <T>Favorites</T>
                  </TooltipPopup>
                </Tooltip>
              </div>
              <div
                className={
                  horizontal ? "mx-0.5 h-4 border-s border-border/70" : "border-b border-border/70"
                }
                aria-hidden="true"
              />
            </>
          ) : null}

          {props.instanceEntries.map((entry) => (
            <ModelPickerSidebarItem
              key={entry.instanceId}
              entry={entry}
              instanceEntries={props.instanceEntries}
              selected={props.selectedInstanceId === entry.instanceId}
              horizontal={horizontal}
              rowClassName={rowClassName}
              tooltipSide={tooltipSide}
              disabledInstanceIds={props.disabledInstanceIds}
              selectableUnavailableInstanceIds={props.selectableUnavailableInstanceIds}
              getDisabledInstanceTooltip={props.getDisabledInstanceTooltip}
              messageResolver={m}
              onSelectInstance={props.onSelectInstance}
            />
          ))}
        </div>
      </div>
      {horizontal && scrollPosition !== "fit" ? (
        <div className="flex shrink-0 items-center gap-0.5 border-s border-border/70 px-1">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={m(msg("Scroll tabs left"))}
            disabled={scrollPosition === "start"}
            onClick={() => pageTabs(-1)}
          >
            <ChevronLeftIcon className="size-3.5" aria-hidden />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={m(msg("Scroll tabs right"))}
            disabled={scrollPosition === "end"}
            onClick={() => pageTabs(1)}
          >
            <ChevronRightIcon className="size-3.5" aria-hidden />
          </Button>
        </div>
      ) : null}
      {props.onAddProvider ? (
        <div
          className={horizontal ? "shrink-0 border-s border-border/70 px-1" : "shrink-0 p-1 pt-0"}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <Toolbar.Button
                  className={cn(
                    rowClassName,
                    "text-muted-foreground hover:text-foreground focus-visible:text-foreground",
                  )}
                  onClick={props.onAddProvider}
                  type="button"
                  aria-label={m(msg("Add provider"))}
                >
                  <PlusIcon
                    className={horizontal ? "size-4 shrink-0" : "mx-0.5 size-5 shrink-0"}
                    aria-hidden
                  />
                  <span
                    className={horizontal ? "min-w-0 truncate" : "hidden min-w-0 truncate sm:block"}
                  >
                    <T>Add provider</T>
                  </span>
                </Toolbar.Button>
              }
            />
            <TooltipPopup side={tooltipSide} sideOffset={PICKER_TOOLTIP_SIDE_OFFSET} align="center">
              <T>Add provider</T>
            </TooltipPopup>
          </Tooltip>
        </div>
      ) : null}
    </Toolbar.Root>
  );
});
