import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from "react";

import { cn } from "~/lib/utils";
import { useNativeTitlebarHeight } from "~/lib/windowControlsOverlay";
import { usePortalContainer } from "./portal-container";

// Base UI's default, restated because a padding object zeroes the sides it omits.
const COLLISION_PADDING = 5;
// Kubai087 Tip 025 intent-timed hover ladder: 500ms tooltip, 700ms hover-card, 900ms preview.
const DEFAULT_TOOLTIP_DELAY_MS = 500;
const HOVER_CARD_INTENT_DELAY_MS = 700;
const HOVER_CARD_INTENT_CLOSE_DELAY_MS = 300;
const PREVIEW_INTENT_DELAY_MS = 900;

type TooltipIntent = "tooltip" | "hover-card" | "preview";

function resolveIntentTiming(intent: TooltipIntent): {
  readonly delay: number;
  readonly closeDelay: number | undefined;
} {
  if (intent === "hover-card") {
    return { delay: HOVER_CARD_INTENT_DELAY_MS, closeDelay: HOVER_CARD_INTENT_CLOSE_DELAY_MS };
  }
  if (intent === "preview") {
    return { delay: PREVIEW_INTENT_DELAY_MS, closeDelay: HOVER_CARD_INTENT_CLOSE_DELAY_MS };
  }
  return { delay: DEFAULT_TOOLTIP_DELAY_MS, closeDelay: undefined };
}

const HasTooltipProviderContext = createContext(false);

function TooltipProvider({
  delay = DEFAULT_TOOLTIP_DELAY_MS,
  ...props
}: TooltipPrimitive.Provider.Props) {
  return (
    <HasTooltipProviderContext value={true}>
      <TooltipPrimitive.Provider delay={delay} {...props} />
    </HasTooltipProviderContext>
  );
}

export type TooltipVariant = "default" | "glass" | "code" | "path";

type TooltipActionsRef = RefObject<TooltipPrimitive.Root.Actions | null>;

// The compiler freezes context values; update hovered tooltips through calls instead of shared ref writes.
function createTooltipHoverTracker() {
  let hovered: { trigger: HTMLElement; owner: object; close: () => void } | null = null;
  return {
    hover(trigger: HTMLElement, owner: object, close: () => void) {
      hovered = { trigger, owner, close };
    },
    release(owner: object) {
      if (hovered?.owner === owner) hovered = null;
    },
    dismissUnfocused() {
      const tooltip = hovered;
      if (!tooltip) return;
      const focused = tooltip.trigger.ownerDocument.activeElement;
      if (focused && tooltip.trigger.contains(focused) && focused.matches(":focus-visible")) {
        return;
      }
      hovered = null;
      tooltip.close();
    },
  };
}

type TooltipHoverTracker = ReturnType<typeof createTooltipHoverTracker>;
const TooltipHoverContext = createContext<TooltipActionsRef | null>(null);
const TooltipScrollContext = createContext<{
  tracker: TooltipHoverTracker;
  holdPositionOnExit: boolean;
} | null>(null);

function TooltipScrollDismissArea({
  holdPositionOnExit = false,
  onScrollCapture,
  ...props
}: ComponentProps<"div"> & { holdPositionOnExit?: boolean }) {
  const [tracker] = useState(createTooltipHoverTracker);
  return (
    <TooltipScrollContext value={{ tracker, holdPositionOnExit }}>
      <div
        {...props}
        onScrollCapture={(event) => {
          onScrollCapture?.(event);
          tracker.dismissUnfocused();
        }}
      />
    </TooltipScrollContext>
  );
}

function Tooltip<Payload>(props: TooltipPrimitive.Root.Props<Payload>) {
  const tracker = useTooltipScrollTracker();
  const localActionsRef = useRef<TooltipPrimitive.Root.Actions | null>(null);
  const actionsRef = props.actionsRef ?? localActionsRef;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases this tooltip from the scroll tracker on unmount
  useEffect(() => () => tracker?.release(actionsRef), [actionsRef, tracker]);

  if (!tracker) return <TooltipPrimitive.Root {...props} />;
  return (
    <TooltipHoverContext value={actionsRef}>
      <TooltipPrimitive.Root
        {...props}
        actionsRef={actionsRef}
        onOpenChange={(open, details) => {
          props.onOpenChange?.(open, details);
          if (!open && !details.isCanceled) tracker.release(actionsRef);
        }}
      />
    </TooltipHoverContext>
  );
}

function TooltipTrigger({
  intent = "tooltip",
  ...props
}: TooltipPrimitive.Trigger.Props & {
  readonly intent?: TooltipIntent;
}) {
  const hasProvider = use(HasTooltipProviderContext);
  const tracker = useTooltipScrollTracker();
  const actionsRef = use(TooltipHoverContext);
  const intentTiming = resolveIntentTiming(intent);
  const delay =
    intent !== "tooltip"
      ? (props.delay ?? intentTiming.delay)
      : hasProvider
        ? props.delay
        : (props.delay ?? intentTiming.delay);
  const closeDelay = props.closeDelay ?? intentTiming.closeDelay;
  if (!tracker || !actionsRef) {
    return (
      <TooltipPrimitive.Trigger
        data-slot="tooltip-trigger"
        {...props}
        closeDelay={closeDelay}
        delay={delay}
      />
    );
  }
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      {...props}
      closeDelay={closeDelay}
      delay={delay}
      onMouseEnter={(event) => {
        props.onMouseEnter?.(event);
        // Base UI also cancels delayed hover opens through this action.
        tracker.hover(event.currentTarget, actionsRef, () => actionsRef.current?.close());
      }}
    />
  );
}

