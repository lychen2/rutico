import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { makeAntigravityUsageProbe } from "./antigravityUsageLimits.ts";

const platform = HostProcess.Platform.defaultValue();
const response = JSON.stringify({
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          buckets: [
            {
              id: "gemini-5h",
              window: "5h",
              remaining_fraction: 0.75,
              reset_time: "2026-12-01T20:01:26Z",
            },
            {
              id: "gemini-weekly",
              window: "weekly",
              remaining_fraction: 1,
              reset_time: "1970-01-01T00:00:00Z",
            },
          ],
        },
      ],
    },
  },
});

const nativeProbe = Effect.fn("AntigravityUsageProbeTest.nativeProbe")(function* (options: {
  readonly version: string | null;
  readonly script: ReadonlyArray<string>;
  readonly authMethod?: "gemini-api-key";
  readonly keyring?: "locked" | "unlocked";
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fs.makeTempDirectoryScoped();
  const userHome = path.join(dir, "native-home");
  const executablePath = path.join(dir, "agy");
  const marker = path.join(dir, "command-ran");
  const keyringMarker = path.join(
    userHome,
    ".gemini",
    "antigravity-cli",
    "cache",
    "antigravity-keyring-unavailable",
  );
  yield* fs.makeDirectory(path.dirname(keyringMarker), { recursive: true });
  yield* fs.writeFileString(path.join(userHome, "account-marker"), "native");
  yield* fs.writeFileString(
    executablePath,
    ["#!/bin/sh", `printf '%s\\n' "$*" > '${marker}'`, ...options.script, ""].join("\n"),
  );
  yield* fs.chmod(executablePath, 0o755);
  if (options.keyring !== undefined) {
    const busctl = path.join(dir, "busctl");
    yield* fs.writeFileString(busctl, `#!/bin/sh\nprintf 'b ${options.keyring === "locked"}\\n'\n`);
    yield* fs.chmod(busctl, 0o755);
    yield* fs.writeFileString(keyringMarker, "stale");
  }
  const probe = yield* makeAntigravityUsageProbe({
    profile: { mode: "native", userHome },
    authMethod: options.authMethod ?? "oauth-personal",
    gcpProject: "",
    gcpLocation: "",
    executable: Effect.succeed({ executablePath, version: options.version }),
    environment: {
      PATH: `${dir}:/usr/bin:/bin`,
      HOME: userHome,
      USERPROFILE: userHome,
      GEMINI_HOME: "/wrong-profile",
      GEMINI_API_KEY: "ambient-key",
      google_api_key: "ambient-alias",
      AGY_ACP_FORCE_FILE_STORAGE: "1",
      ...(options.keyring === undefined ? {} : { DBUS_SESSION_BUS_ADDRESS: "unix:path=/test-bus" }),
    },
    platform,
  });
  return { probe, fs, marker, keyringMarker };
});

it.layer(NodeServices.layer)("Antigravity quota command", (it) => {
  it.effect.skipIf(platform === "win32")(
    "reads native quota without changing the login home or inheriting another credential",
    () =>
      Effect.gen(function* () {
        const fixture = yield* nativeProbe({
          version: "1.5.22",
          script: [
            '[ "$#" = 2 ] && [ "$1" = usage ] && [ "$2" = --json ] || exit 4',
            '[ "$HOME" = "$USERPROFILE" ] && [ -f "$HOME/account-marker" ] || exit 5',
            '[ -z "$GEMINI_HOME$GEMINI_API_KEY$google_api_key$AGY_ACP_FORCE_FILE_STORAGE$SSH_CONNECTION" ] || exit 6',
            `printf '%s\\n' '${response}'`,
          ],
        });
        expect((yield* fixture.probe).windows).toEqual([
          {
            id: "gemini-5h",
            kind: "session",
            label: "Gemini · 5-hour",
            usedPercent: 25,
            resetsAt: "2026-12-01T20:01:26.000Z",
            windowDurationMins: 300,
          },
          {
            id: "gemini-weekly",
            kind: "weekly",
            label: "Gemini · Weekly",
            usedPercent: 0,
            windowDurationMins: 10080,
          },
        ]);
      }),
  );
  it.effect.skipIf(platform === "win32")(
    "reports an upgrade for an old binary without sending a chat prompt",
    () =>
      Effect.gen(function* () {
        for (const version of ["1.5.21", null]) {
          const fixture = yield* nativeProbe({
            version,
            script: [`printf '%s\\n' 'unexpected argument "usage"' >&2`, "exit 2"],
          });
          expect((yield* fixture.probe).unavailable).toMatchObject({
            reason: "unsupported",
            message: expect.stringContaining("1.5.22"),
          });
          if (version === null) {
            expect(yield* fixture.fs.readFileString(fixture.marker)).toBe("usage --json\n");
          } else {
            expect(yield* fixture.fs.exists(fixture.marker)).toBe(false);
          }
        }
      }),
  );
  it.effect.skipIf(platform === "win32")("does not query account quota for an API key", () =>
    Effect.gen(function* () {
      const fixture = yield* nativeProbe({
        version: "1.5.22",
        script: ["exit 7"],
        authMethod: "gemini-api-key",
      });
      expect((yield* fixture.probe).unavailable?.reason).toBe("unsupported");
      expect(yield* fixture.fs.exists(fixture.marker)).toBe(false);
    }),
  );
  it.effect.skipIf(platform !== "linux")(
    "does not start agy with a locked keyring and clears a stale marker after unlock",
    () =>
      Effect.gen(function* () {
        const locked = yield* nativeProbe({
          version: "1.5.22",
          script: ["exit 7"],
          keyring: "locked",
        });
        expect((yield* locked.probe).unavailable?.message).toContain("keyring is locked");
        expect(yield* locked.fs.exists(locked.marker)).toBe(false);
        const unlocked = yield* nativeProbe({
          version: "1.5.22",
          script: [`printf '%s\\n' '${response}'`],
          keyring: "unlocked",
        });
        expect((yield* unlocked.probe).unavailable).toBeUndefined();
        expect(yield* unlocked.fs.exists(unlocked.keyringMarker)).toBe(false);
      }),
  );
});
