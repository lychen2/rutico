import {
  applyTerminalAttachStreamEvent,
  EMPTY_TERMINAL_SESSION_STATE,
  nextTerminalAttachSeedState,
  type TerminalBufferState,
} from "@t3tools/client-runtime/state/terminal";
import {
  EnvironmentId,
  ThreadId,
  TerminalProcessChangedError,
  type ScopedThreadRef,
  type FilesystemEntryMetadata,
  type ResolvedKeybindingsConfig,
  type TerminalSummary,
} from "@t3tools/contracts";
import { Cause } from "effect";
import { compileResolvedKeybindingsConfig, DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { Atom, AsyncResult } from "effect/reactivity";
import { useState } from "react";
import type { GhosttyTerminalSurfaceOptions } from "~/terminal/ghostty/surface";
import { AppAtomRegistryProvider, appAtomRegistry } from "../rpc/atomRegistry";
import { useRightPanelStore } from "../rightPanelStore";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { extractTerminalLinks } from "../terminal-links";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, fakeTimers, render } from "../../test/render";
import ThreadTerminalDrawer from "./ThreadTerminalDrawer";

const fixture = vi.hoisted(() => ({
  statusByThreadId: new Map<string, "starting" | "running" | "exited">(),
  supportsConditionalWrites: true,
  pendingSurfaces: [] as Array<() => void>,
  typeIntoSurface: null as ((data: string) => void) | null,
  pressKey: null as ((event: KeyboardEvent) => boolean) | null,
  writes: [] as Array<{ threadId: string; data: string; expectedPid?: number }>,
  messages: [] as string[],
  resetSessions: () => {},
  observeAtoms: new Map<string, Atom.Writable<AsyncResult.AsyncResult<TerminalBufferState>>>(),
  pushObserveEvent: (
    _thread: ScopedThreadRef,
    _terminalId: string,
    _event: Parameters<typeof applyTerminalAttachStreamEvent>[1],
  ) => {},
  selection: {
    text: "",
    position: null as { start: { x: number; y: number }; end: { x: number; y: number } } | null,
    anchorRect: { left: 24, top: 60, width: 60, height: 16 } as {
      left: number;
      top: number;
      width: number;
      height: number;
    } | null,
    pointerSelecting: false,
    clearedCount: 0,
  },
  terminalMetadata: (
    _environmentId: EnvironmentId,
  ): Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<TerminalSummary>>> =>
    Atom.make(AsyncResult.success([])),
  setMetadataPid: (_thread: ScopedThreadRef, _pid: number) => {},
  setSession: (
    _thread: ScopedThreadRef,
    _status: "closed" | "starting" | "running",
    _version: number,
    _generation?: number,
  ) => {},
  sessionEvent: (
    _thread: ScopedThreadRef,
    _type: "snapshot" | "restarted" | "closed",
    _pid = 123,
  ) => {},
  surfaceOptions: [] as GhosttyTerminalSurfaceOptions[],
  surfaceMounts: [] as HTMLElement[],
  runWrite: (): Promise<{ _tag: "Success" } | AsyncResult.Failure<void, unknown>> =>
    Promise.resolve({ _tag: "Success" }),
  metadata: new Map<
    string,
    Atom.Writable<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>
  >(),
}));

