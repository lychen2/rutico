import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Electron from "electron";
import { msg } from "gt-i18n";

import * as DesktopConnectionCatalogStore from "../../app/DesktopConnectionCatalogStore.ts";
import * as DesktopLifecycle from "../../app/DesktopLifecycle.ts";
import * as ElectronDialog from "../../electron/ElectronDialog.ts";
import type { ElectronSafeStorageKeychainAccessError } from "../../electron/ElectronSafeStorage.ts";
import { m } from "../../i18n/messages.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import * as SshOnboardingClaims from "../SshOnboardingClaims.ts";

let keychainNoticeOpen = false;

const offerKeychainRetry = Effect.fn("desktop.ipc.connectionCatalog.offerKeychainRetry")(function* (
  error: ElectronSafeStorageKeychainAccessError,
) {
  if (keychainNoticeOpen) return;
  keychainNoticeOpen = true;
  yield* Effect.gen(function* () {
    const dialog = yield* ElectronDialog.ElectronDialog;
    const response = yield* dialog.showMessageBox({
      type: "warning",
      title: m(msg("Muteki")),
      message:
        error.reason === "timeout"
          ? m(msg("Muteki is still waiting for the macOS Keychain."))
          : m(msg("Muteki could not access the macOS Keychain.")),
      detail: m(
        msg(
          "Your saved login information is preserved. If a system prompt is still open, respond to it first. Restart Muteki to try again, then choose Allow when macOS requests access.",
        ),
      ),
      buttons: [m(msg("Restart and retry")), m(msg("Later"))],
      defaultId: 0,
      cancelId: 1,
    });
    if (response.response === 0) {
      const lifecycle = yield* DesktopLifecycle.DesktopLifecycle;
      yield* lifecycle.relaunch("retry-macos-keychain");
    }
  }).pipe(
    Effect.ignore,
    Effect.ensuring(
      Effect.sync(() => {
        keychainNoticeOpen = false;
      }),
    ),
  );
});

export const getConnectionCatalog = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_CONNECTION_CATALOG_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.connectionCatalog.get")(function* () {
    const store = yield* DesktopConnectionCatalogStore.DesktopConnectionCatalogStore;
    return Option.getOrNull(
      yield* store.get.pipe(
        Effect.tapErrorTag("ElectronSafeStorageKeychainAccessError", offerKeychainRetry),
      ),
    );
  }),
});

export const setConnectionCatalog = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_CONNECTION_CATALOG_CHANNEL,
  payload: Schema.Union([
    Schema.String,
    Schema.Struct({ catalog: Schema.String, sshTunnelClaim: Schema.String }),
  ]),
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.connectionCatalog.set")(function* (input, event) {
    const store = yield* DesktopConnectionCatalogStore.DesktopConnectionCatalogStore;
    const save =
      typeof input === "string"
        ? store.set(input)
        : (() => {
            const renderer =
              event === undefined ? undefined : Electron.webContents.fromId(event.sender.id);
            return renderer === undefined
              ? Effect.succeed(false)
              : SshOnboardingClaims.save(renderer, input.sshTunnelClaim, store.set(input.catalog));
          })();
    return yield* save.pipe(
      Effect.tapErrorTag("ElectronSafeStorageKeychainAccessError", offerKeychainRetry),
    );
  }),
});
