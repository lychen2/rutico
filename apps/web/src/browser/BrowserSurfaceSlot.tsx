import { T } from "gt-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "../components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { useOwnerWindow } from "../lib/ownerWindow";
import { useReturnToMainWindow } from "../threadPopoutActions";

import {
  acquireBrowserSurface,
  browserSurfaceElementId,
  useBrowserSurfaceStore,
} from "./browserSurfaceStore";
import { observeResize } from "../lib/observeResize";

const geometrySyncListeners = new Set<(durationMs: number) => void>();

/**
 * Coordinates `<webview>` / `BrowserSurfaceSlot` geometry commits across animated
 * layout transitions (double-click reset, maximize/restore, device morph, PiP throw)
 * so guest hit-testing and visual bounds stay locked on every frame (`P1-1`).
 */
export function pulseBrowserSurfaceGeometrySync(durationMs = 280): void {
  const safeDuration = Math.max(32, Math.min(1200, Math.round(durationMs)));
  for (const listener of geometrySyncListeners) {
    listener(safeDuration);
  }
}

const GEOMETRY_TRANSITION_PROPERTIES = new Set([
  "all",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "left",
  "right",
  "top",
  "bottom",
  "inset",
  "inset-inline",
  "inset-block",
  "margin",
  "margin-left",
  "margin-right",
  "margin-top",
  "margin-bottom",
  "padding",
  "padding-left",
  "padding-right",
  "padding-top",
  "padding-bottom",
  "transform",
  "translate",
  "scale",
  "flex",
  "flex-basis",
  "grid-template-columns",
  "grid-template-rows",
]);

function isGeometryTransitionEvent(event: Event): boolean {
  const propertyName =
    "propertyName" in event && typeof event.propertyName === "string" ? event.propertyName : "";
  return !propertyName || GEOMETRY_TRANSITION_PROPERTIES.has(propertyName.toLowerCase());
}

interface BrowserSurfaceSlotProps {
  readonly tabId: string;
  readonly visible: boolean;
  readonly cornerRadius?: number;
  readonly zIndex?: number;
  readonly layoutVersion?: string | number;
  readonly className?: string;
  readonly fitSourceContent?: boolean;
  /** Page overlays (find bar, agent cursor) that must paint above the webview. */
  readonly children?: ReactNode;
}

/**
 * Where a desktop-hosted browser page shows. The page is a webview in the main window, and
 * Electron destroys a webview that moves to another document, so a thread pop-out offers the
 * way back to it instead. Only that explicit action moves the thread.
 */
export function BrowserSurfaceSlot(props: BrowserSurfaceSlotProps) {
  return useOwnerWindow() === window ? (
    <MainWindowBrowserSurfaceSlot {...props} />
  ) : (
    <BrowserInMainWindow className={props.className} />
  );
}