// Every other surface method is a no-op; `then` stays undefined so awaiting the surface resolves to it.
const fakeSurface: object = new Proxy(
  {
    input: document.createElement("textarea"),
    write: (data: string) => fixture.messages.push(data),
    hasSelection: () => fixture.selection.text.length > 0,
    getSelection: () => fixture.selection.text,
    getSelectionPosition: () => fixture.selection.position,
    getSelectionRows: () => fixture.selection.text,
    getSelectionAnchorRect: () => fixture.selection.anchorRect,
    isPointerSelecting: () => fixture.selection.pointerSelecting,
    clearSelection: () => {
      fixture.selection.clearedCount += 1;
      fixture.selection.text = "";
      fixture.selection.position = null;
    },
  },
  {
    get: (target, key) =>
      key === "then" ? undefined : key in target ? Reflect.get(target, key) : () => undefined,
  },
);
vi.mock("~/terminal/ghostty/surface", () => ({
  GhosttyTerminalSurface: {
    create: (mount: HTMLElement, options: GhosttyTerminalSurfaceOptions) =>
      new Promise((resolve) => {
        fixture.surfaceOptions.push(options);
        fixture.surfaceMounts.push(mount);
        fixture.pendingSurfaces.push(() => {
          fixture.typeIntoSurface = options.onData;
          fixture.pressKey = options.beforeKey ?? null;
          resolve(fakeSurface);
        });
      }),
  },
}));
vi.mock("../state/terminalSessions", async () => {
  const Atom = await import("effect/reactivity/Atom");
  // A strong map, not Atom.family: a family holds weakly, so a GC could hand setSession a new atom.
  const summary = (threadId: ThreadId, pid: number) => ({
    threadId,
    terminalId: "term-1",
    cwd: "/repo",
    worktreePath: null,
    status: "running" as const,
    pid,
    exitCode: null,
    exitSignal: null,
    hasRunningSubprocess: false,
    label: "Terminal 1",
    updatedAt: "2026-11-15T00:00:00.000Z",
  });
  const makeSession = (threadId: ThreadId) =>
    Atom.make<typeof EMPTY_TERMINAL_SESSION_STATE>({
      ...EMPTY_TERMINAL_SESSION_STATE,
      summary: summary(threadId, 123),
      pid: 123,
      supportsConditionalWrites: fixture.supportsConditionalWrites,
      status: fixture.statusByThreadId.get(threadId) ?? "closed",
      version: 1,
    });
  let sessions = new Map<string, ReturnType<typeof makeSession>>();
  const session = (environmentId: EnvironmentId, threadId: ThreadId) => {
    const key = JSON.stringify([environmentId, threadId]);
    const atom = sessions.get(key) ?? makeSession(threadId);
    sessions.set(key, atom);
    return atom;
  };
  fixture.resetSessions = () => {
    sessions = new Map();
  };
  const metadata = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make<AsyncResult.AsyncResult<ReadonlyArray<TerminalSummary>>>(
      AsyncResult.waiting(AsyncResult.success([])),
    ).pipe(Atom.keepAlive),
  );
  fixture.terminalMetadata = metadata;
  fixture.setMetadataPid = (thread, pid) =>
    appAtomRegistry.set(
      metadata(thread.environmentId),
      AsyncResult.waiting(AsyncResult.success([summary(thread.threadId, pid)])),
    );
  fixture.setSession = (thread, status, version, generation) => {
    appAtomRegistry.set(session(thread.environmentId, thread.threadId), {
      ...EMPTY_TERMINAL_SESSION_STATE,
      status,
      version,
      ...(generation === undefined
        ? {}
        : { output: { ...EMPTY_TERMINAL_SESSION_STATE.output, generation } }),
    });
  };
  fixture.sessionEvent = (thread, type, pid = 123) => {
    const atom = session(thread.environmentId, thread.threadId);
    const current = appAtomRegistry.get(atom);
    appAtomRegistry.set(atom, {
      ...current,
      ...applyTerminalAttachStreamEvent(current, {
        threadId: thread.threadId,
        terminalId: "term-1",
        ...(type === "closed"
          ? { type }
          : {
              type,
              snapshot: {
                threadId: thread.threadId,
                terminalId: "term-1",
                cwd: "/repo",
                worktreePath: null,
                status: "running",
                pid,
                supportsConditionalWrites: fixture.supportsConditionalWrites,
                history: "",
                exitCode: null,
                exitSignal: null,
                label: "Terminal 1",
                updatedAt: "2026-11-15T00:00:00.000Z",
              },
            }),
      }),
    });
  };
  return {
    attachedTerminalSessionAtom: (environmentId: EnvironmentId, terminal: { threadId: ThreadId }) =>
      session(environmentId, terminal.threadId),
  };
});
vi.mock("../state/session", () => ({
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock("../state/use-atom-command", () => ({
  useAtomCommand:
    (_command: object) =>
    async (args: { input: { threadId: string; data?: string; expectedPid?: number } }) => {
      if (args.input.data !== undefined) {
        const { threadId, data, expectedPid } = args.input;
        fixture.writes.push({
          threadId,
          data,
          ...(expectedPid === undefined ? {} : { expectedPid }),
        });
        return fixture.runWrite();
      }
      return { _tag: "Success" };
    },
}));
// The commands are replaced above; importing their runtime would connect a client.
vi.mock("../state/server", async () => {
  const Atom = await import("effect/reactivity/Atom");
  const config = Atom.make(null);
  return { serverEnvironment: { configValueAtom: () => config } };
});
vi.mock("../state/terminal", async () => {
  const { Atom, AsyncResult } = await import("effect/reactivity");
  const getObserveAtom = (environmentId: EnvironmentId, threadId: ThreadId, terminalId: string) => {
    const key = JSON.stringify([environmentId, threadId, terminalId]);
    let atom = fixture.observeAtoms.get(key);
    if (!atom) {
      atom = Atom.make<AsyncResult.AsyncResult<TerminalBufferState>>(AsyncResult.initial());
      fixture.observeAtoms.set(key, atom);
    }
    return atom;
  };
  fixture.pushObserveEvent = (thread, terminalId, event) => {
    const atom = getObserveAtom(thread.environmentId, thread.threadId, terminalId);
    const currentResult = appAtomRegistry.get(atom);
    const currentBuffer = AsyncResult.isSuccess(currentResult)
      ? currentResult.value
      : nextTerminalAttachSeedState();
    const nextBuffer = applyTerminalAttachStreamEvent(currentBuffer, event);
    appAtomRegistry.set(atom, AsyncResult.success(nextBuffer));
  };
  return {
    terminalEnvironment: {
      write: {},
      resize: {},
      metadata: ({ environmentId }: { environmentId: EnvironmentId }) =>
        fixture.terminalMetadata(environmentId),
      observe: ({
        environmentId,
        input,
      }: {
        environmentId: EnvironmentId;
        input: { threadId: ThreadId; terminalId: string };
      }) => getObserveAtom(environmentId, input.threadId, input.terminalId),
    },
  };
});
vi.mock("../state/preview", () => ({ previewEnvironment: { open: {} } }));
vi.mock("../state/projects", async () => {
  const { Atom, AsyncResult } = await import("effect/reactivity");
  return {
    projectEnvironment: {
      fileMetadata: ({
        environmentId,
        input,
      }: {
        environmentId: string;
        input: { path: string };
      }) => {
        const key = JSON.stringify([environmentId, input.path]);
        let atom = fixture.metadata.get(key);
        if (!atom) {
          atom = Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
            AsyncResult.success(null),
          );
          fixture.metadata.set(key, atom);
        }
        return atom;
      },
    },
  };
});
vi.mock("../editorPreferences", () => ({ useOpenInPreferredEditor: () => () => {} }));
vi.mock("./preview/openTerminalLinkInPreview", () => ({ openTerminalLinkInPreview: () => {} }));
vi.mock("~/localApi", () => ({ readLocalApi: () => null }));
vi.mock("../hooks/useSettings", async () => {
  const { DEFAULT_CLIENT_SETTINGS } = await import("@t3tools/contracts/settings");
  return {
    useClientSettings: <T,>(select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => T) =>
      select(DEFAULT_CLIENT_SETTINGS),
    ensureClientSettingsHydrated: async () => {},
    getClientSettings: () => DEFAULT_CLIENT_SETTINGS,
  };
});

function Drawer(props: {
  threadRef: ScopedThreadRef;
  cwd?: string;
  terminalGroups?: readonly { readonly id: string; readonly terminalIds: readonly string[] }[];
  onNewTerminal?: () => void;
  onCloseTerminal: (terminalId: string, threadRef?: ScopedThreadRef) => void;
  keybindings?: ResolvedKeybindingsConfig;
  terminalIds?: string[];
  activeTerminalId?: string;
  onActiveTerminalChange?: (terminalId: string) => void;
}) {
  const terminalIds = props.terminalIds ?? ["term-1"];
  const activeTerminalId = props.activeTerminalId ?? "term-1";
  return (
    <ThreadTerminalDrawer
      threadRef={props.threadRef}
      threadId={props.threadRef.threadId}
      cwd={props.cwd ?? "/repo"}
      height={240}
      terminalIds={terminalIds}
      activeTerminalId={activeTerminalId}
      terminalGroups={
        props.terminalGroups
          ? props.terminalGroups.map((group) => ({
              id: group.id,
              terminalIds: [...group.terminalIds],
            }))
          : [{ id: "group-1", terminalIds }]
      }
      activeTerminalGroupId="group-1"
      onSplitTerminal={() => {}}
      onSplitTerminalVertical={() => {}}
      onNewTerminal={props.onNewTerminal ?? (() => {})}
      onActiveTerminalChange={props.onActiveTerminalChange ?? (() => {})}
      onCloseTerminal={props.onCloseTerminal}
      onHeightChange={() => {}}
      onAddTerminalContext={() => {}}
      keybindings={props.keybindings ?? []}
    />
  );
}

function setup(originalStatus: "starting" | "running" | "exited" = "exited") {
  fixture.resetSessions();
  fixture.observeAtoms.clear();
  fixture.selection = {
    text: "",
    position: null,
    anchorRect: { left: 24, top: 60, width: 60, height: 16 },
    pointerSelecting: false,
    clearedCount: 0,
  };
  const original: ScopedThreadRef = {
    environmentId: EnvironmentId.make(`environment-a-${expect.getState().currentTestName}`),
    threadId: ThreadId.make("thread-a"),
  };
  const other: ScopedThreadRef = {
    environmentId: EnvironmentId.make(`environment-b-${expect.getState().currentTestName}`),
    threadId: ThreadId.make("thread-b"),
  };
  fixture.statusByThreadId = new Map([
    [original.threadId, originalStatus],
    [other.threadId, "running"],
  ]);
  fixture.pendingSurfaces = [];
  fixture.typeIntoSurface = null;
  fixture.pressKey = null;
  fixture.writes = [];
  fixture.messages = [];
  fixture.surfaceOptions = [];
  fixture.surfaceMounts = [];
  fixture.runWrite = () => Promise.resolve({ _tag: "Success" });
  fixture.supportsConditionalWrites = true;
  fixture.metadata.clear();
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  useTerminalUiStateStore.setState(useTerminalUiStateStore.getInitialState());
  return { original, other };
}

it("closes an exited terminal on its own thread after navigating to one reusing its ID", async () => {
  const { original, other } = setup();
  const onCloseTerminal = vi.fn();
  await using screen = await render(
    <Drawer threadRef={original} onCloseTerminal={onCloseTerminal} />,
  );
  using _timers = fakeTimers();
  // The exit is seen once the surface loads, and its close waits for the next task.
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });
  await screen.rerender(<Drawer threadRef={other} onCloseTerminal={onCloseTerminal} />);
  await act(async () => {
    vi.runOnlyPendingTimers();
  });
  expect(onCloseTerminal.mock.calls).toEqual([["term-1", original]]);
});

