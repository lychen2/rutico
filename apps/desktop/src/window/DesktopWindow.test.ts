import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import {
  DEFAULT_CLIENT_SETTINGS,
  DesktopSnapShotId,
  type ClientSettings,
  type LinuxPortalAppearance,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import * as Electron from "electron";
import { vi } from "vite-plus/test";

vi.mock("electron", async (importOriginal) => ({
  ...(await importOriginal<typeof import("electron")>()),
  session: {
    fromPartition: vi.fn(() => ({
      getUserAgent: vi.fn(() => "Mozilla/5.0 Electron/41.5.0 t3code/1.2.3"),
      setPermissionRequestHandler: vi.fn(),
      setUserAgent: vi.fn(),
    })),
  },
  screen: {
    getCursorScreenPoint: vi.fn<() => Electron.Point>(() => ({ x: 0, y: 0 })),
    getDisplayNearestPoint: vi.fn<(point: Electron.Point) => Pick<Electron.Display, "workArea">>(
      () => ({ workArea: { x: 0, y: 24, width: 1920, height: 1056 } }),
    ),
    getAllDisplays: vi.fn(() => [
      {
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      },
    ]),
    getDisplayMatching: vi.fn(() => ({
      scaleFactor: 1.5,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workAreaSize: { width: 1024, height: 1040 },
    })),
  },
}));

import * as DesktopAssets from "../app/DesktopAssets.ts";
import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopPrimaryPaste from "../app/DesktopPrimaryPaste.ts";
import * as DesktopState from "../app/DesktopState.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as DesktopRendererHistory from "../telemetry/DesktopRendererHistory.ts";
import * as ElectronMenu from "../electron/ElectronMenu.ts";
import * as ElectronShell from "../electron/ElectronShell.ts";
import * as ElectronTheme from "../electron/ElectronTheme.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import {
  LINUX_PORTAL_APPEARANCE_CHANNEL,
  LINUX_WINDOW_STATE_CHANNEL,
  MENU_ACTION_CHANNEL,
  SNAP_SHOT_EVENT_CHANNEL,
  WINDOW_ZOOM_STATE_CHANNEL,
} from "../ipc/channels.ts";
import { resolveLinuxDesktopSessionInfo } from "../app/DesktopEarlyElectronStartup.ts";
import * as DesktopServerExposure from "../backend/DesktopServerExposure.ts";
import * as DesktopWindow from "./DesktopWindow.ts";
import {
  PASSKEY_BRIDGE_ARGUMENT,
  PRIMARY_PASTE_DISABLED_ARGUMENT,
} from "../preview/GuestProtocol.ts";
import * as PreviewManager from "../preview/Manager.ts";
import * as PreviewPasskeys from "../preview/Passkeys.ts";

const environmentInput = {
  dirname: "/repo/apps/desktop/dist-electron",
  homeDirectory: "/Users/alice",
  platform: "darwin",
  processArch: "arm64",
  appVersion: "1.2.3",
  appPath: "/repo",
  isPackaged: false,
  resourcesPath: "/repo/resources",
  runningUnderArm64Translation: false,
} satisfies DesktopEnvironment.MakeDesktopEnvironmentInput;

function makeFakeBrowserWindow() {
  const windowListeners = new Map<string, (...args: readonly unknown[]) => void>();
  const webContentsListeners = new Map<string, (...args: readonly unknown[]) => void>();
  let zoomLevel = 0;
  const webContents = {
    id: 1,
    session: {
      setPermissionRequestHandler: vi.fn(),
      availableSpellCheckerLanguages: ["en-GB", "en-US"],
      getSpellCheckerLanguages: vi.fn(() => ["en-US"]),
      setSpellCheckerLanguages: vi.fn(),
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
      },
    },
    copyImageAt: vi.fn(),
    executeJavaScript: vi.fn((_script: string): Promise<unknown> => Promise.resolve()),
    focus: vi.fn(),
    insertCSS: vi.fn((_css: string) => Promise.resolve("")),
    isDestroyed: vi.fn(() => false),
    getURL: vi.fn(() => "t3code-dev://app/"),
    getZoomLevel: vi.fn(() => zoomLevel),
    getZoomFactor: vi.fn(() => 1.2 ** zoomLevel),
    setZoomLevel: vi.fn((level: number) => {
      zoomLevel = level;
    }),
    isLoadingMainFrame: vi.fn(() => false),
    navigationHistory: {
      canGoBack: vi.fn(() => true),
      canGoForward: vi.fn(() => true),
      goBack: vi.fn(),
      goForward: vi.fn(),
    },
    on: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      webContentsListeners.set(eventName, listener);
    }),
    once: vi.fn<(eventName: string, listener: (...args: readonly unknown[]) => void) => void>(),
    openDevTools: vi.fn(),
    reload: vi.fn(),
    reloadIgnoringCache: vi.fn(),
    replaceMisspelling: vi.fn(),
    send: vi.fn(),
    setBackgroundThrottling: vi.fn(),
    setIgnoreMenuShortcuts: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    toggleDevTools: vi.fn(),
  };

  const window = {
    close: vi.fn(),
    focus: vi.fn(),
    getBackgroundColor: vi.fn(() => "#000000"),
    getBounds: vi.fn(() => ({ x: 0, y: 0, width: 1100, height: 780 })),
    getNormalBounds: vi.fn(() => ({ x: 0, y: 0, width: 1100, height: 780 })),
    isDestroyed: vi.fn(() => false),
    isFocused: vi.fn(() => true),
    isFullScreen: vi.fn(() => false),
    isMaximized: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    isVisible: vi.fn(() => true),
    loadURL: vi.fn<(url: string) => Promise<void>>(() => Promise.resolve()),
    maximize: vi.fn(),
    on: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      windowListeners.set(eventName, listener);
    }),
    once: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      windowListeners.set(eventName, listener);
    }),
    restore: vi.fn(),
    setBackgroundColor: vi.fn(),
    setBackgroundMaterial: vi.fn(),
    setAutoHideCursor: vi.fn(),
    setFullScreen: vi.fn(),
    setOpacity: vi.fn(),
    setTitle: vi.fn(),
    setTitleBarOverlay: vi.fn(),
    setVibrancy: vi.fn(),
    setWindowButtonPosition: vi.fn(),
    show: vi.fn(),
    webContents,
  };

  return {
    window: window as unknown as Electron.BrowserWindow,
    getBounds: window.getBounds,
    getNormalBounds: window.getNormalBounds,
    executeJavaScript: webContents.executeJavaScript,
    insertCSS: webContents.insertCSS,
    isDestroyed: window.isDestroyed,
    isFocused: window.isFocused,
    isFullScreen: window.isFullScreen,
    isMaximized: window.isMaximized,
    isMinimized: window.isMinimized,
    loadURL: window.loadURL,
    maximize: window.maximize,
    openDevTools: webContents.openDevTools,
    reload: webContents.reload,
    reloadIgnoringCache: webContents.reloadIgnoringCache,
    toggleDevTools: webContents.toggleDevTools,
    navigationHistory: webContents.navigationHistory,
    setIgnoreMenuShortcuts: webContents.setIgnoreMenuShortcuts,
    send: webContents.send,
    setZoomLevel: webContents.setZoomLevel,
    setWindowButtonPosition: window.setWindowButtonPosition,
    setBackgroundThrottling: webContents.setBackgroundThrottling,
    setBackgroundMaterial: window.setBackgroundMaterial,
    setAutoHideCursor: window.setAutoHideCursor,
    setFullScreen: window.setFullScreen,
    setOpacity: window.setOpacity,
    setVibrancy: window.setVibrancy,
    webContentsListeners,
    webContentsOnce: webContents.once,
    windowListeners,
  };
}

const layerDesktopClientSettings = Layer.mock(DesktopClientSettings.DesktopClientSettings)({
  get: Effect.succeedNone,
});

const layerElectronApp = Layer.mock(ElectronApp.ElectronApp)({
  quit: Effect.void,
  preferredSystemLanguages: Effect.succeed(["en-US"]),
});

const layerDesktopAssets = Layer.succeed(DesktopAssets.DesktopAssets, {
  iconPaths: Effect.succeed({
    ico: Option.none<string>(),
    icns: Option.none<string>(),
    png: Option.none<string>(),
  }),
  resolveResourcePath: () => Effect.succeed(Option.none<string>()),
} satisfies DesktopAssets.DesktopAssets["Service"]);

const layerDesktopServerExposure = Layer.succeed(DesktopServerExposure.DesktopServerExposure, {
  getState: Effect.die("unexpected getState"),
  backendConfig: Effect.succeed({
    port: 3773,
    bindHost: "127.0.0.1",
    httpBaseUrl: new URL("http://127.0.0.1:3773"),
    tailscaleServeEnabled: false,
    tailscaleServePort: 443,
  }),
  configureFromSettings: () => Effect.die("unexpected configureFromSettings"),
  setMode: () => Effect.die("unexpected setMode"),
  setTailscaleServeEnabled: () => Effect.die("unexpected setTailscaleServeEnabled"),
  getAdvertisedEndpoints: Effect.die("unexpected getAdvertisedEndpoints"),
} satisfies DesktopServerExposure.DesktopServerExposure["Service"]);

const layerElectronTheme = Layer.succeed(ElectronTheme.ElectronTheme, {
  shouldUseDarkColors: Effect.succeed(false),
  setSource: () => Effect.void,
  onUpdated: () => Effect.void,
  linuxPortalAppearance: Effect.succeed(null),
  onLinuxPortalAppearanceChange: () => Effect.void,
} satisfies ElectronTheme.ElectronTheme["Service"]);

const layerDesktopEnvironmentFor = (platform: NodeJS.Platform) =>
  DesktopEnvironment.layer({ ...environmentInput, platform }).pipe(
    Layer.provide(
      Layer.mergeAll(
        NodeServices.layer,
        DesktopConfig.layerTest({
          T3CODE_PORT: "3773",
          VITE_DEV_SERVER_URL: "http://127.0.0.1:5733",
        }),
      ),
    ),
  );