function BrowserInMainWindow({ className }: { readonly className?: string | undefined }) {
  const returnToMainWindow = useReturnToMainWindow();
  return (
    <Empty className={className}>
      <EmptyHeader>
        <EmptyTitle>
          <T>This browser tab is in the main window</T>
        </EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={() => returnToMainWindow?.()}>
          <T>Return to main window to view browser</T>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function MainWindowBrowserSurfaceSlot(props: BrowserSurfaceSlotProps) {
  const {
    tabId,
    visible,
    cornerRadius = 0,
    zIndex = 30,
    layoutVersion,
    className,
    fitSourceContent = false,
    children,
  } = props;
  const presentationRef = useRef({ visible, cornerRadius, zIndex });
  const updateRef = useRef<(() => void) | null>(null);
  const [lifted, setLifted] = useState<{ zIndex: number; container: Element } | null>(null);
  const liftedRect = useBrowserSurfaceStore((state) =>
    lifted === null ? null : (state.byTabId[tabId]?.rect ?? null),
  );

  // The lease lives as long as this element for one tab, so the ref callback owns it.
  const attachSurface = (element: HTMLDivElement) => {
    let lease = acquireBrowserSurface(tabId, fitSourceContent);
    let syncFrameId: number | null = null;
    let syncUntil = 0;

    // The webview lives in a fixed layer outside the slot, so a sheet's stacking context would cover
    // it. Lift it above the sheet, and its overlays with it, since they cannot leave the sheet's context.
    const sheet = element.closest('[data-slot="sheet-viewport"]');
    const minZIndex = sheet ? Number(getComputedStyle(sheet).zIndex) + 1 || 0 : 0;
    if (sheet?.parentElement && minZIndex > 0) {
      setLifted({ zIndex: minZIndex, container: sheet.parentElement });
    }
    const update = () => {
      const rect = element.getBoundingClientRect();
      const presentation = presentationRef.current;
      const zIndex = Math.max(presentation.zIndex, minZIndex);
      const presented = lease.present(
        {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.max(1, Math.round(rect.width)),
          height: Math.max(1, Math.round(rect.height)),
        },
        presentation.visible && rect.width > 0 && rect.height > 0,
        presentation.cornerRadius,
        zIndex,
      );
      if (presentation.visible && !presented) {
        lease.release();
        lease = acquireBrowserSurface(tabId, fitSourceContent);
        lease.present(
          {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.max(1, Math.round(rect.width)),
            height: Math.max(1, Math.round(rect.height)),
          },
          rect.width > 0 && rect.height > 0,
          presentation.cornerRadius,
          zIndex,
        );
      }
    };

    let coalescedFrameId: number | null = null;
    const scheduleUpdate = () => {
      if (syncFrameId !== null || coalescedFrameId !== null) return;
      coalescedFrameId = window.requestAnimationFrame(() => {
        coalescedFrameId = null;
        update();
      });
    };

    const onWindowScroll = (event: Event) => {
      const target = event.target;
      // Ignore scrolling in unrelated panes (e.g. the chat timeline beside a stationary preview).
      if (
        target !== null &&
        target !== document &&
        target !== window &&
        target instanceof Node &&
        !target.contains(element)
      ) {
        return;
      }
      scheduleUpdate();
    };

    const tickSync = () => {
      syncFrameId = null;
      update();
      if (performance.now() < syncUntil) {
        syncFrameId = window.requestAnimationFrame(tickSync);
      }
    };

    const startSyncWindow = (durationMs: number) => {
      const nextUntil = performance.now() + durationMs;
      if (nextUntil > syncUntil) syncUntil = nextUntil;
      if (coalescedFrameId !== null) {
        window.cancelAnimationFrame(coalescedFrameId);
        coalescedFrameId = null;
      }
      if (syncFrameId === null) {
        syncFrameId = window.requestAnimationFrame(tickSync);
      }
    };

    const onTransitionRun = (event: Event) => {
      if (!isGeometryTransitionEvent(event)) return;
      startSyncWindow(340);
    };
    const onTransitionDone = (event: Event) => {
      if (!isGeometryTransitionEvent(event)) return;
      syncUntil = 0;
      if (syncFrameId !== null) {
        window.cancelAnimationFrame(syncFrameId);
        syncFrameId = null;
      }
      scheduleUpdate();
    };

    updateRef.current = update;
    update();
    geometrySyncListeners.add(startSyncWindow);

    const observed: Element[] = [element];
    // Inline shells animate without resizing the slot, so observe the shell too.
    const panel = element.closest('[data-preview-panel-mode="inline"]');
    if (panel) observed.push(panel);
    // Sidebar width changes move the slot without changing its size or column offset.
    observed.push(...document.querySelectorAll('[data-slot="sidebar-gap"]'));
    const stopObserving = observeResize(observed, scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", onWindowScroll, { capture: true, passive: true });
    element.addEventListener("transitionrun", onTransitionRun);
    element.addEventListener("transitionend", onTransitionDone);
    element.addEventListener("transitioncancel", onTransitionDone);
    panel?.addEventListener("transitionrun", onTransitionRun);
    panel?.addEventListener("transitionend", onTransitionDone);
    panel?.addEventListener("transitioncancel", onTransitionDone);
    // A sheet slides in with a transform, which moves the slot without resizing anything.
    sheet?.addEventListener("transitionrun", onTransitionRun);
    sheet?.addEventListener("transitionend", onTransitionDone);
    sheet?.addEventListener("transitioncancel", onTransitionDone);
    return () => {
      geometrySyncListeners.delete(startSyncWindow);
      if (coalescedFrameId !== null) window.cancelAnimationFrame(coalescedFrameId);
      if (syncFrameId !== null) window.cancelAnimationFrame(syncFrameId);
      stopObserving();
      sheet?.removeEventListener("transitionrun", onTransitionRun);
      sheet?.removeEventListener("transitionend", onTransitionDone);
      sheet?.removeEventListener("transitioncancel", onTransitionDone);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", onWindowScroll, true);
      element.removeEventListener("transitionrun", onTransitionRun);
      element.removeEventListener("transitionend", onTransitionDone);
      element.removeEventListener("transitioncancel", onTransitionDone);
      panel?.removeEventListener("transitionrun", onTransitionRun);
      panel?.removeEventListener("transitionend", onTransitionDone);
      panel?.removeEventListener("transitioncancel", onTransitionDone);
      if (updateRef.current === update) updateRef.current = null;
      lease.release();
    };
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes visibility, radius and stacking to the desktop browser surface after layout
  useLayoutEffect(() => {
    presentationRef.current = { visible, cornerRadius, zIndex };
    updateRef.current?.();
  }, [
    cornerRadius,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A layoutVersion bump means the slot moved without resizing, so it re-presents at the new position.
    layoutVersion,
    visible,
    zIndex,
  ]);

  return (
    <>
      <div
        ref={attachSurface}
        className={className}
        data-browser-surface-slot={tabId}
        // A modal sheet aria-hides the webview's fixed layer, so the slot adopts it in the
        // accessibility tree; the webview cannot move into the sheet without losing its guest.
        aria-owns={lifted !== null && visible ? browserSurfaceElementId(tabId) : undefined}
      />
      {lifted === null
        ? children
        : liftedRect && visible
          ? createPortal(
              // In the sheet's portal and marked as a nested portal, so the dialog keeps treating
              // it as its own content for focus, outside presses and aria-hidden.
              <div
                className="pointer-events-none fixed overflow-hidden"
                style={{
                  left: liftedRect.x,
                  top: liftedRect.y,
                  width: liftedRect.width,
                  height: liftedRect.height,
                  zIndex: Math.max(zIndex, lifted.zIndex) + 1,
                }}
                data-browser-surface-overlay={tabId}
                data-base-ui-portal=""
              >
                {children}
              </div>,
              lifted.container,
            )
          : null}
    </>
  );
}