// Thread navigation defaults have no `!terminalFocus`, so they apply in a focused terminal.
it("hands thread navigation shortcuts from a focused terminal back to the app", async () => {
  const { other: threadRef } = setup();
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  useRightPanelStore.getState().openBrowser(threadRef, null);
  await using _screen = await render(
    <Drawer
      threadRef={threadRef}
      onCloseTerminal={() => {}}
      keybindings={compileResolvedKeybindingsConfig([
        ...DEFAULT_KEYBINDINGS,
        { key: "ctrl+r", command: "thread.next", when: "!previewOpen" },
        { key: "ctrl+g", command: "thread.previous", when: "terminalOpen" },
      ])}
    />,
  );
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });
  const terminalHandles = (key: string, code: string, shiftKey = true) =>
    fixture.surfaceOptions
      .at(-1)!
      .beforeKey(new KeyboardEvent("keydown", { key, code, ctrlKey: true, shiftKey }));

  expect([terminalHandles("{", "BracketLeft"), terminalHandles("}", "BracketRight")]).toEqual([
    false,
    false,
  ]);
  expect(terminalHandles("C", "KeyC")).toBe(true);
  // Sidebar sees the open preview and the closed drawer and rejects these, so the shell keeps them.
  expect([terminalHandles("r", "KeyR", false), terminalHandles("g", "KeyG", false)]).toEqual([
    true,
    true,
  ]);
});