const layerDesktopEnvironment = layerDesktopEnvironmentFor(environmentInput.platform);

const desktopWindowBoundsEquivalence = Schema.toEquivalence(
  DesktopAppSettings.DesktopWindowBoundsSchema,
);

function layerTest(input: {
  readonly window: Electron.BrowserWindow;
  readonly createCount: Ref.Ref<number>;
  readonly mainWindow: Ref.Ref<Option.Option<Electron.BrowserWindow>>;
  readonly createdWindowOptions?: Electron.BrowserWindowConstructorOptions[];
  readonly clientSettings?: Option.Option<ClientSettings>;
  readonly clientSettingsRef?: Ref.Ref<Option.Option<ClientSettings>>;
  readonly desktopSettings?: DesktopAppSettings.DesktopSettings;
  readonly mainWindowBoundsUpdates?: DesktopAppSettings.DesktopWindowBounds[];
  readonly mainWindowMaximizedUpdates?: boolean[];
  readonly beforeMainWindowBoundsUpdate?: (
    bounds: DesktopAppSettings.DesktopWindowBounds,
  ) => Effect.Effect<void>;
  readonly setPreviewMainWindow?: (window: Electron.BrowserWindow) => Effect.Effect<void>;
  readonly destroyAll?: Effect.Effect<void>;
  readonly onWindowCreate?: Effect.Effect<void>;
  readonly openedExternalUrls?: unknown[];
  readonly onCopyText?: (text: string) => Effect.Effect<void>;
  readonly onPopupTemplate?: (input: ElectronMenu.ElectronMenuTemplateInput) => Effect.Effect<void>;
  readonly previewZoomReapplies?: number[];
  readonly onReveal?: (window: Electron.BrowserWindow) => void;
  readonly focusedWindow?: Electron.BrowserWindow;
  readonly fallbackWindow?: Electron.BrowserWindow;
  readonly platform?: NodeJS.Platform;
  readonly appearanceWindows?: ReadonlyArray<{
    readonly window: Electron.BrowserWindow;
    readonly titleBarOverlay: boolean;
  }>;
  readonly primaryPasteEnabled?: boolean;
  readonly previewPasskeyBridgeEnabled?: boolean;
  readonly linuxPortalAppearance?: Effect.Effect<LinuxPortalAppearance | null>;
}) {
  let desktopSettings = input.desktopSettings ?? DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS;
  const layerDesktopAppSettings = Layer.succeed(DesktopAppSettings.DesktopAppSettings, {
    get: Effect.sync(() => desktopSettings),
    load: Effect.sync(() => desktopSettings),
    setMainWindowBounds: (bounds, isMaximized) =>
      Effect.gen(function* () {
        if (input.beforeMainWindowBoundsUpdate) {
          yield* input.beforeMainWindowBoundsUpdate(bounds);
        }
        const changed =
          desktopSettings.mainWindowBounds === null ||
          !desktopWindowBoundsEquivalence(desktopSettings.mainWindowBounds, bounds) ||
          desktopSettings.mainWindowMaximized !== isMaximized;
        if (changed) {
          desktopSettings = {
            ...desktopSettings,
            mainWindowBounds: bounds,
            mainWindowMaximized: isMaximized,
          };
          input.mainWindowBoundsUpdates?.push(bounds);
          input.mainWindowMaximizedUpdates?.push(isMaximized);
        }
        return { settings: desktopSettings, changed };
      }),
    setServerExposureMode: () => Effect.die("unexpected server exposure update"),
    setTailscaleServe: () => Effect.die("unexpected Tailscale Serve update"),
    setUpdateChannel: () => Effect.die("unexpected update channel change"),
    setWslBackendEnabled: () => Effect.die("unexpected WSL backend toggle"),
    setWslDistro: () => Effect.die("unexpected WSL distro change"),
    setWslOnly: () => Effect.die("unexpected WSL-only toggle"),
    setCustomFrontend: () => Effect.die("unexpected custom frontend change"),
    setLocalEnvironmentEnabled: () => Effect.die("unexpected local environment toggle"),
    applyWslWindowsFallback: Effect.die("unexpected WSL Windows fallback"),
    applyWslWindowsFallbackInMemory: Effect.die("unexpected WSL Windows fallback"),
  } satisfies DesktopAppSettings.DesktopAppSettings["Service"]);

  const layerElectronWindow = Layer.succeed(ElectronWindow.ElectronWindow, {
    create: (options) =>
      Effect.sync(() => {
        input.createdWindowOptions?.push(options);
      }).pipe(
        Effect.andThen(Ref.update(input.createCount, (count) => count + 1)),
        Effect.andThen(input.onWindowCreate ?? Effect.void),
        Effect.as(input.window),
      ),
    main: Ref.get(input.mainWindow),
    currentMainOrFirst: Ref.get(input.mainWindow).pipe(
      Effect.map(Option.orElse(() => Option.fromNullishOr(input.fallbackWindow ?? null))),
    ),
    focusedMainOrFirst:
      input.focusedWindow === undefined
        ? Ref.get(input.mainWindow)
        : Effect.succeedSome(input.focusedWindow),
    setMain: (window) => Ref.set(input.mainWindow, Option.some(window)),
    clearMain: () => Ref.set(input.mainWindow, Option.none()),
    prepareReveal: () => Effect.succeed(false),
    reveal: (window) => Effect.sync(() => input.onReveal?.(window)),
    sendAll: () => Effect.void,
    destroyAll: input.destroyAll ?? Effect.void,
    syncAllAppearance: (sync) =>
      input.appearanceWindows === undefined
        ? sync(input.window, { titleBarOverlay: true })
        : Effect.forEach(
            input.appearanceWindows,
            ({ window, titleBarOverlay }) => sync(window, { titleBarOverlay }),
            { discard: true },
          ),
  } satisfies ElectronWindow.ElectronWindow["Service"]);

  return DesktopWindow.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        layerDesktopAssets,
        Layer.succeed(DesktopRendererHistory.DesktopRendererHistory, {
          register: () => Effect.void,
          recordMetrics: () => Effect.void,
          shutdown: Effect.void,
        }),
        input.platform === undefined
          ? layerDesktopEnvironment
          : layerDesktopEnvironmentFor(input.platform),
        layerDesktopAppSettings,
        input.clientSettingsRef !== undefined
          ? Layer.mock(DesktopClientSettings.DesktopClientSettings)({
              get: Ref.get(input.clientSettingsRef),
            })
          : input.clientSettings === undefined
            ? layerDesktopClientSettings
            : Layer.mock(DesktopClientSettings.DesktopClientSettings)({
                get: Effect.succeed(input.clientSettings),
              }),
        layerDesktopServerExposure,
        DesktopState.layer,
        layerElectronApp,
        Layer.succeed(ElectronMenu.ElectronMenu, {
          pasteAndMatchStyle: Effect.void,
          setApplicationMenu: () => Effect.void,
          showContextMenu: () => Effect.succeedNone,
          popupTemplate: input.onPopupTemplate ?? (() => Effect.void),
        }),
        Layer.succeed(ElectronShell.ElectronShell, {
          openExternal: (url) =>
            Effect.sync(() => {
              input.openedExternalUrls?.push(url);
              return true;
            }),
          openSystemSettings: () => Effect.succeed(true),
          copyText: input.onCopyText ?? (() => Effect.void),
          showItemInFolder: () => Effect.void,
        } satisfies ElectronShell.ElectronShell["Service"]),
        input.linuxPortalAppearance === undefined
          ? layerElectronTheme
          : Layer.succeed(ElectronTheme.ElectronTheme, {
              shouldUseDarkColors: Effect.succeed(false),
              setSource: () => Effect.void,
              onUpdated: () => Effect.void,
              linuxPortalAppearance: input.linuxPortalAppearance,
              onLinuxPortalAppearanceChange: () => Effect.void,
            } satisfies ElectronTheme.ElectronTheme["Service"]),
        layerElectronWindow,
        Layer.succeed(DesktopPrimaryPaste.DesktopPrimaryPaste, {
          enabled: input.primaryPasteEnabled ?? true,
        }),
        Layer.mock(PreviewPasskeys.PreviewPasskeys)({
          bridgeEnabled: input.previewPasskeyBridgeEnabled ?? false,
          installSessionHandlers: () => {},
          attachGuest: () => () => {},
        }),
        Layer.mock(PreviewManager.PreviewManager)({
          getBrowserSession: () => Effect.succeed({} as Electron.Session),
          setMainWindow: input.setPreviewMainWindow ?? (() => Effect.void),
          prepareWebview: () => Effect.void,
          isBrowserPartition: (partition) => partition.startsWith("persist:t3code-preview-"),
          getBrowserPartition: () => Effect.succeed("persist:t3code-preview-test"),
          reapplyZoom: () =>
            Effect.sync(() => {
              input.previewZoomReapplies?.push(input.window.webContents.getZoomLevel());
            }),
        }),
      ),
    ),
    Layer.merge(DesktopState.layer),
  );
}

