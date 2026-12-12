import {
  ProviderDriverKind,
  type AntigravitySettings,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { compareSemverVersions } from "@t3tools/shared/semver";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import { sortUsageWindows } from "@t3tools/shared/usageLimits";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import { makeUnavailableUsageLimits } from "@t3tools/provider-core/server/usageLimits";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { resolveAntigravityCaBundle } from "./antigravityAuthSupport.ts";
import { prepareAntigravityCliUsageKeyringState } from "./antigravityKeyringGuard.ts";

const MIN_USAGE_VERSION = "1.5.22";
const UPDATE_MESSAGE = `Update Antigravity to ${MIN_USAGE_VERSION} or newer to see this account's limits.`;
const SIGN_IN_MESSAGE = "Sign in with Google to see Antigravity limits.";
const FAILED_MESSAGE = "Could not read Antigravity limits. Refresh provider status to retry.";

const UsageBucket = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  window: Schema.optional(Schema.String),
  remaining_fraction: Schema.optional(Schema.NullOr(Schema.Number)),
  reset_time: Schema.optional(Schema.NullOr(Schema.String)),
  disabled: Schema.optional(Schema.Boolean),
});
const UsageOutput = Schema.Struct({
  status: Schema.String,
  command: Schema.Struct({
    name: Schema.Literal("usage"),
    data: Schema.Struct({
      groups: Schema.optional(
        Schema.Array(
          Schema.Struct({
            name: Schema.optional(Schema.String),
            buckets: Schema.optional(Schema.Array(UsageBucket)),
          }),
        ),
      ),
      buckets: Schema.optional(Schema.Array(UsageBucket)),
    }),
  }),
});
const decodeUsageOutput = Schema.decodeEffect(Schema.fromJsonString(UsageOutput));
const decodeTokenEmail = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ id_token_email: Schema.optional(Schema.String) })),
);
const WINDOW_MINS: Readonly<Partial<Record<string, number>>> = {
  "5h": 5 * 60,
  weekly: 7 * 24 * 60,
};

function usageWindows(data: typeof UsageOutput.Type.command.data, requestedAt: number) {
  const windows = new Map<string, ServerProviderUsageWindow>();
  const groups = data.groups?.some((group) => group.buckets?.length)
    ? data.groups
    : [{ name: undefined, buckets: data.buckets }];
  for (const group of groups ?? []) {
    for (const bucket of group.buckets ?? []) {
      const remaining = bucket.remaining_fraction;
      if (bucket.disabled || remaining == null || !Number.isFinite(remaining)) continue;
      const family = bucket.id.startsWith("gemini-argon-")
        ? group.name?.trim() || "Gemini Argon"
        : bucket.id.startsWith("gemini-carbon-")
          ? group.name?.trim() || "Gemini Carbon"
          : bucket.id.startsWith("gemini-")
            ? "Gemini"
            : bucket.id.startsWith("3p-")
              ? "Claude & GPT (shared)"
              : group.name?.trim() || bucket.id;
      const weekly = bucket.window === "weekly";
      const session = bucket.window === "5h";
      const windowDurationMins = WINDOW_MINS[bucket.window ?? ""];
      const reset = DateTime.make(bucket.reset_time ?? "");
      const resetMs = Option.isSome(reset) ? DateTime.toEpochMillis(reset.value) : 0;
      const untouched =
        remaining === 1 &&
        bucket.description === undefined &&
        windowDurationMins !== undefined &&
        Math.abs(resetMs - requestedAt - windowDurationMins * 60_000) <= 60_000;
      windows.set(bucket.id, {
        id: bucket.id,
        label: `${family} · ${weekly ? "Weekly" : session ? "5-hour" : bucket.name?.trim() || "Quota"}`,
        kind: weekly ? "weekly" : session ? "session" : "other",
        usedPercent: (1 - Math.max(0, Math.min(1, remaining))) * 100,
        ...(resetMs > 0 && !untouched && Option.isSome(reset)
          ? { resetsAt: DateTime.formatIso(reset.value) }
          : {}),
        ...(windowDurationMins === undefined ? {} : { windowDurationMins }),
      });
    }
  }
  return sortUsageWindows(ProviderDriverKind.make("antigravity"), [...windows.values()]);
}