it("only activates terminal paths confirmed to exist on their environment", async () => {
  const { other: threadRef } = setup();
  const key = (path: string) => JSON.stringify([threadRef.environmentId, path]);
  const pending = Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
    AsyncResult.initial(),
  );
  fixture.metadata.set(key("/repo/src/main.ts"), pending);
  fixture.metadata.set(
    key("/repo/src/…notes.ts"),
    Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
      AsyncResult.success<FilesystemEntryMetadata | null>({ kind: "file" }),
    ),
  );
  fixture.metadata.set(
    key("/repo/src"),
    Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
      AsyncResult.success<FilesystemEntryMetadata | null>({ kind: "directory" }),
    ),
  );
  await using screen = await render(
    <AppAtomRegistryProvider>
      <Drawer threadRef={threadRef} onCloseTerminal={() => {}} />
    </AppAtomRegistryProvider>,
  );
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });
  const canActivate = (text: string) => fixture.surfaceOptions.at(-1)!.canActivateLink!(text);
  const validate = (text: string) => fixture.surfaceOptions.at(-1)!.validateLink!(text);
  const hover = (text: string | null, fallback?: string) =>
    act(() => fixture.surfaceOptions.at(-1)!.onLinkHover!(text, fallback));

  expect(canActivate("https://example.com")).toBe(true);
  for (const branch of ["t3/fix-html-image-details", "t3/fix-html-…mage-details"]) {
    const candidates = extractTerminalLinks(branch);
    expect(candidates.length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(canActivate(candidate.text)).toBe(false);
      await hover(candidate.text);
      expect(canActivate(candidate.text)).toBe(false);
      expect(await validate(candidate.text)).toBe(false);
    }
  }
  const pressedValidation = validate("src/main.ts:12:7");
  await hover("src/main.ts:12:7");
  expect(canActivate("src/main.ts:12:7")).toBe(false);
  await act(async () => {
    appAtomRegistry.set(pending, AsyncResult.success({ kind: "file" }));
  });
  expect(canActivate("src/main.ts:12:7")).toBe(true);
  expect(await pressedValidation).toBe(true);
  expect(canActivate("missing/file.ts")).toBe(false);
  await hover("missing/file.ts");
  expect(canActivate("missing/file.ts")).toBe(false);
  for (const path of ["/repo/src/…notes.ts", "/repo/src"]) {
    await hover(path);
    expect(canActivate(path)).toBe(true);
  }
  const grepHit = Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
    AsyncResult.initial(),
  );
  fixture.metadata.set(key("/repo/src/a.js:1:function"), grepHit);
  fixture.metadata.set(
    key("/repo/src/a.js"),
    Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
      AsyncResult.success<FilesystemEntryMetadata | null>({ kind: "file" }),
    ),
  );
  await hover("./src/a.js:1:function", "./src/a.js:1");
  expect(canActivate("./src/a.js:1")).toBe(false);
  await act(async () => {
    appAtomRegistry.set(grepHit, AsyncResult.success(null));
  });
  expect(canActivate("./src/a.js:1:function")).toBe(false);
  expect(canActivate("./src/a.js:1")).toBe(true);
  fixture.metadata.set(
    key("/repo/src:1:22:DD"),
    Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
      AsyncResult.success<FilesystemEntryMetadata | null>({ kind: "directory" }),
    ),
  );
  await hover("/repo/src:1:22:DD", "/repo/src:1:22");
  expect(canActivate("/repo/src:1:22:DD")).toBe(true);
  expect(canActivate("/repo/src:1:22")).toBe(false);
  await hover(null);
  expect(canActivate("/repo/src")).toBe(false);
  fixture.metadata.set(
    key("/home/alice/notes.ts"),
    Atom.make<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>(
      AsyncResult.success<FilesystemEntryMetadata | null>({ kind: "file" }),
    ),
  );
  await screen.rerender(
    <AppAtomRegistryProvider>
      <Drawer threadRef={threadRef} cwd="/home/alice/project" onCloseTerminal={() => {}} />
    </AppAtomRegistryProvider>,
  );
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });
  expect(await validate("~/notes.ts:5:2")).toBe(true);
  await hover("~/notes.ts:5:2");
  expect(canActivate("~/notes.ts:5:2")).toBe(true);
});