const makeSplashScenario = (
  createOutcomes: readonly (Electron.BrowserWindow | null)[],
  platform: NodeJS.Platform = environmentInput.platform,
) =>
  Effect.gen(function* () {
    const createdWindows = yield* Ref.make<Electron.BrowserWindow[]>([]);
    const createCalls = yield* Ref.make(0);
    const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
    const revealedWindows = yield* Ref.make<Electron.BrowserWindow[]>([]);
    const fallbackWindow = createOutcomes.find(
      (window): window is Electron.BrowserWindow => window !== null,
    );

    const currentMainOrFirst = Effect.gen(function* () {
      const registered = yield* Ref.get(mainWindow);
      if (Option.isSome(registered)) {
        return registered;
      }
      const created = yield* Ref.get(createdWindows);
      return Option.fromNullishOr(created[0] ?? null);
    });

    const electronWindowShape = {
      create: () =>
        Effect.gen(function* () {
          const index = yield* Ref.getAndUpdate(createCalls, (count) => count + 1);
          const outcome = createOutcomes[index] ?? null;
          if (outcome === null) {
            return yield* new ElectronWindow.ElectronWindowCreateError({
              options: {
                title: null,
                width: null,
                height: null,
                minWidth: null,
                minHeight: null,
                show: null,
                modal: null,
                frame: null,
                transparent: null,
                backgroundColor: null,
                webPreferences: {
                  preload: null,
                  partition: null,
                  backgroundThrottling: null,
                  sandbox: null,
                  contextIsolation: null,
                  nodeIntegration: null,
                  webviewTag: null,
                },
              },
              cause: new Error("simulated window-open failure"),
            });
          }
          yield* Ref.update(createdWindows, (windows) => [...windows, outcome]);
          return outcome;
        }),
      main: Ref.get(mainWindow),
      currentMainOrFirst,
      focusedMainOrFirst: currentMainOrFirst,
      setMain: (window) => Ref.set(mainWindow, Option.some(window)),
      clearMain: () => Ref.set(mainWindow, Option.none()),
      prepareReveal: () => Effect.succeed(false),
      reveal: (window) => Ref.update(revealedWindows, (windows) => [...windows, window]),
      sendAll: () => Effect.void,
      destroyAll: Effect.void,
      syncAllAppearance: (sync) =>
        fallbackWindow ? sync(fallbackWindow, { titleBarOverlay: true }) : Effect.void,
    } satisfies ElectronWindow.ElectronWindow["Service"];

    const layer = DesktopWindow.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          layerDesktopAssets,
          Layer.succeed(DesktopRendererHistory.DesktopRendererHistory, {
            register: () => Effect.void,
            recordMetrics: () => Effect.void,
            shutdown: Effect.void,
          }),
          layerDesktopEnvironmentFor(platform),
          DesktopAppSettings.layerTest(),
          layerDesktopClientSettings,
          layerDesktopServerExposure,
          DesktopState.layer,
          layerElectronApp,
          Layer.succeed(ElectronMenu.ElectronMenu, {
            pasteAndMatchStyle: Effect.void,
            setApplicationMenu: () => Effect.void,
            showContextMenu: () => Effect.succeedNone,
            popupTemplate: () => Effect.void,
          }),
          Layer.succeed(ElectronShell.ElectronShell, {
            openExternal: () => Effect.succeed(true),
            openSystemSettings: () => Effect.succeed(true),
            copyText: () => Effect.void,
            showItemInFolder: () => Effect.void,
          } satisfies ElectronShell.ElectronShell["Service"]),
          layerElectronTheme,
          Layer.succeed(ElectronWindow.ElectronWindow, electronWindowShape),
          Layer.succeed(DesktopPrimaryPaste.DesktopPrimaryPaste, { enabled: true }),
          Layer.mock(PreviewPasskeys.PreviewPasskeys)({
            bridgeEnabled: false,
            installSessionHandlers: () => {},
            attachGuest: () => () => {},
          }),
          Layer.mock(PreviewManager.PreviewManager)({
            getBrowserSession: () => Effect.succeed({} as Electron.Session),
            setMainWindow: () => Effect.void,
            isBrowserPartition: (partition) => partition.startsWith("persist:t3code-preview-"),
            getBrowserPartition: () => Effect.succeed("persist:t3code-preview-test"),
          }),
        ),
      ),
      Layer.merge(DesktopState.layer),
    );

    return { layer, createCalls, mainWindow, revealedWindows } as const;
  });

const captureOne = DesktopSnapShotId.make("11111111-1111-4111-8111-111111111111");
const captureTwo = DesktopSnapShotId.make("22222222-2222-4222-8222-222222222222");