function TooltipPositioner({
  instantPosition = false,
  ...props
}: TooltipPrimitive.Positioner.Props & { instantPosition?: boolean }) {
  const titlebarHeight = useNativeTitlebarHeight();
  const holdPositionOnExit = use(TooltipScrollContext)?.holdPositionOnExit;
  return (
    <TooltipPrimitive.Positioner
      className={cn(
        "pointer-events-none z-[140] max-w-(--available-width) transition-[top,left,right,bottom,transform] duration-200 ease-(--spring-snappy) data-instant:transition-none motion-reduce:transition-none",
        // Defer repositioning until the popup's fade finishes when its trigger scrolls away.
        holdPositionOnExit && "data-closed:delay-(--default-transition-duration)",
        instantPosition && "transition-none",
      )}
      collisionPadding={{
        top: COLLISION_PADDING + titlebarHeight,
        right: COLLISION_PADDING,
        bottom: COLLISION_PADDING,
        left: COLLISION_PADDING,
      }}
      data-slot="tooltip-positioner"
      {...props}
    />
  );
}

function TooltipPath({ children }: { children: string }) {
  return (
    <span dir="ltr" className="whitespace-pre-wrap">
      {Array.from(children.matchAll(/[^\\/]*[\\/]+|[^\\/]+/gu), (segment) => (
        <span key={segment.index} className="inline-block max-w-full align-top">
          {segment[0]}
        </span>
      ))}
    </span>
  );
}

function TooltipPopup({
  className,
  align = "center",
  sideOffset = 4,
  side = "top",
  variant = "default",
  anchor,
  instantPosition = false,
  children,
  ...props
}: TooltipPrimitive.Popup.Props & {
  align?: TooltipPrimitive.Positioner.Props["align"];
  side?: TooltipPrimitive.Positioner.Props["side"];
  sideOffset?: TooltipPrimitive.Positioner.Props["sideOffset"];
  variant?: TooltipVariant;
  anchor?: TooltipPrimitive.Positioner.Props["anchor"];
  /** Move to a new anchor at once rather than sliding from the previous one. */
  instantPosition?: boolean;
}) {
  return (
    <TooltipPrimitive.Portal container={usePortalContainer()}>
      <TooltipPositioner
        align={align}
        anchor={anchor}
        side={side}
        sideOffset={sideOffset}
        instantPosition={instantPosition}
      >
        <TooltipPrimitive.Popup
          className={cn(
            "relative flex origin-(--transform-origin) rounded-md text-popover-foreground text-xs transition-[scale,opacity,translate] duration-150 ease-(--spring-snappy) before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-md)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-starting-style:scale-[0.94] data-starting-style:opacity-0 data-[side=top]:data-starting-style:translate-y-1 data-[side=bottom]:data-starting-style:-translate-y-1 data-[side=left]:data-starting-style:translate-x-1 data-[side=right]:data-starting-style:-translate-x-1 data-ending-style:duration-100 data-ending-style:ease-(--ease-exit) data-ending-style:scale-[0.96] data-ending-style:opacity-0 data-instant:duration-0 motion-reduce:transition-none dark:before:shadow-[0_-1px_--theme(--color-white/6%)]",
            variant === "glass"
              ? "dropdown-glass surface-elevated-rim shadow-xl shadow-black/25 before:hidden"
              : "border bg-popover not-dark:bg-clip-padding shadow-md/5",
            variant === "code" || variant === "path"
              ? "wrap-anywhere text-left font-mono text-[11px] leading-relaxed"
              : "max-w-80 wrap-anywhere whitespace-normal leading-snug",
            variant === "code" && "max-w-120",
            variant === "path" &&
              "max-w-[min(30rem,var(--available-width))] data-open:pointer-events-auto",
            className,
          )}
          data-slot="tooltip-popup"
          {...props}
        >
          <div className="min-w-0 px-2 py-1" data-slot="tooltip-viewport">
            {variant === "path" && typeof children === "string" ? (
              <TooltipPath>{children}</TooltipPath>
            ) : (
              children
            )}
          </div>
        </TooltipPrimitive.Popup>
      </TooltipPositioner>
    </TooltipPrimitive.Portal>
  );
}

/** The enclosing TooltipScrollDismissArea's tracker, for triggers that bypass TooltipTrigger. */
const useTooltipScrollTracker = () => use(TooltipScrollContext)?.tracker ?? null;
/** Whether the enclosing TooltipScrollDismissArea keeps a closing tooltip where it opened. */
const useTooltipHoldPositionOnExit = () => use(TooltipScrollContext)?.holdPositionOnExit ?? false;

export {
  DEFAULT_TOOLTIP_DELAY_MS,
  HOVER_CARD_INTENT_CLOSE_DELAY_MS,
  HOVER_CARD_INTENT_DELAY_MS,
  PREVIEW_INTENT_DELAY_MS,
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipPopup,
  TooltipPath,
  TooltipScrollDismissArea,
  useTooltipHoldPositionOnExit,
  useTooltipScrollTracker,
};