it("stops a split paste on its original process once that process is replaced", async () => {
  const { other: threadRef } = setup();
  fixture.runWrite = async () =>
    fixture.writes.length >= 2 && fixture.writes.at(-1)?.expectedPid !== undefined
      ? AsyncResult.failure(Cause.fail(new TerminalProcessChangedError()))
      : { _tag: "Success" };
  await using _screen = await render(<Drawer threadRef={threadRef} onCloseTerminal={() => {}} />);
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });
  const paste = `\x1b[200~${"p".repeat(140_000)}\x1b[201~`;
  await act(async () => {
    fixture.typeIntoSurface?.(paste);
    fixture.typeIntoSurface?.("after");
  });
  expect(fixture.writes.map(({ data, expectedPid }) => ({ data, expectedPid }))).toEqual([
    { data: paste.slice(0, 65_536), expectedPid: 123 },
    { data: paste.slice(65_536, 131_072), expectedPid: 123 },
    { data: "\x1b[201~", expectedPid: 123 },
    { data: "after", expectedPid: undefined },
  ]);
});

it("keeps New Terminal and Close Terminal hitboxes non-overlapping under coarse pointers", async () => {
  const { other: threadRef } = setup();
  let newClicks = 0;
  let closeClicks = 0;
  await using screen = await render(
    <div style={{ width: "640px", height: "320px" }}>
      <Drawer
        threadRef={threadRef}
        terminalIds={["term-1", "term-2"]}
        terminalGroups={[
          { id: "group-1", terminalIds: ["term-1"] },
          { id: "group-2", terminalIds: ["term-2"] },
        ]}
        onNewTerminal={() => {
          newClicks += 1;
        }}
        onCloseTerminal={() => {
          closeClicks += 1;
        }}
      />
    </div>,
  );
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });

  const newButton = screen.container.querySelector<HTMLButtonElement>(
    'button[aria-label^="New Terminal"]',
  )!;
  const closeButton = screen.container.querySelector<HTMLButtonElement>(
    'button[aria-label^="Close Terminal"]',
  )!;
  expect(newButton).not.toBeNull();
  expect(closeButton).not.toBeNull();
  // Verify coarse-pointer layout classes allocate real non-overlapping button size without ::after overhang.
  expect(newButton.className).toContain("pointer-coarse:size-11");
  expect(newButton.className).toContain("pointer-coarse:after:min-w-0");
  expect(closeButton.className).toContain("pointer-coarse:size-11");
  expect(closeButton.className).toContain("pointer-coarse:after:min-w-0");

  const newRect = newButton.getBoundingClientRect();
  const closeRect = closeButton.getBoundingClientRect();
  expect(newRect.width).toBeGreaterThan(0);
  expect(closeRect.width).toBeGreaterThan(0);
  expect(newRect.right).toBeLessThanOrEqual(closeRect.left + 0.5);

  const hit = document.elementFromPoint(
    newRect.left + newRect.width / 2,
    newRect.top + newRect.height / 2,
  );
  expect(newButton.contains(hit)).toBe(true);
  expect(closeButton.contains(hit)).toBe(false);

  await act(async () => {
    newButton.click();
  });
  expect(newClicks).toBe(1);
  expect(closeClicks).toBe(0);
});

