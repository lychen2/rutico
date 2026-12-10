import "~/index.css";

import { EnvironmentId } from "@t3tools/contracts";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import type { RightPanelSurface } from "~/rightPanelStore";
import { act, render, stubGlobal } from "../../test/render";
import { HistorySwipeNavigation } from "./HistorySwipeNavigation";
import { RightPanelSheet } from "./RightPanelSheet";
import { RightPanelTabs, type RightPanelTabsProps } from "./RightPanelTabs";
import { subscribePreviewAction } from "./preview/previewActionBus";

const navigateHistory = vi.hoisted(() => vi.fn());
const showContextMenu = vi.hoisted(() => vi.fn());
vi.mock("../navigationHistory", () => ({ canNavigateHistory: () => true, navigateHistory }));
vi.mock(import("../localApi"), async (original) => ({
  ...(await original()),
  readLocalApi: () => ({ contextMenu: { show: showContextMenu } }) as never,
}));

// Chromium starts a gesture scroll, and Electron reports its begin, only for a
// wheel event the page did not preventDefault; it then scrolls the latched scroller.
function trackpad() {
  const begin = new Set<() => void>();
  const end = new Set<() => void>();
  const subscribe = (listeners: Set<() => void>) => (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  let scrolling = false;
  return {
    bridge: {
      onTrackpadScrollBegin: subscribe(begin),
      onTrackpadScrollEnd: subscribe(end),
      onMenuAction: () => () => {},
    },
    scroll(target: Element, deltas: readonly number[]) {
      let scroller: Element | null = target;
      while (
        scroller &&
        (scroller.scrollWidth <= scroller.clientWidth ||
          !/auto|scroll/.test(getComputedStyle(scroller).overflowX))
      ) {
        scroller = scroller.parentElement;
      }
      for (const deltaX of deltas) {
        const event = new WheelEvent("wheel", {
          deltaX,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        target.dispatchEvent(event);
        if (event.defaultPrevented) continue;
        if (scroller) scroller.scrollLeft += deltaX;
        if (scrolling) continue;
        scrolling = true;
        for (const listener of begin) listener();
      }
      if (scrolling) for (const listener of end) listener();
      scrolling = false;
    },
  };
}

const surfaces: RightPanelSurface[] = Array.from({ length: 16 }, (_, index) => ({
  id: `terminal:${index}`,
  kind: "terminal",
  resourceId: `${index}`,
  terminalIds: [`${index}`],
  activeTerminalId: `${index}`,
}));

describe("RightPanelTabs", () => {
  it("a flick that scrolls the tab strip to its left edge keeps the thread, and so does a swipe from the edge", async () => {
    navigateHistory.mockReset();
    const { bridge, scroll } = trackpad();
    using _bridge = stubGlobal("desktopBridge", bridge);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const panel = document.createElement("div");
    panel.style.cssText = "width: 320px; height: 200px; display: flex";
    const noop = () => {};
    await using screen = await render(
      <>
        <HistorySwipeNavigation />
        <RightPanelTabs
          mode="embedded"
          keybindings={[]}
          getShortcutContext={() => ({
            terminalFocus: false,
            terminalOpen: false,
            previewFocus: false,
            previewOpen: false,
            isWeb: true,
            isDesktop: false,
          })}
          surfaces={surfaces}
          environmentId={null}
          activeSurfaceId={null}
          pendingSurfaceIds={new Set()}
          previewSessions={{}}
          desktopByTabId={{}}
          terminalLabelsById={new Map(surfaces.map((surface) => [surface.id, "Terminal"]))}
          onActivate={noop}
          onCloseSurface={noop}
          onCloseSelectedSurfaces={noop}
          onCloseOtherSurfaces={noop}
          onCloseSurfacesToRight={noop}
          onCloseAllSurfaces={noop}
          onCopyFilePath={noop}
          onAddBrowser={noop}
          onAddBrowserInProfile={noop}
          onAddTerminal={noop}
          onAddDiff={noop}
          onAddFiles={noop}
          onAddPullRequest={noop}
          onAddPullRequests={noop}
          onAddDevice={noop}
          browserAvailable={false}
          terminalAvailable
          diffAvailable={false}
          filesAvailable={false}
          pullRequestAvailable={false}
          pullRequestsAvailable={false}
          deviceAvailable={false}
        >
          {null}
        </RightPanelTabs>
      </>,
      { container: panel },
    );
    const viewport = screen.container.querySelector<HTMLElement>(
      '[data-right-panel-tab-list] [data-slot="scroll-area-viewport"]',
    )!;
    expect(viewport.scrollWidth - viewport.clientWidth).toBeGreaterThan(120);
    viewport.scrollLeft = 120;

    const momentum = Array.from({ length: 24 }, (_, index) => -60 * 0.85 ** index);
    scroll(viewport.querySelector("[data-active-tab]")!, [-10, -20, -30, ...momentum]);

    expect(viewport.scrollLeft).toBe(0);
    expect(navigateHistory).not.toHaveBeenCalled();

    viewport.scrollLeft = 0;
    scroll(viewport.querySelector("[data-active-tab]")!, [-40, -40, -40, -40, -40]);

    expect(navigateHistory).not.toHaveBeenCalled();
  });

  it("updates horizontal scroll-edge fade mask attributes as an overflowing tab strip scrolls", async () => {
    const panelEl = document.createElement("div");
    panelEl.style.cssText = "width: 320px; height: 200px; display: flex";
    const noop = () => {};
    await using screen = await render(
      <RightPanelTabs
        mode="embedded"
        keybindings={[]}
        getShortcutContext={() => ({
          terminalFocus: false,
          terminalOpen: false,
          previewFocus: false,
          previewOpen: false,
          isWeb: true,
          isDesktop: false,
        })}
        surfaces={surfaces}
        environmentId={null}
        activeSurfaceId={null}
        pendingSurfaceIds={new Set()}
        previewSessions={{}}
        desktopByTabId={{}}
        terminalLabelsById={new Map(surfaces.map((surface) => [surface.id, "Terminal"]))}
        onActivate={noop}
        onCloseSurface={noop}
        onCloseSelectedSurfaces={noop}
        onCloseOtherSurfaces={noop}
        onCloseSurfacesToRight={noop}
        onCloseAllSurfaces={noop}
        onCopyFilePath={noop}
        onAddBrowser={noop}
        onAddBrowserInProfile={noop}
        onAddTerminal={noop}
        onAddDiff={noop}
        onAddFiles={noop}
        onAddPullRequest={noop}
        onAddPullRequests={noop}
        onAddDevice={noop}
        browserAvailable={false}
        terminalAvailable
        diffAvailable={false}
        filesAvailable={false}
        pullRequestAvailable={false}
        pullRequestsAvailable={false}
        deviceAvailable={false}
      >
        {null}
      </RightPanelTabs>,
      { container: panelEl },
    );

    const viewport = screen.container.querySelector<HTMLElement>(
      '[data-right-panel-tab-list] [data-slot="scroll-area-viewport"]',
    )!;

    await vi.waitFor(() => {
      expect(
        Number.parseFloat(
          getComputedStyle(viewport).getPropertyValue("--scroll-area-overflow-x-start"),
        ) > 0,
      ).toBe(false);
      expect(
        Number.parseFloat(
          getComputedStyle(viewport).getPropertyValue("--scroll-area-overflow-x-end"),
        ) > 0,
      ).toBe(true);
      expect(getComputedStyle(viewport).maskImage).not.toBe("none");
    });

    viewport.scrollLeft = 120;
    viewport.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => {
      expect(
        Number.parseFloat(
          getComputedStyle(viewport).getPropertyValue("--scroll-area-overflow-x-start"),
        ) > 0,
      ).toBe(true);
      expect(
        Number.parseFloat(
          getComputedStyle(viewport).getPropertyValue("--scroll-area-overflow-x-end"),
        ) > 0,
      ).toBe(true);
      expect(getComputedStyle(viewport).maskImage).not.toBe("none");
    });

    viewport.scrollLeft = viewport.scrollWidth;
    viewport.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => {
      expect(
        Number.parseFloat(
          getComputedStyle(viewport).getPropertyValue("--scroll-area-overflow-x-start"),
        ) > 0,
      ).toBe(true);
      expect(
        Number.parseFloat(
          getComputedStyle(viewport).getPropertyValue("--scroll-area-overflow-x-end"),
        ) > 0,
      ).toBe(false);
      expect(getComputedStyle(viewport).maskImage).not.toBe("none");
    });
  });

  it("snaps the shared active-tab indicator to the active tab after closing an earlier inactive tab in a non-overflowing strip", async () => {
    const panelEl = document.createElement("div");
    panelEl.style.cssText = "width: 720px; height: 200px; display: flex";
    const tabA: RightPanelSurface = {
      id: "terminal:a",
      kind: "terminal",
      resourceId: "a",
      terminalIds: ["a"],
      activeTerminalId: "a",
    };
    const tabB: RightPanelSurface = {
      id: "terminal:b",
      kind: "terminal",
      resourceId: "b",
      terminalIds: ["b"],
      activeTerminalId: "b",
    };
    const tabC: RightPanelSurface = {
      id: "terminal:c",
      kind: "terminal",
      resourceId: "c",
      terminalIds: ["c"],
      activeTerminalId: "c",
    };
    const baseProps = panel(tabB).props as RightPanelTabsProps;
    const renderStrip = (currentSurfaces: readonly RightPanelSurface[]) => (
      <RightPanelTabs
        {...baseProps}
        mode="embedded"
        surfaces={currentSurfaces}
        activeSurfaceId={tabB.id}
        terminalLabelsById={
          new Map([
            [tabA.id, "Alpha Terminal"],
            [tabB.id, "Beta Terminal"],
            [tabC.id, "Gamma Terminal"],
          ])
        }
      >
        {null}
      </RightPanelTabs>
    );

    await using screen = await render(renderStrip([tabA, tabB, tabC]), { container: panelEl });

    const viewport = screen.container.querySelector<HTMLElement>(
      '[data-right-panel-tab-list] [data-slot="scroll-area-viewport"]',
    )!;
    expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);

    const indicator = screen.container.querySelector<HTMLElement>(
      '[data-slot="right-panel-active-tab-indicator"]',
    )!;
    const activeTabBefore = screen.container.querySelector<HTMLElement>(
      "[data-active-tab='true']",
    )!;
    const activeRectBefore = activeTabBefore.getBoundingClientRect();
    const indicatorRectBefore = indicator.getBoundingClientRect();
    expect(Math.abs(indicatorRectBefore.left - activeRectBefore.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(indicatorRectBefore.width - activeRectBefore.width)).toBeLessThanOrEqual(1);

    // Close inactive tab A to the left of active tab B while B remains active.
    await screen.rerender(renderStrip([tabB, tabC]));

    const activeTabAfter = screen.container.querySelector<HTMLElement>("[data-active-tab='true']")!;
    const activeRectAfter = activeTabAfter.getBoundingClientRect();
    const indicatorRectAfter = indicator.getBoundingClientRect();
    expect(activeRectAfter.left).toBeLessThan(activeRectBefore.left - 10);
    expect(Math.abs(indicatorRectAfter.left - activeRectAfter.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(indicatorRectAfter.top - activeRectAfter.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(indicatorRectAfter.width - activeRectAfter.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(indicatorRectAfter.height - activeRectAfter.height)).toBeLessThanOrEqual(1);
    expect(indicator.getAnimations()).toHaveLength(0);

    // Reorder tabs while B remains active: indicator snaps to B's new offset without selection animation.
    await screen.rerender(renderStrip([tabC, tabB]));
    const activeRectReordered = screen.container
      .querySelector<HTMLElement>("[data-active-tab='true']")!
      .getBoundingClientRect();
    const indicatorRectReordered = indicator.getBoundingClientRect();
    expect(activeRectReordered.left).toBeGreaterThan(activeRectAfter.left + 10);
    expect(Math.abs(indicatorRectReordered.left - activeRectReordered.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(indicatorRectReordered.width - activeRectReordered.width)).toBeLessThanOrEqual(
      1,
    );
    expect(indicator.getAnimations()).toHaveLength(0);
  });
});

const BROWSER_SURFACE: RightPanelSurface = {
  id: "browser:tab-1",
  kind: "preview",
  resourceId: "tab-1",
};
const DIFF_SURFACE: RightPanelSurface = { id: "diff", kind: "diff" };

function panel(activeSurface: RightPanelSurface) {
  const noop = () => {};
  const props: RightPanelTabsProps = {
    mode: "inline",
    keybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: true,
      isWeb: true,
      isDesktop: false,
    }),
    surfaces: [BROWSER_SURFACE, DIFF_SURFACE],
    environmentId: EnvironmentId.make("environment-local"),
    activeSurfaceId: activeSurface.id,
    pendingSurfaceIds: new Set(),
    previewSessions: {},
    desktopByTabId: {},
    terminalLabelsById: new Map(),
    onActivate: noop,
    onCloseSurface: noop,
    onCloseSelectedSurfaces: noop,
    onCloseOtherSurfaces: noop,
    onCloseSurfacesToRight: noop,
    onCloseAllSurfaces: noop,
    onCopyFilePath: noop,
    onAddBrowser: noop,
    onAddBrowserInProfile: noop,
    onAddTerminal: noop,
    onAddDiff: noop,
    onAddFiles: noop,
    onAddPullRequest: noop,
    onAddPullRequests: noop,
    onAddDevice: noop,
    browserAvailable: true,
    terminalAvailable: true,
    diffAvailable: true,
    filesAvailable: true,
    pullRequestAvailable: true,
    pullRequestsAvailable: true,
    deviceAvailable: true,
    children: (
      <div data-testid="surface-content">
        {/* Stands in for ServerBrowserSurface, whose page canvas handles thumb buttons itself. */}
        <canvas data-testid="page-canvas" onMouseUp={(event) => event.preventDefault()} />
        <InputGroup>
          <InputGroupInput aria-label="Address" />
          <InputGroupAddon data-testid="address-addon" align="inline-end" />
        </InputGroup>
      </div>
    ),
  };
  return <RightPanelTabs {...props} />;
}

// Chromium focuses on an uncancelled mousedown and runs history back/forward on an
// uncancelled button 3/4 mouseup.
function releaseThumbButton(
  target: Element,
  button: 3 | 4,
): { focusMoved: boolean; routerMoved: boolean } {
  const focused = document.activeElement;
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button });
  const up = new MouseEvent("mouseup", { bubbles: true, cancelable: true, button });
  target.dispatchEvent(down);
  target.dispatchEvent(up);
  return {
    focusMoved: !down.defaultPrevented || document.activeElement !== focused,
    routerMoved: !up.defaultPrevented,
  };
}

const STAYS_PUT = { focusMoved: false, routerMoved: false };

describe("right panel thumb buttons", () => {
  it("go back and forward in the active browser tab instead of the app router", async () => {
    const actions: string[] = [];
    using _subscription = { [Symbol.dispose]: subscribePreviewAction((a) => actions.push(a)) };
    await using screen = await render(panel(BROWSER_SURFACE));
    const tabStrip = screen.container.querySelector("[data-right-panel-tabbar]")!;
    const content = screen.getByTestId("surface-content").element();

    expect(releaseThumbButton(tabStrip, 3)).toEqual(STAYS_PUT);
    expect(releaseThumbButton(content, 4)).toEqual(STAYS_PUT);
    // The address addon focuses its input on press; a thumb press must leave focus alone.
    expect(releaseThumbButton(screen.getByTestId("address-addon").element(), 3)).toEqual(STAYS_PUT);
    expect(actions).toEqual(["back", "forward", "back"]);

    // The page canvas already went back in the tab; the panel must not go back a second time.
    releaseThumbButton(screen.getByTestId("page-canvas").element(), 3);
    expect(actions).toEqual(["back", "forward", "back"]);
  });
});

async function pressModT() {
  const event = new KeyboardEvent("keydown", {
    key: "t",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  await act(() => {
    document.body.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

describe("add surface launcher", () => {
  it("keeps menu focus and surface shortcuts working when Mod+T is pressed again while the Add menu is open", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const onAddFiles = vi.fn();
    await using _screen = await render(
      <RightPanelTabs
        {...(panel(DIFF_SURFACE).props as RightPanelTabsProps)}
        open
        surfaces={[]}
        activeSurfaceId={null}
        keybindings={DEFAULT_RESOLVED_KEYBINDINGS}
        onAddFiles={onAddFiles}
      >
        {null}
      </RightPanelTabs>,
    );

    expect(await pressModT()).toBe(true);
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    await vi.waitFor(() => {
      expect(menu.element().contains(document.activeElement)).toBe(true);
    });

    expect(await pressModT()).toBe(true);
    await expect.element(menu).toBeVisible();
    await vi.waitFor(() => {
      expect(menu.element().contains(document.activeElement)).toBe(true);
    });

    await userEvent.keyboard("f");
    await vi.waitFor(() => {
      expect(onAddFiles).toHaveBeenCalledTimes(1);
    });
    await expect.element(menu).not.toBeInTheDocument();
  });
});

const FILES_SURFACE: RightPanelSurface = { id: "files", kind: "files" };

describe("narrow-screen sheet tab reorder vs swipe-to-dismiss", () => {
  async function withViewport(width: number, height: number): Promise<AsyncDisposable> {
    const previous = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    return {
      async [Symbol.asyncDispose]() {
        await page.viewport(previous.width, previous.height);
      },
    };
  }

  function SheetHarness(props: { readonly onClose: () => void }) {
    const [open, setOpen] = useState(true);
    const [orderedSurfaces, setOrderedSurfaces] = useState<readonly RightPanelSurface[]>([
      BROWSER_SURFACE,
      DIFF_SURFACE,
      FILES_SURFACE,
    ]);
    const baseProps = panel(BROWSER_SURFACE).props as RightPanelTabsProps;
    const handleMove: NonNullable<RightPanelTabsProps["onMoveSurfaces"]> = (
      surfaceIds,
      targetId,
    ) => {
      setOrderedSurfaces((current) => {
        const fromIndex = current.findIndex((surface) => surface.id === surfaceIds[0]);
        const toIndex = current.findIndex((surface) => surface.id === targetId);
        if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return current;
        const next = [...current];
        const [moved] = next.splice(fromIndex, 1);
        if (!moved) return current;
        next.splice(toIndex, 0, moved);
        return next;
      });
    };
    return (
      <RightPanelSheet
        animationDurationMs={0}
        open={open}
        onClose={() => {
          props.onClose();
          setOpen(false);
        }}
      >
        <RightPanelTabs
          {...baseProps}
          mode="sheet"
          open={open}
          surfaces={orderedSurfaces}
          activeSurfaceId={orderedSurfaces[0]?.id ?? null}
          onMoveSurfaces={handleMove}
        >
          <div data-testid="sheet-blank-body" className="h-full w-full" />
        </RightPanelTabs>
      </RightPanelSheet>
    );
  }

  it("reorders tabs horizontally without dismissing the sheet, while dragging blank area still dismisses it", async () => {
    await using _viewport = await withViewport(390, 844);
    const onClose = vi.fn();
    await using _screen = await render(<SheetHarness onClose={onClose} />);

    const sheetPopup = document.querySelector<HTMLElement>('[data-slot="sheet-popup"]')!;
    await expect.element(page.elementLocator(sheetPopup)).toBeVisible();

    const readTabOrder = () =>
      [...sheetPopup.querySelectorAll<HTMLElement>("[data-active-tab]")].map((tab) =>
        tab.textContent?.trim(),
      );
    expect(readTabOrder()).toEqual(["Browser", "Diff", "Files"]);

    const browserTab = sheetPopup.querySelectorAll<HTMLElement>("[data-active-tab]")[0]!;
    const filesTab = sheetPopup.querySelectorAll<HTMLElement>("[data-active-tab]")[2]!;
    const popupRect = sheetPopup.getBoundingClientRect();
    const browserRect = browserTab.getBoundingClientRect();
    const filesRect = filesTab.getBoundingClientRect();
    const popupLocator = page.elementLocator(sheetPopup);

    // Drag the first tab horizontally past the third tab (a long rightward drag on a right sheet).
    const startX = Math.round(browserRect.left - popupRect.left + browserRect.width / 2);
    const tabY = Math.round(browserRect.top - popupRect.top + browserRect.height / 2);
    const targetX = Math.round(filesRect.right - popupRect.left - 4);
    await userEvent.hover(popupLocator, { position: { x: startX, y: tabY } });
    await commands.pointerDown();
    await userEvent.hover(popupLocator, { position: { x: startX + 16, y: tabY } });
    await userEvent.hover(popupLocator, {
      position: { x: Math.round((startX + targetX) / 2), y: tabY },
    });
    await userEvent.hover(popupLocator, { position: { x: targetX, y: tabY } });
    await commands.pointerUp();

    await vi.waitFor(() => {
      expect(readTabOrder()).toEqual(["Diff", "Files", "Browser"]);
    });
    expect(onClose).not.toHaveBeenCalled();
    await expect.element(page.elementLocator(sheetPopup)).toBeVisible();

    // Dragging blank area inside the sheet still dismisses it.
    const blankBody = page.getByTestId("sheet-blank-body");
    const bodyRect = blankBody.element().getBoundingClientRect();
    const bodyY = Math.round(bodyRect.height / 2);
    await userEvent.hover(blankBody, { position: { x: 24, y: bodyY } });
    await commands.pointerDown();
    await userEvent.hover(blankBody, { position: { x: 80, y: bodyY } });
    await userEvent.hover(blankBody, {
      position: { x: Math.round(bodyRect.width * 0.7), y: bodyY },
    });
    await commands.pointerUp();

    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
  });
});

describe("preview file tab context menu", () => {
  it("offers Keep open on preview file tabs and omits it on kept file tabs", async () => {
    showContextMenu.mockReset();
    const previewFile: RightPanelSurface = {
      id: "file:src/preview.ts",
      kind: "file",
      relativePath: "src/preview.ts",
      revealLine: null,
      revealRequestId: 1,
      tabMode: "preview",
    };
    const keptFile: RightPanelSurface = {
      id: "file:src/kept.ts",
      kind: "file",
      relativePath: "src/kept.ts",
      revealLine: null,
      revealRequestId: 2,
    };
    const onKeepFile = vi.fn();
    await using screen = await render(
      <RightPanelTabs
        {...(panel(previewFile).props as RightPanelTabsProps)}
        surfaces={[previewFile, keptFile]}
        activeSurfaceId={previewFile.id}
        onKeepFile={onKeepFile}
      >
        {null}
      </RightPanelTabs>,
    );

    showContextMenu.mockResolvedValueOnce("keep-open");
    await act(async () => {
      screen
        .getByRole("button", { name: "preview.ts" })
        .element()
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => {
      expect(onKeepFile).toHaveBeenCalledWith("src/preview.ts");
    });
    const previewItems = showContextMenu.mock.calls[0]?.[0] as Array<{ id: string; label: string }>;
    expect(previewItems).toContainEqual({ id: "keep-open", label: "Keep open" });

    showContextMenu.mockResolvedValueOnce(null);
    await act(async () => {
      screen
        .getByRole("button", { name: "kept.ts" })
        .element()
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => {
      expect(showContextMenu).toHaveBeenCalledTimes(2);
    });
    const keptItems = showContextMenu.mock.calls[1]?.[0] as Array<{ id: string; label: string }>;
    expect(keptItems.some((item) => item.id === "keep-open")).toBe(false);
  });
});