describe("DesktopWindow", () => {
  it("restores bounds only when the window fits within a connected display", () => {
    const persistedBounds = { x: 2040, y: 80, width: 1320, height: 880 };
    const displays = [
      { x: 0, y: 0, width: 1920, height: 1080 },
      { x: 1920, y: 0, width: 2560, height: 1440 },
    ];

    assert.deepEqual(
      DesktopWindow.resolveInitialMainWindowBounds(persistedBounds, displays),
      persistedBounds,
    );
    assert.deepEqual(
      DesktopWindow.resolveInitialMainWindowBounds(persistedBounds, [displays[0]!]),
      DesktopAppSettings.DEFAULT_MAIN_WINDOW_SIZE,
    );
  });

  it("rejects renderer navigations whose origin only serializes as null", () => {
    for (const applicationUrl of ["t3code://app/", "t3code-dev://app/"]) {
      assert.isTrue(
        DesktopWindow.isSameOriginRendererNavigation({
          applicationUrl,
          navigationUrl: `${applicationUrl}threads?id=1#latest`,
        }),
        applicationUrl,
      );
    }
    for (const navigationUrl of [
      "t3code://other/",
      "t3code://app.example/",
      "t3code://app:8080/",
      "t3code://user@other/",
      "t3code:app",
      "t3code-dev://app/",
      "file:///etc/passwd",
      "data:text/html,<p>hi</p>",
      "javascript:alert(1)",
      "about:blank",
      "blob:t3code://app/0b5e2c4a",
    ]) {
      assert.isFalse(
        DesktopWindow.isSameOriginRendererNavigation({
          applicationUrl: "t3code://app/",
          navigationUrl,
        }),
        navigationUrl,
      );
    }
    assert.isFalse(
      DesktopWindow.isSameOriginRendererNavigation({
        applicationUrl: "data:text/html,app",
        navigationUrl: "data:text/html,other",
      }),
    );
  });

  it.effect(
    "opens and reopens the window without backend readiness when local execution is disabled",
    () =>
      Effect.gen(function* () {
        const fakeWindow = makeFakeBrowserWindow();
        const createCount = yield* Ref.make(0);
        const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
        const layer = layerTest({
          window: fakeWindow.window,
          createCount,
          mainWindow,
          createdWindowOptions: [],
          desktopSettings: {
            ...DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS,
            localEnvironmentEnabled: false,
          },
        });
        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.createMainIfBackendReady;
          assert.equal(yield* Ref.get(createCount), 1);
          yield* Ref.set(mainWindow, Option.none());
          yield* desktopWindow.activate;
          assert.equal(yield* Ref.get(createCount), 2);
          yield* Ref.set(mainWindow, Option.none());
          yield* desktopWindow.dispatchMenuAction("new-thread");
          assert.equal(yield* Ref.get(createCount), 3);
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect.each(["renderer", "backend"] as const)(
    "reveals the painted boot shell when %s becomes ready first",
    (first) =>
      Effect.gen(function* () {
        const fake = makeFakeBrowserWindow();
        const createCount = yield* Ref.make(0);
        const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
        const reveal = vi.fn();
        const painted = Promise.withResolvers<void>();
        yield* Effect.gen(function* () {
          const windows = yield* DesktopWindow.DesktopWindow;
          yield* windows.ensureMain;
          assert.equal(fake.loadURL.mock.calls.length, 1);
          yield* windows.activate;
          yield* windows.revealOrCreateMain;
          yield* windows.dispatchMenuAction("open-settings");
          assert.equal(reveal.mock.calls.length, 0);
          if (first === "backend") {
            yield* windows.handleBackendReady(new URL("http://127.0.0.1:3773"));
            assert.equal(reveal.mock.calls.length, 0);
          }
          fake.windowListeners.get("ready-to-show")?.();
          yield* Effect.promise(() => painted.promise);
          assert.equal(reveal.mock.calls.length, 1);
          yield* windows.handleBackendReady(new URL("http://127.0.0.1:3773"));
          assert.equal(yield* Ref.get(createCount), 1);
          assert.equal(reveal.mock.calls.length, 1);
          yield* windows.handleBackendNotReady;
          yield* windows.activate;
          assert.equal(reveal.mock.calls.length, 2);
        }).pipe(
          Effect.provide(
            layerTest({
              window: fake.window,
              createCount,
              mainWindow,
              onReveal: () => {
                reveal();
                painted.resolve();
              },
            }),
          ),
        );
      }),
  );

  it.effect("leaves Cmd+W to the renderer and blocks repeated presses", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        const beforeInput = fakeWindow.webContentsListeners.get("before-input-event");
        if (!beforeInput) {
          return yield* Effect.die("before-input-event listener was not registered");
        }

        let prevented = false;
        const event = { preventDefault: () => (prevented = true) };
        const input = {
          type: "keyDown",
          isAutoRepeat: true,
          key: "W",
          meta: true,
          control: false,
          alt: false,
          shift: false,
        };
        beforeInput(event, input);
        assert.isTrue(prevented);

        prevented = false;
        beforeInput(event, { ...input, isAutoRepeat: false });
        assert.isFalse(prevented);

        prevented = false;
        beforeInput(event, { ...input, meta: false });
        assert.isFalse(prevented);

        assert.deepEqual(
          fakeWindow.setIgnoreMenuShortcuts.mock.calls.map(([ignore]) => ignore),
          [true, true, false],
        );
        beforeInput(event, { ...input, key: "r", isAutoRepeat: false });
        assert.isFalse(fakeWindow.setIgnoreMenuShortcuts.mock.lastCall?.[0]);
      }).pipe(Effect.provide(layer));
    }),
  );

  // Chromium hands the main window's zoom level down to embedded preview
  // guests, so every app zoom has to put the preview browser back at its own
  // zoom or zooming the UI drags the previewed page with it.
  it.effect("zooms main with a focused popup and reapplies preview zoom", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const popup = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const previewZoomReapplies: number[] = [];
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        previewZoomReapplies,
        focusedWindow: popup.window,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        yield* desktopWindow.zoomMain("out");
        yield* desktopWindow.zoomMain("out");
        yield* desktopWindow.zoomMain("in");
        yield* desktopWindow.zoomMain("reset");

        assert.deepEqual(
          fakeWindow.setZoomLevel.mock.calls.map(([level]) => level),
          [-0.5, -1, -0.5, 0],
        );
        assert.deepEqual(previewZoomReapplies, [-0.5, -1, -0.5, 0]);
        assert.equal(popup.setZoomLevel.mock.calls.length, 0);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("routes menu commands to the main window even when a popup has focus", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const popup = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        focusedWindow: popup.window,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        yield* desktopWindow.runMainContentsCommand("reload");
        yield* desktopWindow.runMainContentsCommand("forceReload");
        yield* desktopWindow.runMainContentsCommand("toggleDevTools");
        yield* desktopWindow.dispatchMenuAction("open-settings");

        assert.deepEqual(fakeWindow.send.mock.calls, [["desktop:menu-action", "open-settings"]]);
        assert.equal(popup.send.mock.calls.length, 0);
        assert.equal(fakeWindow.reload.mock.calls.length, 1);
        assert.equal(fakeWindow.reloadIgnoringCache.mock.calls.length, 1);
        assert.equal(fakeWindow.toggleDevTools.mock.calls.length, 1);
        assert.equal(popup.reload.mock.calls.length, 0);
        assert.equal(popup.reloadIgnoringCache.mock.calls.length, 0);
        assert.equal(popup.toggleDevTools.mock.calls.length, 0);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("does not open main or splash windows once quitting has started", () =>
    Effect.gen(function* () {
      const fake = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      yield* Effect.gen(function* () {
        const windows = yield* DesktopWindow.DesktopWindow;
        const state = yield* DesktopState.DesktopState;
        yield* Ref.set(state.quitting, true);

        yield* windows.showConnectingSplash;
        yield* windows.handleBackendReady(new URL("http://127.0.0.1:3773"));
        yield* windows.activate;
        yield* windows.dispatchMenuAction("open-settings");
        for (const creation of [
          windows.createMain,
          windows.ensureMain,
          windows.revealOrCreateMain,
        ]) {
          assert.isTrue(Exit.isFailure(yield* Effect.exit(creation)));
        }

        assert.equal(yield* Ref.get(createCount), 0);
        assert.isTrue(Option.isNone(yield* Ref.get(mainWindow)));
        assert.equal(fake.send.mock.calls.length, 0);
      }).pipe(Effect.provide(layerTest({ window: fake.window, createCount, mainWindow })));
    }),
  );

  it.effect("persists normal bounds and state for a maximized window", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      fakeWindow.isMaximized.mockReturnValue(true);
      fakeWindow.getBounds.mockReturnValue({ x: 0, y: 0, width: 1920, height: 1080 });
      fakeWindow.getNormalBounds.mockReturnValue({ x: 220, y: 140, width: 1380, height: 920 });
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const mainWindowBoundsUpdates: DesktopAppSettings.DesktopWindowBounds[] = [];
      const mainWindowMaximizedUpdates: boolean[] = [];
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        mainWindowBoundsUpdates,
        mainWindowMaximizedUpdates,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        const close = fakeWindow.windowListeners.get("close");
        if (!close) {
          return yield* Effect.die("window close listener was not registered");
        }
        close();
        yield* Effect.promise(() => Promise.resolve());

        assert.deepEqual(mainWindowBoundsUpdates, [{ x: 220, y: 140, width: 1380, height: 920 }]);
        assert.deepEqual(mainWindowMaximizedUpdates, [true]);
        assert.equal(fakeWindow.getNormalBounds.mock.calls.length, 1);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect.each([{ normal: "on display 1", width: 1920, height: 1080, x: 220 }])(
    "persists bounds on the display a maximized window was moved to ($width x $height, normal $normal)",
    ({ width, height, x }) =>
      Effect.gen(function* () {
        const displayOne = { x: 0, y: 0, width: 1920, height: 1080 };
        const displayTwo = { x: 1920, y: 0, width, height };
        const getAllDisplays = vi.mocked(Electron.screen.getAllDisplays);
        getAllDisplays.mockReturnValue([
          { bounds: displayOne, workArea: displayOne },
          { bounds: displayTwo, workArea: displayTwo },
        ] as unknown as Electron.Display[]);
        const fakeWindow = makeFakeBrowserWindow();
        fakeWindow.isMaximized.mockReturnValue(true);
        fakeWindow.getBounds.mockReturnValue(displayTwo);
        fakeWindow.getNormalBounds.mockReturnValue({ x, y: 140, width: 1380, height: 920 });
        const createCount = yield* Ref.make(0);
        const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
        const mainWindowBoundsUpdates: DesktopAppSettings.DesktopWindowBounds[] = [];
        const mainWindowMaximizedUpdates: boolean[] = [];
        const layer = layerTest({
          window: fakeWindow.window,
          createCount,
          mainWindow,
          mainWindowBoundsUpdates,
          mainWindowMaximizedUpdates,
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

          const move = fakeWindow.windowListeners.get("move");
          if (!move) {
            return yield* Effect.die("window move listener was not registered");
          }
          move();
          yield* TestClock.adjust(500);
          yield* Effect.promise(() => Promise.resolve());

          const persisted = mainWindowBoundsUpdates.at(-1);
          assert.isDefined(persisted, "maximized window bounds were not persisted");
          const persistedDisplay = [displayOne, displayTwo].findIndex(
            (display) =>
              persisted.x >= display.x &&
              persisted.y >= display.y &&
              persisted.x + persisted.width <= display.x + display.width &&
              persisted.y + persisted.height <= display.y + display.height,
          );
          assert.equal(
            persistedDisplay,
            1,
            `window maximized on display 2 persisted bounds ${JSON.stringify(persisted)}, which restore on display ${persistedDisplay + 1}`,
          );
          assert.deepEqual(mainWindowMaximizedUpdates, [true]);
        }).pipe(
          Effect.provide(layer),
          Effect.ensuring(Effect.sync(() => getAllDisplays.mockReset())),
        );
      }),
  );

  it.effect(
    "brings the window back after the renderer dies more often than the reload budget",
    () =>
      Effect.gen(function* () {
        const fakeWindow = makeFakeBrowserWindow();
        const createCount = yield* Ref.make(0);
        const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
        const layer = layerTest({ window: fakeWindow.window, createCount, mainWindow });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

          const renderProcessGone = fakeWindow.webContentsListeners.get("render-process-gone");
          if (!renderProcessGone) {
            return yield* Effect.die("render-process-gone listener was not registered");
          }
          for (let crash = 1; crash <= 4; crash++) {
            const loadsBefore = fakeWindow.loadURL.mock.calls.length;
            renderProcessGone({}, { reason: "oom", exitCode: -536870904 });
            yield* TestClock.adjust(crash < 4 ? 1_000 : 60_000);
            yield* Effect.promise(() => Promise.resolve());
            assert.isAbove(
              fakeWindow.loadURL.mock.calls.length,
              loadsBefore,
              `window shows nothing after renderer crash ${crash}`,
            );
          }
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect("updates title bar overlays only on windows created with one", () =>
    Effect.gen(function* () {
      const framed = makeFakeBrowserWindow();
      vi.mocked(framed.window.setTitleBarOverlay).mockImplementation(() => {
        throw new TypeError("Titlebar overlay is not enabled");
      });
      const overlay = makeFakeBrowserWindow();
      const layer = layerTest({
        window: overlay.window,
        createCount: yield* Ref.make(0),
        mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
        platform: "win32",
        clientSettings: Option.some({ ...DEFAULT_CLIENT_SETTINGS, glassOpacity: 100 }),
        appearanceWindows: [
          { window: framed.window, titleBarOverlay: false },
          { window: overlay.window, titleBarOverlay: true },
        ],
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.syncAppearance;
      }).pipe(Effect.provide(layer));

      assert.deepEqual(vi.mocked(framed.window.setBackgroundColor).mock.calls, [
        [DesktopWindow.DEFAULT_WINDOW_BACKGROUND_COLORS.light],
      ]);
      assert.lengthOf(vi.mocked(framed.window.setTitleBarOverlay).mock.calls, 0);
      assert.deepEqual(vi.mocked(overlay.window.setBackgroundColor).mock.calls, [
        [DesktopWindow.DEFAULT_WINDOW_BACKGROUND_COLORS.light],
      ]);
      assert.lengthOf(vi.mocked(overlay.window.setTitleBarOverlay).mock.calls, 1);
    }),
  );

  it("matches initial BrowserWindow backgroundColor to Rutico and persisted themes", () => {
    assert.equal(DesktopWindow.getInitialWindowBackgroundColor(false), "#faf7fd");
    assert.equal(DesktopWindow.getInitialWindowBackgroundColor(true), "#121019");
    assert.equal(DesktopWindow.getInitialWindowBackgroundColor(false, "grove"), "#f3f7f4");
    assert.equal(DesktopWindow.getInitialWindowBackgroundColor(true, "grove"), "#1b2821");
    assert.equal(DesktopWindow.getInitialWindowBackgroundColor(true, "#123456"), "#123456");
    assert.equal(DesktopWindow.getInitialWindowBackgroundColor(true, "unknown-theme"), "#121019");
  });

  it("renders a branded Rutico connecting splash with reduced-motion fallback", () => {
    const darkHtml = decodeURIComponent(
      DesktopWindow.buildConnectingSplashDataUrl(true).replace("data:text/html;charset=utf-8,", ""),
    );
    assert.include(darkHtml, 'viewBox="20 20 88 88"');
    assert.include(darkHtml, "background:#121019");
    assert.include(darkHtml, "@media (prefers-reduced-motion: reduce){.spinner{animation:none;");
    assert.include(darkHtml, "Connecting to WSL…");

    const lightGroveHtml = decodeURIComponent(
      DesktopWindow.buildConnectingSplashDataUrl(false, "grove").replace(
        "data:text/html;charset=utf-8,",
        "",
      ),
    );
    assert.include(lightGroveHtml, "background:#f3f7f4");
    assert.include(darkHtml, "corner-shape:superellipse(1.25)");
    assert.include(darkHtml, "splash-content");
  });

  it.effect(
    "dissolves Linux splash content within a 130ms bound without calling setOpacity and closes immediately under reduced motion",
    () =>
      Effect.gen(function* () {
        const splash = makeFakeBrowserWindow();
        const main = makeFakeBrowserWindow();
        splash.executeJavaScript.mockResolvedValueOnce(true);
        const scenario = yield* makeSplashScenario([splash.window, main.window], "linux");

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.showConnectingSplash;
          yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

          main.windowListeners.get("ready-to-show")?.();
          yield* Effect.promise(() => Promise.resolve());
          yield* Effect.promise(() => Promise.resolve());
          assert.deepEqual(splash.executeJavaScript.mock.calls, [
            [DesktopWindow.LINUX_SPLASH_DISMISS_CONTENT_SCRIPT],
          ]);
          assert.equal(splash.setOpacity.mock.calls.length, 0);
          assert.equal(vi.mocked(splash.window.close).mock.calls.length, 0);

          yield* TestClock.adjust(130);
          yield* Effect.promise(() => Promise.resolve());
          assert.equal(vi.mocked(splash.window.close).mock.calls.length, 1);
        }).pipe(Effect.provide(scenario.layer));

        const reducedSplash = makeFakeBrowserWindow();
        const reducedMain = makeFakeBrowserWindow();
        reducedSplash.executeJavaScript.mockResolvedValueOnce(false);
        const reducedScenario = yield* makeSplashScenario(
          [reducedSplash.window, reducedMain.window],
          "linux",
        );

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.showConnectingSplash;
          yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

          reducedMain.windowListeners.get("ready-to-show")?.();
          yield* Effect.promise(() => Promise.resolve());
          yield* Effect.promise(() => Promise.resolve());
          assert.equal(vi.mocked(reducedSplash.window.close).mock.calls.length, 1);
        }).pipe(Effect.provide(reducedScenario.layer));
      }),
  );

  it("detects Linux tiling WMs heuristically without trusting stale Hyprland signatures", () => {
    assert.deepEqual(
      resolveLinuxDesktopSessionInfo({
        XDG_CURRENT_DESKTOP: "GNOME",
        HYPRLAND_INSTANCE_SIGNATURE: "stale-signature",
      }),
      { linuxDesktop: "gnome", isTilingWm: false },
    );
    assert.deepEqual(resolveLinuxDesktopSessionInfo({ XDG_CURRENT_DESKTOP: "Hyprland" }), {
      linuxDesktop: "hyprland",
      isTilingWm: true,
    });
    assert.deepEqual(resolveLinuxDesktopSessionInfo({ XDG_SESSION_DESKTOP: "niri" }), {
      linuxDesktop: "niri",
      isTilingWm: true,
    });
    assert.deepEqual(resolveLinuxDesktopSessionInfo({ SWAYSOCK: "/run/user/1000/sway.sock" }), {
      linuxDesktop: "sway",
      isTilingWm: true,
    });
    assert.deepEqual(resolveLinuxDesktopSessionInfo({ XDG_CURRENT_DESKTOP: "KDE" }), {
      linuxDesktop: "kde",
      isTilingWm: false,
    });
  });

  it.effect(
    "propagates real Linux native WCO capability (true and false) on load, maximize, fullscreen, and overlay failure without hardcoding true",
    () =>
      Effect.gen(function* () {
        // Path 1: window with active native WCO confirmed on did-finish-load.
        const nativeWcoWindow = makeFakeBrowserWindow();
        nativeWcoWindow.executeJavaScript.mockImplementation(async (script: string) =>
          script === DesktopWindow.LINUX_NATIVE_WCO_PROBE_SCRIPT ? true : undefined,
        );
        const createdOptions: Electron.BrowserWindowConstructorOptions[] = [];
        const nativeLayer = layerTest({
          window: nativeWcoWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          createdWindowOptions: createdOptions,
          platform: "linux",
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.ensureMain;

          assert.equal(createdOptions[0]?.titleBarStyle, "hidden");
          assert.equal(
            typeof createdOptions[0]?.titleBarOverlay === "object"
              ? createdOptions[0].titleBarOverlay.height
              : undefined,
            52,
          );
          // Before renderer probe confirms WCO visibility, hasNativeWco is not hardcoded to true.
          assert.isUndefined(
            DesktopWindow.buildLinuxWindowState(nativeWcoWindow.window).hasNativeWco,
          );

          nativeWcoWindow.webContentsListeners.get("did-finish-load")?.();
          yield* Effect.promise(() => Promise.resolve());
          yield* Effect.promise(() => Promise.resolve());

          nativeWcoWindow.isMaximized.mockReturnValue(true);
          nativeWcoWindow.windowListeners.get("maximize")?.();
          const stateCalls = nativeWcoWindow.send.mock.calls.filter(
            ([channel]) => channel === LINUX_WINDOW_STATE_CHANNEL,
          );
          assert.deepEqual(stateCalls.at(-1)?.[1], {
            ...DesktopWindow.buildLinuxWindowState(nativeWcoWindow.window),
            maximized: true,
            overlayHeight: 52,
            hasNativeWco: true,
          });

          nativeWcoWindow.isFullScreen.mockReturnValue(true);
          nativeWcoWindow.windowListeners.get("enter-full-screen")?.();
          const fullscreenCalls = nativeWcoWindow.send.mock.calls.filter(
            ([channel]) => channel === LINUX_WINDOW_STATE_CHANNEL,
          );
          assert.equal(fullscreenCalls.at(-1)?.[1]?.fullscreen, true);
          assert.equal(fullscreenCalls.at(-1)?.[1]?.hasNativeWco, true);
        }).pipe(Effect.provide(nativeLayer));

        // Path 2: window where native WCO probe returns false propagates hasNativeWco: false.
        const fallbackWindow = makeFakeBrowserWindow();
        fallbackWindow.executeJavaScript.mockImplementation(async (script: string) =>
          script === DesktopWindow.LINUX_NATIVE_WCO_PROBE_SCRIPT ? false : undefined,
        );
        const fallbackLayer = layerTest({
          window: fallbackWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          platform: "linux",
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.ensureMain;

          fallbackWindow.webContentsListeners.get("did-finish-load")?.();
          yield* Effect.promise(() => Promise.resolve());
          yield* Effect.promise(() => Promise.resolve());

          const stateCalls = fallbackWindow.send.mock.calls.filter(
            ([channel]) => channel === LINUX_WINDOW_STATE_CHANNEL,
          );
          assert.equal(stateCalls.at(-1)?.[1]?.hasNativeWco, false);
          assert.equal(
            DesktopWindow.buildLinuxWindowState(fallbackWindow.window).hasNativeWco,
            false,
          );
        }).pipe(Effect.provide(fallbackLayer));

        // Path 3: runtime setTitleBarOverlay failure flips capability to hasNativeWco: false.
        const throwingWindow = makeFakeBrowserWindow();
        vi.mocked(throwingWindow.window.setTitleBarOverlay).mockImplementation(() => {
          throw new Error("titleBarOverlay unsupported");
        });
        const throwingLayer = layerTest({
          window: throwingWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          platform: "linux",
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.ensureMain;
          throwingWindow.windowListeners.get("blur")?.();
          yield* Effect.promise(() => Promise.resolve());
          const stateCalls = throwingWindow.send.mock.calls.filter(
            ([channel]) => channel === LINUX_WINDOW_STATE_CHANNEL,
          );
          assert.equal(stateCalls.at(-1)?.[1]?.hasNativeWco, false);
        }).pipe(Effect.provide(throwingLayer));
      }),
  );

  it.effect(
    "completes both synchronous and asynchronous tracked fibers cleanly with an empty tracking set",
    () =>
      Effect.gen(function* () {
        const tracker = yield* DesktopWindow.makeScopedFiberTracker<never>();

        // Synchronous Effect finishes inside runFork before assignment returns: no TDZ ReferenceError and no leak.
        let syncRan = false;
        const syncFiber = tracker.track(
          Effect.sync(() => {
            syncRan = true;
          }),
        );
        assert.isTrue(syncRan);
        assert.equal(tracker.fibers.size, 0);
        const syncExit = yield* Fiber.await(syncFiber);
        assert.isTrue(Exit.isSuccess(syncExit));

        // Asynchronous Effect stays tracked while running and removes itself on completion.
        const gate = yield* Deferred.make<void>();
        const asyncFiber = tracker.track(Deferred.await(gate));
        assert.equal(tracker.fibers.size, 1);
        yield* Deferred.succeed(gate, undefined);
        const asyncExit = yield* Fiber.await(asyncFiber);
        assert.isTrue(Exit.isSuccess(asyncExit));
        assert.equal(tracker.fibers.size, 0);

        // Scope teardown interrupts any still-pending tracked fiber and empties the set.
        const pendingGate = yield* Deferred.make<void>();
        const pendingFiber = tracker.track(Deferred.await(pendingGate));
        assert.equal(tracker.fibers.size, 1);
        yield* tracker.interruptAll;
        assert.equal(tracker.fibers.size, 0);
        const interruptedExit = yield* Fiber.await(pendingFiber);
        assert.isTrue(Exit.isFailure(interruptedExit));
      }),
  );

  it.effect(
    "handles synchronous and asynchronous Linux did-finish-load portal appearance Effects via trackFork without sync cleanup exceptions",
    () =>
      Effect.gen(function* () {
        const syncAppearance: LinuxPortalAppearance = {
          colorScheme: "dark",
          accentColor: { r: 0.4, g: 0.3, b: 0.9 },
          contrast: "no-preference",
        };
        const syncWindow = makeFakeBrowserWindow();
        const syncLayer = layerTest({
          window: syncWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          platform: "linux",
          linuxPortalAppearance: Effect.succeed(syncAppearance),
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const desktopWindow = yield* DesktopWindow.DesktopWindow;
            yield* desktopWindow.ensureMain;
            syncWindow.webContentsListeners.get("did-finish-load")?.();
            yield* Effect.promise(() => Promise.resolve());
            assert.deepEqual(
              syncWindow.send.mock.calls.filter(
                ([channel]) => channel === LINUX_PORTAL_APPEARANCE_CHANNEL,
              ),
              [[LINUX_PORTAL_APPEARANCE_CHANNEL, syncAppearance]],
            );
          }).pipe(Effect.provide(syncLayer)),
        );

        const asyncAppearance: LinuxPortalAppearance = {
          colorScheme: "light",
          accentColor: null,
          contrast: "high",
        };
        const gate = yield* Deferred.make<LinuxPortalAppearance | null>();
        const asyncWindow = makeFakeBrowserWindow();
        const asyncLayer = layerTest({
          window: asyncWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          platform: "linux",
          linuxPortalAppearance: Deferred.await(gate),
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const desktopWindow = yield* DesktopWindow.DesktopWindow;
            yield* desktopWindow.ensureMain;
            asyncWindow.webContentsListeners.get("did-finish-load")?.();
            yield* Deferred.succeed(gate, asyncAppearance);
            yield* Effect.promise(() => Promise.resolve());
            yield* Effect.promise(() => Promise.resolve());
            assert.deepEqual(
              asyncWindow.send.mock.calls.filter(
                ([channel]) => channel === LINUX_PORTAL_APPEARANCE_CHANNEL,
              ),
              [[LINUX_PORTAL_APPEARANCE_CHANNEL, asyncAppearance]],
            );
          }).pipe(Effect.provide(asyncLayer)),
        );
      }),
  );

  it.effect("fades the connecting splash out smoothly before closing on main reveal", () =>
    Effect.gen(function* () {
      const splash = makeFakeBrowserWindow();
      const main = makeFakeBrowserWindow();
      const scenario = yield* makeSplashScenario([splash.window, main.window]);

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.showConnectingSplash;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        main.windowListeners.get("ready-to-show")?.();
        yield* Effect.promise(() => Promise.resolve());
        assert.equal(vi.mocked(splash.window.close).mock.calls.length, 0);

        yield* TestClock.adjust(120);
        yield* Effect.promise(() => Promise.resolve());

        assert.deepEqual(
          splash.setOpacity.mock.calls.map(([opacity]) => opacity),
          [0.75, 0.5, 0.25, 0],
        );
        assert.equal(vi.mocked(splash.window.close).mock.calls.length, 1);
      }).pipe(Effect.provide(scenario.layer));
    }),
  );

  it("enables native platform vibrancy only when glass transparency is active", () => {
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "darwin",
        glassOpacity: 80,
        prefersReducedTransparency: false,
      }),
      { vibrancy: "under-window", visualEffectState: "followWindow" },
    );
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "win32",
        glassOpacity: 80,
        prefersReducedTransparency: false,
      }),
      { backgroundMaterial: "mica" },
    );
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "linux",
        glassOpacity: 80,
        prefersReducedTransparency: false,
      }),
      {},
    );
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "darwin",
        glassOpacity: 100,
        prefersReducedTransparency: false,
      }),
      {},
    );
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "win32",
        glassOpacity: 80,
        prefersReducedTransparency: true,
      }),
      {},
    );
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "darwin",
        glassOpacity: 80,
        prefersReducedTransparency: false,
        shouldUseHighContrastColors: true,
      }),
      {},
    );
    assert.deepEqual(
      DesktopWindow.resolveWindowVibrancyOptions({
        platform: "win32",
        glassOpacity: 80,
        prefersReducedTransparency: false,
        shouldUseHighContrastColors: true,
      }),
      {},
    );
  });

  it.effect("applies platform vibrancy on window creation and respects opaque glass fallback", () =>
    Effect.gen(function* () {
      const darwinOptions: Electron.BrowserWindowConstructorOptions[] = [];
      const darwinWindow = makeFakeBrowserWindow();
      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.ensureMain;
        yield* desktopWindow.syncAppearance;
      }).pipe(
        Effect.provide(
          layerTest({
            window: darwinWindow.window,
            createCount: yield* Ref.make(0),
            mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
            createdWindowOptions: darwinOptions,
            platform: "darwin",
            clientSettings: Option.some({ ...DEFAULT_CLIENT_SETTINGS, glassOpacity: 80 }),
          }),
        ),
      );
      assert.equal(darwinOptions[0]?.vibrancy, "under-window");
      assert.equal(darwinOptions[0]?.visualEffectState, "followWindow");
      assert.equal(darwinOptions[0]?.backgroundColor, "#00000000");
      assert.deepEqual(darwinWindow.setVibrancy.mock.calls, [["under-window"]]);
      assert.deepEqual(vi.mocked(darwinWindow.window.setBackgroundColor).mock.calls, [
        ["#00000000"],
      ]);

      const opaqueOptions: Electron.BrowserWindowConstructorOptions[] = [];
      const opaqueWindow = makeFakeBrowserWindow();
      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.ensureMain;
        yield* desktopWindow.syncAppearance;
      }).pipe(
        Effect.provide(
          layerTest({
            window: opaqueWindow.window,
            createCount: yield* Ref.make(0),
            mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
            createdWindowOptions: opaqueOptions,
            platform: "win32",
            clientSettings: Option.some({ ...DEFAULT_CLIENT_SETTINGS, glassOpacity: 100 }),
          }),
        ),
      );
      assert.isUndefined(opaqueOptions[0]?.backgroundMaterial);
      assert.notEqual(opaqueOptions[0]?.backgroundColor, "#00000000");
      assert.deepEqual(opaqueWindow.setBackgroundMaterial.mock.calls, [["none"]]);
      assert.notEqual(
        vi.mocked(opaqueWindow.window.setBackgroundColor).mock.calls[0]?.[0],
        "#00000000",
      );

      // Live toggle 80 -> 100 -> 80 updates the open window's material without OS theme changes.
      const liveWindow = makeFakeBrowserWindow();
      const liveSettingsRef = yield* Ref.make<Option.Option<ClientSettings>>(
        Option.some({ ...DEFAULT_CLIENT_SETTINGS, glassOpacity: 80 }),
      );
      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.ensureMain;
        yield* desktopWindow.syncAppearance;
        yield* Ref.set(
          liveSettingsRef,
          Option.some({ ...DEFAULT_CLIENT_SETTINGS, glassOpacity: 100 }),
        );
        yield* desktopWindow.syncAppearance;
        yield* Ref.set(
          liveSettingsRef,
          Option.some({ ...DEFAULT_CLIENT_SETTINGS, glassOpacity: 80 }),
        );
        yield* desktopWindow.syncAppearance;
      }).pipe(
        Effect.provide(
          layerTest({
            window: liveWindow.window,
            createCount: yield* Ref.make(0),
            mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
            platform: "darwin",
            clientSettingsRef: liveSettingsRef,
          }),
        ),
      );
      assert.deepEqual(liveWindow.setVibrancy.mock.calls, [
        ["under-window"],
        [null],
        ["under-window"],
      ]);
      const liveBgCalls = vi
        .mocked(liveWindow.window.setBackgroundColor)
        .mock.calls.map((c) => c[0]);
      assert.equal(liveBgCalls[0], "#00000000");
      assert.notEqual(liveBgCalls[1], "#00000000");
      assert.equal(liveBgCalls[2], "#00000000");
    }),
  );

  it.effect(
    "broadcasts desktop window focus and blur state to the renderer and dims inactive titlebar symbols",
    () =>
      Effect.gen(function* () {
        const fakeWindow = makeFakeBrowserWindow();
        const layer = layerTest({
          window: fakeWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          platform: "win32",
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.ensureMain;

          const didFinishLoad = fakeWindow.webContentsListeners.get("did-finish-load");
          const onBlur = fakeWindow.windowListeners.get("blur");
          const onFocus = fakeWindow.windowListeners.get("focus");
          assert.isDefined(didFinishLoad);
          assert.isDefined(onBlur);
          assert.isDefined(onFocus);

          didFinishLoad?.();
          assert.deepEqual(fakeWindow.insertCSS.mock.calls, [
            [DesktopWindow.DESKTOP_INACTIVE_WINDOW_CSS],
          ]);
          assert.deepEqual(fakeWindow.executeJavaScript.mock.calls, [
            [DesktopWindow.buildWindowFocusStateScript(true)],
          ]);

          onBlur?.();
          yield* Effect.promise(() => Promise.resolve());
          assert.equal(
            fakeWindow.executeJavaScript.mock.lastCall?.[0],
            DesktopWindow.buildWindowFocusStateScript(false),
          );
          assert.equal(
            vi.mocked(fakeWindow.window.setTitleBarOverlay).mock.lastCall?.[0]?.symbolColor,
            "#9ca3af",
          );

          onFocus?.();
          yield* Effect.promise(() => Promise.resolve());
          assert.equal(
            fakeWindow.executeJavaScript.mock.lastCall?.[0],
            DesktopWindow.buildWindowFocusStateScript(true),
          );
          assert.equal(
            vi.mocked(fakeWindow.window.setTitleBarOverlay).mock.lastCall?.[0]?.symbolColor,
            "#1f2937",
          );
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect.each([
    { window: "normal", write: "flush" },
    { window: "normal", write: "debounce" },
    { window: "maximized", write: "flush" },
    { window: "maximized", write: "debounce" },
  ] as const)("persists a $window window change minimized before its $write", (input) =>
    Effect.gen(function* () {
      const displayOne = { x: 0, y: 0, width: 1920, height: 1080 };
      const displayTwo = { x: 1920, y: 0, width: 1920, height: 1080 };
      const getAllDisplays = vi.mocked(Electron.screen.getAllDisplays);
      getAllDisplays.mockReturnValue([
        { bounds: displayOne, workArea: displayOne },
        { bounds: displayTwo, workArea: displayTwo },
      ] as unknown as Electron.Display[]);
      const maximized = input.window === "maximized";
      const fakeWindow = makeFakeBrowserWindow();
      fakeWindow.isMaximized.mockReturnValue(maximized);
      fakeWindow.getBounds.mockReturnValue(
        maximized ? displayTwo : { x: 220, y: 140, width: 1380, height: 920 },
      );
      fakeWindow.getNormalBounds.mockReturnValue({ x: 220, y: 140, width: 1380, height: 920 });
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const mainWindowBoundsUpdates: DesktopAppSettings.DesktopWindowBounds[] = [];
      const mainWindowMaximizedUpdates: boolean[] = [];
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        mainWindowBoundsUpdates,
        mainWindowMaximizedUpdates,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        const move = fakeWindow.windowListeners.get("move");
        if (!move) {
          return yield* Effect.die("window move listener was not registered");
        }
        move();
        yield* TestClock.adjust(250);
        // Minimized windows report stale state: macOS unmaximized at the pre-move frame.
        fakeWindow.isMinimized.mockReturnValue(true);
        fakeWindow.isMaximized.mockReturnValue(false);
        fakeWindow.getBounds.mockReturnValue({ x: 100, y: 100, width: 1100, height: 780 });
        fakeWindow.getNormalBounds.mockReturnValue({ x: 100, y: 100, width: 1100, height: 780 });
        if (input.write === "debounce") {
          yield* TestClock.adjust(250);
          yield* Effect.promise(() => Promise.resolve());
        }
        yield* desktopWindow.flushMainWindowBounds;

        assert.deepEqual(mainWindowBoundsUpdates, [
          maximized
            ? { x: 2140, y: 140, width: 1380, height: 920 }
            : { x: 220, y: 140, width: 1380, height: 920 },
        ]);
        assert.deepEqual(mainWindowMaximizedUpdates, [maximized]);
      }).pipe(
        Effect.provide(layer),
        Effect.ensuring(Effect.sync(() => getAllDisplays.mockReset())),
      );
    }),
  );

  it.effect("maps macOS horizontal swipes to available history navigation", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const layer = layerTest({ window: fakeWindow.window, createCount, mainWindow });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));
        const swipe = fakeWindow.windowListeners.get("swipe");
        assert.isDefined(swipe);
        if (!swipe) return;
        const history = fakeWindow.navigationHistory;

        swipe({}, "left");
        assert.equal(history.goBack.mock.calls.length, 1);
        assert.equal(history.goForward.mock.calls.length, 0);
        swipe({}, "right");
        assert.equal(history.goForward.mock.calls.length, 1);

        swipe({}, "up");
        swipe({}, "down");
        history.canGoBack.mockReturnValue(false);
        history.canGoForward.mockReturnValue(false);
        swipe({}, "left");
        swipe({}, "right");
        assert.equal(history.goBack.mock.calls.length, 1);
        assert.equal(history.goForward.mock.calls.length, 1);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("persists the current main window bounds before the window closes", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      fakeWindow.getBounds.mockReturnValue({ x: 240, y: 160, width: 1410, height: 930 });
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const mainWindowBoundsUpdates: DesktopAppSettings.DesktopWindowBounds[] = [];
      const writeStarted = yield* Deferred.make<void>();
      const allowWrite = yield* Deferred.make<void>();
      const flushCompleted = yield* Deferred.make<void>();
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        mainWindowBoundsUpdates,
        beforeMainWindowBoundsUpdate: () =>
          Deferred.succeed(writeStarted, undefined).pipe(
            Effect.andThen(Deferred.await(allowWrite)),
            Effect.asVoid,
          ),
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        const close = fakeWindow.windowListeners.get("close");
        if (!close) {
          return yield* Effect.die("window close listener was not registered");
        }
        close();
        yield* Deferred.await(writeStarted);
        fakeWindow.isDestroyed.mockReturnValue(true);

        const flushFiber = yield* desktopWindow.flushMainWindowBounds.pipe(
          Effect.andThen(Deferred.succeed(flushCompleted, undefined)),
          Effect.forkChild({ startImmediately: true }),
        );
        yield* Effect.yieldNow;
        assert.isFalse(yield* Deferred.isDone(flushCompleted));

        yield* Deferred.succeed(allowWrite, undefined);
        yield* Fiber.join(flushFiber);
        assert.isTrue(yield* Deferred.isDone(flushCompleted));

        assert.deepEqual(mainWindowBoundsUpdates, [
          {
            x: 240,
            y: 160,
            width: 1410,
            height: 930,
          },
        ]);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect.each([
    {
      primaryPasteEnabled: false,
      expected: [PASSKEY_BRIDGE_ARGUMENT, PRIMARY_PASTE_DISABLED_ARGUMENT],
    },
  ])(
    "isolates preview guests and passes them the primary-paste setting (enabled: $primaryPasteEnabled)",
    ({ primaryPasteEnabled, expected }) =>
      Effect.gen(function* () {
        const fakeWindow = makeFakeBrowserWindow();
        const layer = layerTest({
          window: fakeWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          primaryPasteEnabled,
          previewPasskeyBridgeEnabled: true,
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

          const willAttachWebview = fakeWindow.webContentsListeners.get("will-attach-webview");
          if (!willAttachWebview) {
            return yield* Effect.die("will-attach-webview listener was not registered");
          }
          const webPreferences: Electron.WebPreferences = { preload: "/repo/elsewhere/other.cjs" };
          willAttachWebview({ preventDefault: () => {} }, webPreferences, {
            partition: "persist:t3code-preview-test",
          });

          assert.deepEqual(webPreferences.additionalArguments, expected);
          assert.isTrue(webPreferences.contextIsolation);
          assert.equal(webPreferences.zoomMode, "isolated");
          assert.equal(
            webPreferences.preload,
            "/repo/apps/desktop/dist-electron/preview-pick-preload.cjs",
          );
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect("opens safe off-origin renderer navigations in the system browser", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const openedExternalUrls: unknown[] = [];
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        openedExternalUrls,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        const willNavigate = fakeWindow.webContentsListeners.get("will-navigate");
        if (!willNavigate) {
          return yield* Effect.die("will-navigate listener was not registered");
        }
        for (const [url, expectedPrevented] of [
          ["t3code-dev://app/threads?id=1#latest", false],
          ["t3code-dev://other/", true],
          ["t3code://app/", true],
        ] as const) {
          const preventDefault = vi.fn();
          willNavigate({ preventDefault }, url);
          assert.equal(preventDefault.mock.calls.length, expectedPrevented ? 1 : 0, url);
        }
        assert.deepEqual(openedExternalUrls, []);

        let prevented = false;
        willNavigate(
          {
            preventDefault: () => {
              prevented = true;
            },
          },
          "https://accounts.microsoft.com/oauth",
        );
        yield* Effect.promise(() => Promise.resolve());

        assert.isTrue(prevented);
        assert.deepEqual(openedExternalUrls, ["https://accounts.microsoft.com/oauth"]);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("opens only web links from popups and declines external-protocol navigations", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const openedExternalUrls: unknown[] = [];
      const layer = layerTest({
        window: fakeWindow.window,
        createCount: yield* Ref.make(0),
        mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
        openedExternalUrls,
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));

        const openHandler = vi.mocked(fakeWindow.window.webContents.setWindowOpenHandler).mock
          .lastCall?.[0];
        if (!openHandler) {
          return yield* Effect.die("window open handler was not registered");
        }
        for (const url of [
          "vscode://file/home/user/project/readme.md",
          "vscode://vscode-remote/ssh-remote+remote.example/home/user/project",
          "zed://ssh/remote.example/home/user/project",
          "jetbrains://gateway/ssh/environment?h=remote.example",
          "grokbot://app/v1/prompt?text=hi",
          "https://example.com/docs",
        ]) {
          assert.deepEqual(
            openHandler({ url } as Electron.HandlerDetails),
            { action: "deny" },
            url,
          );
        }
        yield* Effect.promise(() => Promise.resolve());

        assert.deepEqual(openedExternalUrls, ["https://example.com/docs"]);

        // A thread pop-out needs a ticket for its exact name, and a ticket buys one window.
        const popout = {
          url: "about:blank",
          frameName: "t3-thread-popout:1",
        } as Electron.HandlerDetails;
        assert.deepEqual(openHandler(popout), { action: "deny" });
        yield* desktopWindow.allowThreadPopout("t3-thread-popout:1");
        assert.deepEqual(openHandler({ ...popout, frameName: "other" }), { action: "deny" });
        const admitted = openHandler(popout);
        assert.strictEqual(admitted.action, "allow");
        // It has the main window's title bar, and fits a display narrower than its default size.
        const options =
          admitted.action === "allow" ? admitted.overrideBrowserWindowOptions : undefined;
        assert.deepEqual(
          [options?.width, options?.height, options?.titleBarStyle],
          [1024, 800, "hiddenInset"],
        );
        assert.deepEqual(openHandler(popout), { action: "deny" });

        const answerPermission = vi.mocked(
          fakeWindow.window.webContents.session.setPermissionRequestHandler,
        ).mock.lastCall?.[0];
        if (!answerPermission) {
          return yield* Effect.die("permission request handler was not registered");
        }
        const answers = (["openExternal", "media"] as const).map((permission) => {
          const callback = vi.fn();
          answerPermission(fakeWindow.window.webContents, permission, callback, {
            isMainFrame: false,
            requestingUrl: "http://127.0.0.1:3773/api/assets/token/page.html",
          });
          return callback.mock.lastCall?.[0];
        });
        assert.deepEqual(answers, [false, true]);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("staggers new thread pop-outs so they do not cover ones already open", () =>
    Effect.gen(function* () {
      const main = makeFakeBrowserWindow();
      const layer = layerTest({
        window: main.window,
        createCount: yield* Ref.make(0),
        mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.ensureMain;
        const didCreateWindow = main.webContentsListeners.get("did-create-window");
        if (!didCreateWindow) {
          return yield* Effect.die("did-create-window listener was not registered");
        }
        const getDisplayMatching = vi.mocked(Electron.screen.getDisplayMatching);
        const display = getDisplayMatching.getMockImplementation()!;
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => getDisplayMatching.mockImplementation(display)),
        );
        getDisplayMatching.mockReturnValue({
          workArea: { x: 0, y: 25, width: 1920, height: 870 },
        } as Electron.Display);

        const open = (index: number) => {
          const popout = makeFakeBrowserWindow();
          let bounds = { x: 420, y: 60, width: 1080, height: 800 };
          popout.getBounds.mockImplementation(() => bounds);
          const setBounds = vi.fn((next: typeof bounds) => {
            bounds = next;
          });
          (popout.window as unknown as { setBounds: typeof setBounds }).setBounds = setBounds;
          didCreateWindow(popout.window, { frameName: `t3-thread-popout:${index}` });
          return { popout, setBounds };
        };
        const position = ({ popout }: ReturnType<typeof open>) => {
          const { x, y } = popout.getBounds();
          return { x, y };
        };

        const first = open(1);
        const second = open(2);
        // The third has no room left below, so it starts again from the top.
        assert.deepEqual([first, second, open(3)].map(position), [
          { x: 420, y: 60 },
          { x: 448, y: 88 },
          { x: 476, y: 25 },
        ]);

        // Every step to the right of the first would fully cover the smaller second one.
        first.setBounds({ x: 400, y: 60, width: 1080, height: 800 });
        second.setBounds({ x: 900, y: 150, width: 620, height: 500 });
        assert.deepEqual(position(open(4)), { x: 0, y: 81 });
      }).pipe(Effect.provide(layer), Effect.scoped);
    }),
  );

  it.effect("keeps a concealed quit window hidden during shutdown", () =>
    Effect.gen(function* () {
      const fake = makeFakeBrowserWindow();
      let opacity = 0;
      (fake.window as unknown as { getOpacity: () => number }).getOpacity = () => opacity;
      fake.setOpacity.mockImplementation((value: number) => {
        opacity = value;
      });
      const onReveal = vi.fn();
      const layer = layerTest({
        window: fake.window,
        createCount: yield* Ref.make(0),
        mainWindow: yield* Ref.make(Option.some(fake.window)),
        onReveal,
      });

      yield* Effect.gen(function* () {
        const desktopState = yield* DesktopState.DesktopState;
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* Ref.set(desktopState.quitting, true);
        yield* desktopWindow.dispatchMenuAction("settings.open", { reveal: true });
        yield* desktopWindow.activate;
        assert.equal(opacity, 0);
        assert.equal(onReveal.mock.calls.length, 0);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("delivers capture completion and late errors without taking focus back", () =>
    Effect.gen(function* () {
      const operations: Array<string> = [];
      let foreground = "Discord";
      const fakeWindow = makeFakeBrowserWindow();
      fakeWindow.send.mockImplementation(() => {
        operations.push("send");
      });
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        onReveal: () => {
          foreground = "T3 Code";
          operations.push("reveal");
        },
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));
        fakeWindow.windowListeners.get("ready-to-show")?.();
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));
        operations.length = 0;
        foreground = "Discord";
        yield* desktopWindow.dispatchSnapShotEvent({ type: "started", id: captureOne });
        assert.equal(foreground, "T3 Code");
        foreground = "Explorer";
        yield* desktopWindow.dispatchSnapShotEvent({ type: "ready", id: captureOne });
        yield* desktopWindow.dispatchSnapShotEvent({ type: "failed", id: captureTwo });

        assert.equal(foreground, "Explorer");
        assert.deepEqual(operations, ["send", "reveal", "send", "send"]);
        assert.deepEqual(fakeWindow.send.mock.calls, [
          [SNAP_SHOT_EVENT_CHANNEL, { type: "started", id: captureOne }],
          [SNAP_SHOT_EVENT_CHANNEL, { type: "ready", id: captureOne }],
          [SNAP_SHOT_EVENT_CHANNEL, { type: "failed", id: captureTwo }],
        ]);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("does not reopen a closed main window for a completed capture", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const onReveal = vi.fn();
      const layer = layerTest({ window: fakeWindow.window, createCount, mainWindow, onReveal });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));
        fakeWindow.isDestroyed.mockReturnValue(true);
        yield* Ref.set(mainWindow, Option.none());
        yield* desktopWindow.dispatchSnapShotEvent({ type: "ready", id: captureOne });

        assert.equal(yield* Ref.get(createCount), 1);
        assert.equal(fakeWindow.send.mock.calls.length, 0);
        assert.equal(onReveal.mock.calls.length, 0);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("broadcasts zoomFactor and display scaleFactor when main window zooms", () =>
    Effect.gen(function* () {
      const fakeWindow = makeFakeBrowserWindow();
      const createCount = yield* Ref.make(0);
      const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const layer = layerTest({
        window: fakeWindow.window,
        createCount,
        mainWindow,
        platform: "linux",
      });

      yield* Effect.gen(function* () {
        const desktopWindow = yield* DesktopWindow.DesktopWindow;
        yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));
        fakeWindow.send.mockClear();

        yield* desktopWindow.zoomMain("in");
        assert.equal(fakeWindow.send.mock.calls.length, 1);
        const [channel, payload] = fakeWindow.send.mock.calls[0]!;
        assert.equal(channel, WINDOW_ZOOM_STATE_CHANNEL);
        assert.equal((payload as { deviceScaleFactor?: number }).deviceScaleFactor, 1.5);
        assert.isAbove((payload as { zoomFactor: number }).zoomFactor, 1);

        yield* desktopWindow.zoomMain("reset");
        const [, resetPayload] = fakeWindow.send.mock.calls[1]!;
        assert.equal((resetPayload as { zoomFactor: number }).zoomFactor, 1);
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect(
    "forwards Linux app-command browser-backward and browser-forward to the renderer history owner",
    () =>
      Effect.gen(function* () {
        const fakeWindow = makeFakeBrowserWindow();
        const createCount = yield* Ref.make(0);
        const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
        const layer = layerTest({
          window: fakeWindow.window,
          createCount,
          mainWindow,
          platform: "linux",
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.handleBackendReady(new URL("http://127.0.0.1:3773"));
          fakeWindow.send.mockClear();

          const onAppCommand = fakeWindow.windowListeners.get("app-command");
          assert.isDefined(onAppCommand);
          onAppCommand!({}, "browser-backward");
          onAppCommand!({}, "browser-forward");
          onAppCommand!({}, "media-play_pause");

          assert.deepEqual(fakeWindow.send.mock.calls, [
            [MENU_ACTION_CHANNEL, "history.app-command:back"],
            [MENU_ACTION_CHANNEL, "history.app-command:forward"],
          ]);
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect.each([
    { platform: "linux" as const, expectedHeight: 52 },
    { platform: "win32" as const, expectedHeight: 40 },
  ])(
    "sets titleBarOverlay height to $expectedHeight on $platform",
    ({ platform, expectedHeight }) =>
      Effect.gen(function* () {
        const fakeWindow = makeFakeBrowserWindow();
        const createdWindowOptions: Array<Electron.BrowserWindowConstructorOptions> = [];
        const layer = layerTest({
          window: fakeWindow.window,
          createCount: yield* Ref.make(0),
          mainWindow: yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none()),
          platform,
          createdWindowOptions,
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.createMain;
        }).pipe(Effect.provide(layer));

        assert.equal(createdWindowOptions.length, 1);
        const overlay = createdWindowOptions[0]?.titleBarOverlay;
        assert.isObject(overlay);
        if (typeof overlay === "object") {
          assert.equal(overlay.height, expectedHeight);
        }
      }),
  );

  it.effect.each([true, false])(
    "centers the startup splash using the cursor display when available (%s)",
    (available) =>
      Effect.gen(function* () {
        const fake = makeFakeBrowserWindow();
        const createCount = yield* Ref.make(0);
        const mainWindow = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
        const createdWindowOptions: Electron.BrowserWindowConstructorOptions[] = [];
        const layer = layerTest({
          window: fake.window,
          createCount,
          mainWindow,
          createdWindowOptions,
        });
        const cursor = { x: -500, y: 300 };
        vi.mocked(Electron.screen.getCursorScreenPoint).mockReturnValueOnce(cursor);
        vi.mocked(Electron.screen.getDisplayNearestPoint).mockImplementationOnce((point) => {
          assert.deepEqual(point, cursor);
          if (!available) throw new Error("screen position unavailable");
          return { workArea: { x: -1600, y: 180, width: 1600, height: 860 } } as Electron.Display;
        });

        yield* Effect.gen(function* () {
          const desktopWindow = yield* DesktopWindow.DesktopWindow;
          yield* desktopWindow.showConnectingSplash;
          fake.windowListeners.get("closed")?.();
        }).pipe(Effect.provide(layer));

        const options = createdWindowOptions[0];
        assert.equal(options?.width, 360);
        assert.equal(options?.height, 220);
        assert.equal(options?.x, available ? -980 : undefined);
        assert.equal(options?.y, available ? 500 : undefined);
        assert.equal(options?.center, available ? undefined : true);
      }),
  );
});