it("re-reads live selection line numbers on floating pill click and skips stale changed text", async () => {
  const { other: threadRef } = setup();
  const onAddTerminalContext = vi.fn();
  await using screen = await render(
    <ThreadTerminalDrawer
      threadRef={threadRef}
      threadId={threadRef.threadId}
      cwd="/repo"
      height={240}
      terminalIds={["term-1"]}
      activeTerminalId="term-1"
      terminalGroups={[{ id: "group-1", terminalIds: ["term-1"] }]}
      activeTerminalGroupId="group-1"
      onSplitTerminal={() => {}}
      onSplitTerminalVertical={() => {}}
      onNewTerminal={() => {}}
      onActiveTerminalChange={() => {}}
      onCloseTerminal={() => {}}
      onHeightChange={() => {}}
      onAddTerminalContext={onAddTerminalContext}
      keybindings={[]}
    />,
  );
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });

  // Initial selection sits at line 7 (0-indexed y = 6).
  fixture.selection.text = "row 6";
  fixture.selection.position = { start: { x: 0, y: 6 }, end: { x: 4, y: 6 } };
  await act(() => {
    fixture.surfaceOptions.at(-1)!.onSelectionChange();
  });
  const addButton = screen.getByRole("button", { name: "Add to chat" });
  await expect.element(addButton).toBeVisible();

  // Two appended lines shift the selected row up to line 5 (y = 4) while text stays identical.
  fixture.selection.position = { start: { x: 0, y: 4 }, end: { x: 4, y: 4 } };
  await userEvent.click(addButton);

  expect(onAddTerminalContext).toHaveBeenCalledExactlyOnceWith({
    terminalId: "term-1",
    terminalLabel: "Terminal 1",
    lineStart: 5,
    lineEnd: 5,
    text: "row 6",
  });
  expect(fixture.selection.clearedCount).toBe(1);
  expect(addButton.query()).toBeNull();

  // If the selected text mutates before clicking the floating pill, stale content is NOT submitted.
  fixture.selection.text = "row 6";
  fixture.selection.position = { start: { x: 0, y: 4 }, end: { x: 4, y: 4 } };
  await act(() => {
    fixture.surfaceOptions.at(-1)!.onSelectionChange();
  });
  await expect.element(addButton).toBeVisible();

  fixture.selection.text = "different text";
  await userEvent.click(addButton);

  expect(onAddTerminalContext).toHaveBeenCalledTimes(1);
  expect(addButton.query()).toBeNull();
});