const SANITIZED_ENV_KEYS = [
  "GEMINI_HOME",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "BROWSER",
  "GEMINI_API_KEY",
  "GCLOUD_PROJECT",
  "CLOUDSDK_CORE_PROJECT",
  "ELECTRON_RUN_AS_NODE",
  "CHROME_CRASHPAD_PIPE_NAME",
  "AGY_CLI_DISABLE_AUTO_UPDATE",
];

export const makeAntigravityUsageProbe = Effect.fn("AntigravityUsageProbe.make")(function* <
  ResolveError,
>(input: {
  readonly profile:
    | { readonly mode: "native"; readonly userHome: string }
    | { readonly mode: "isolated"; readonly directory: string };
  readonly authMethod: AntigravitySettings["authMethod"];
  readonly gcpProject: string;
  readonly gcpLocation: string;
  readonly executable: Effect.Effect<
    { readonly executablePath: string; readonly version: string | null },
    ResolveError,
    Scope.Scope
  >;
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const { profile, authMethod, platform } = input;
  const caBundlePath =
    input.environment.SSL_CERT_FILE === undefined && input.environment.SSL_CERT_DIR === undefined
      ? yield* resolveAntigravityCaBundle(platform, input.environment)
      : undefined;

  // `agy usage` ignores GEMINI_HOME and reads credentials under the process home instead.
  const credentialFile = "antigravity-oauth-token";
  const isolatedTokenPath =
    profile.mode === "isolated"
      ? path.join(profile.directory, "antigravity-acp", credentialFile)
      : undefined;

  const probe = Effect.gen(function* () {
    const now = yield* DateTime.now;
    const checkedAt = DateTime.formatIso(now);
    if (authMethod !== "oauth-personal" && authMethod !== "oauth-business") {
      return makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
    }
    const hasIsolatedToken =
      isolatedTokenPath !== undefined ? yield* fs.exists(isolatedTokenPath) : false;
    if (profile.mode === "isolated" && !hasIsolatedToken && authMethod !== "oauth-personal") {
      // Personal sign-ins only: for Gemini Enterprise, agy reports buckets that ignore the shared quota pool.
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: SIGN_IN_MESSAGE,
      });
    }
    const executable = yield* input.executable;
    const version = executable.version?.match(/\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0];
    if (version && compareSemverVersions(version, MIN_USAGE_VERSION) < 0) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: UPDATE_MESSAGE,
      });
    }
    const env: NodeJS.ProcessEnv = {};
    for (const [key, value] of Object.entries(input.environment)) {
      const upper = key.toUpperCase();
      if (
        SANITIZED_ENV_KEYS.includes(upper) ||
        upper.startsWith("GOOGLE_") ||
        upper.startsWith("AGY_ACP_")
      )
        continue;
      if (
        profile.mode === "isolated" &&
        (upper === "SSH_CONNECTION" ||
          (hasIsolatedToken && (upper === "HOME" || upper === "USERPROFILE")))
      )
        continue;
      env[key] = value;
    }
    env.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
    env.BROWSER = "false";
    if (caBundlePath !== undefined) env.SSL_CERT_FILE = caBundlePath;
    if (authMethod === "oauth-business") {
      if (input.gcpProject) env.GOOGLE_CLOUD_PROJECT = input.gcpProject;
      if (input.gcpLocation) env.GOOGLE_CLOUD_LOCATION = input.gcpLocation;
    }

    let cwd: string;
    if (profile.mode === "native") {
      const keyring = yield* prepareAntigravityCliUsageKeyringState({
        platform,
        userHome: profile.userHome,
        environment: env,
        authMethod,
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      );
      if (keyring === "locked") {
        return makeUnavailableUsageLimits({
          checkedAt,
          reason: "probeFailed",
          message: "OS keyring is locked. Unlock your keyring and refresh Antigravity usage.",
        });
      }
      cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-antigravity-usage-" });
    } else {
      cwd = yield* fs.makeTempDirectoryScoped({ directory: profile.directory, prefix: "usage-" });
      if (hasIsolatedToken && isolatedTokenPath !== undefined) {
        // Copy each time so the read follows the instance's current sign-in, not an older account.
        const cliDir = path.join(cwd, ".gemini", "antigravity-cli");
        const target = path.join(cliDir, credentialFile);
        yield* fs.makeDirectory(cliDir, { recursive: true, mode: 0o700 });
        yield* fs.copyFile(isolatedTokenPath, target);
        if (platform !== "win32") yield* fs.chmod(target, 0o600);
        env.HOME = cwd;
        env.USERPROFILE = cwd;
      }
      // No token file means the CLI keeps the sign-in itself (the 1.5 CLI prefers an unlocked macOS
      // Keychain), so it reads from the real home. A signed-out CLI answers "Please sign in".
      env.SSH_CONNECTION = input.environment.SSH_CONNECTION || "127.0.0.1 0 127.0.0.1 0";
      env.AGY_ACP_FORCE_FILE_STORAGE = "1";
    }

    const resolved = yield* resolveSpawnCommand(executable.executablePath, ["usage", "--json"], {
      env,
    }).pipe(Effect.provideService(HostProcess.Platform, platform));
    const child = yield* spawner.spawn(
      ChildProcess.make(resolved.command, resolved.args, {
        cwd,
        env,
        extendEnv: false,
        shell: resolved.shell,
        stdin: "ignore",
      }),
    );
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        collectUint8StreamText({ stream: child.stdout, maxBytes: 256 * 1024 }),
        collectUint8StreamText({ stream: child.stderr, maxBytes: 16 * 1024 }),
        child.exitCode,
      ],
      { concurrency: "unbounded" },
    );
    if (Number(exitCode) === 0) {
      const output = yield* decodeUsageOutput(stdout.text.trim());
      if (output.status === "SUCCESS") {
        const windows = usageWindows(output.command.data, DateTime.toEpochMillis(now));
        if (windows.length > 0) return { checkedAt, windows };
      }
    } else if (/please sign in/i.test(stderr.text)) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: SIGN_IN_MESSAGE,
      });
    } else if (/(?:unexpected argument|unknown command) ["']?usage\b/i.test(stderr.text)) {
      // An unversioned custom or PATH executable has no known version until it rejects the subcommand.
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: UPDATE_MESSAGE,
      });
    }
    return makeUnavailableUsageLimits({
      checkedAt,
      reason: "probeFailed",
      message: FAILED_MESSAGE,
    });
  }).pipe(
    Effect.scoped,
    Effect.timeout("30 seconds"),
    Effect.catch(() =>
      Effect.map(DateTime.now, (now) =>
        makeUnavailableUsageLimits({
          checkedAt: DateTime.formatIso(now),
          reason: "probeFailed",
          message: FAILED_MESSAGE,
        }),
      ),
    ),
  );

  return {
    probe,
    // Only the address is decoded, so the same account merges across machines and instances.
    accountEmail:
      isolatedTokenPath !== undefined &&
      (authMethod === "oauth-personal" || authMethod === "oauth-business")
        ? fs.readFileString(isolatedTokenPath).pipe(
            Effect.map(
              (text) =>
                Option.getOrUndefined(decodeTokenEmail(text))?.id_token_email?.trim() || undefined,
            ),
            Effect.orElseSucceed(() => undefined),
          )
        : Effect.undefined,
    clear: Effect.void,
  };
});