it("tracks unread output for unmounted terminal groups without lighting on historical replay", async () => {
  const { other: threadRef } = setup();
  function MultiGroupDrawer() {
    const [activeTerminalId, setActiveTerminalId] = useState("term-b");
    const activeGroupId = activeTerminalId === "term-a" ? "group-a" : "group-b";
    return (
      <AppAtomRegistryProvider>
        <ThreadTerminalDrawer
          threadRef={threadRef}
          threadId={threadRef.threadId}
          cwd="/repo"
          height={240}
          terminalIds={["term-a", "term-b"]}
          activeTerminalId={activeTerminalId}
          terminalGroups={[
            { id: "group-a", terminalIds: ["term-a"] },
            { id: "group-b", terminalIds: ["term-b"] },
          ]}
          activeTerminalGroupId={activeGroupId}
          terminalLabelsById={
            new Map([
              ["term-a", "Group A"],
              ["term-b", "Group B"],
            ])
          }
          onSplitTerminal={() => {}}
          onSplitTerminalVertical={() => {}}
          onNewTerminal={() => {}}
          onActiveTerminalChange={setActiveTerminalId}
          onCloseTerminal={() => {}}
          onHeightChange={() => {}}
          onAddTerminalContext={() => {}}
          keybindings={[]}
        />
      </AppAtomRegistryProvider>
    );
  }

  using _timers = fakeTimers();
  await using screen = await render(<MultiGroupDrawer />);
  // Only Group B is mounted as a terminal canvas; Group A is unmounted.
  expect(fixture.pendingSurfaces).toHaveLength(1);
  await act(async () => {
    fixture.pendingSurfaces.shift()?.();
  });

  const activeIndicator = () => screen.container.querySelector('[aria-label="Terminal active"]');
  const unreadIndicator = () =>
    screen.container.querySelector('[aria-label="Unread terminal output"]');

  // Historical scrollback snapshot replay on unmounted Group A must NOT trigger unread.
  await act(async () => {
    fixture.pushObserveEvent(threadRef, "term-a", {
      type: "snapshot",
      snapshot: {
        threadId: threadRef.threadId,
        terminalId: "term-a",
        cwd: "/repo",
        worktreePath: null,
        status: "running",
        pid: 456,
        history: "old scrollback line 1\r\nold scrollback line 2\r\n",
        exitCode: null,
        exitSignal: null,
        label: "Group A",
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
    });
    await vi.advanceTimersByTimeAsync(1_000);
  });
  expect(activeIndicator()).toBeNull();
  expect(unreadIndicator()).toBeNull();

  // Live output in unmounted Group A while Group B is visible lights Group A's unread indicator.
  await act(async () => {
    fixture.pushObserveEvent(threadRef, "term-a", {
      type: "output",
      threadId: threadRef.threadId,
      terminalId: "term-a",
      data: "background build succeeded\r\n",
    });
  });
  expect(activeIndicator()).not.toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(activeIndicator()).toBeNull();
  expect(unreadIndicator()).not.toBeNull();

  // Switching back to Group A clears its unread indicator and stays clear when leaving again.
  await userEvent.click(screen.getByRole("button", { name: /^Group A/ }));
  expect(unreadIndicator()).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: /^Group B/ }));
  expect(unreadIndicator()).toBeNull();
});
