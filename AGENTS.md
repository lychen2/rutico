# Repository Guidelines

## Project Overview

T3 Code controls coding agents using existing provider accounts. A Node server owns execution and workspace data; web, desktop, and mobile clients control it locally or remotely.

## Architecture & Data Flow

Typed WebSocket RPC → V2 command → SQLite commit (events, projections, receipt, outbox) → post-commit worker → provider adapter → client projection. Commands serialize per thread; a receipt confirms intent, not provider completion. Reuse command IDs on retry. Check persisted replay and older clients when changing wire schemas. Checkpoints use hidden Git refs.

`packages/client-runtime` owns connections, reconnects, and state atoms per environment. Clients supply platform services; remote operations target the owning environment. See the [architecture guide](docs/internals/overview.md).

OMP is built in alongside Pi. It launches `omp --mode rpc-ui`; the adapter maps todos into shared plan events. Check extension changes with the installed OMP loader and tool/RPC APIs.

T3 Code is truly open. We share our roadmap, we share how we think about things, and of course we share all our code. A large number of our users run forks (our MIT license covers source code only, not T3 Code's trademarks or branding; see [TRADEMARK.md](TRADEMARK.md)). We work in the open, and should strive to stay that way.

## Key Directories

- `apps/server`: RPC, orchestration, persistence, checkpoints. `packages/provider-*`: adapters and test support.
- `apps/web`: React/Vite UI. `apps/desktop`: Electron host and IPC around web. `apps/mobile`: Expo/React Native client. `apps/marketing`: Astro site.
- `packages/contracts`: Effect Schema wire types. `packages/client-runtime`: shared client logic. `packages/shared`: utilities with subpath exports, no barrel.

## Development Commands

From the root, use `vp i`, `vp run dev` (server + web), or `vp run dev:desktop`. Build with `vp run build` or `vp run build:desktop`. For mobile, install with `vp run mobile:install ios [device-id]` (or `android`), then run `vp run dev:client` in `apps/mobile`.

Use `vp test run <files> -t '<name>'`, `vp lint <files>`, `vp fmt --check <files>`, and `vp run --filter @t3tools/web typecheck`. Before pushing, run `vp run check:changed`. See [development](docs/operations/development.md) and [release](docs/operations/release.md). Verify UI changes before switching installs; build Windows and Android release artifacts from the same verified commit.

<a name="taste"></a>

## Code Conventions & Common Patterns

- Keep RPC, HTTP, and MCP handlers thin: decode, call a domain service, map typed errors. Use `Context.Service`, `yield*` dependencies, layers, and `Schema.TaggedError` with structured context. Use `Effect.fn("Service.operation")` for reusable operations, `Effect.gen` for inline programs, and scopes for resources. Read [Effect services](docs/internals/effect-services.md) for server work.
- Use `createEnvironmentRpcCommand` for RPC mutations. Extend `CLIENT_GUARDED_RPC_SCOPES` and use `permissionAtom` for protected actions; verify destination grants at execution. Keep raw RPC in `rpc/`.
- Derive React state in render; act in handlers. Justify effects that synchronize external systems. Use UI primitive variants, not call-site restyles. See [web UI](docs/internals/web-ui.md) for React Compiler and composition rules.
- Prefer inference, `import type`, and short invariant comments. Match nearby names (`WorkspacePaths.ts`, `*.logic.test.ts`). Check applicable clients, entry points, adapters, MCP/schedules, connection modes, reverse actions, and [translations](docs/internals/i18n.md).

### Documentation

Update existing docs when a contract changes: `docs/internals/` for constraints, `docs/user/` for workflows, `docs/operations/` for runbooks. Do not commit scratch work or PR evidence. Open PRs only on request; check the forge and [CONTRIBUTING.md](CONTRIBUTING.md).

## Important Files

- Server: `apps/server/src/bin.ts`, `server.ts`, `ws.ts`, and `orchestration-v2/{Orchestrator,EventSink,EffectWorker}.ts`.
- Wire: `packages/contracts/src/{rpc,orchestrationV2}.ts`. OMP: `packages/provider-pi/src/server/{driver,adapter,mcpInjection}.ts`.
- Client entries: `apps/web/src/bootstrap.ts`, `apps/desktop/src/main.ts` and `preload.ts`, `apps/mobile/index.ts`.
- Tooling: `vite.config.ts` (tasks, tests, fmt/lint), `pnpm-workspace.yaml` (catalogs/patches), `tsconfig.{base,effect}.json`, `t3.json` (worktree setup).

## Runtime/Tooling Preferences

- Use Vite+ with the Node 26.13.1 and pnpm 12.14.0 pins in `package.json`, not Bun except for scripts that require it. Use package tasks (`effect-tsgo tsrs --noEmit`; Astro for marketing). `.repos/` is read-only reference source; never import it.
- Wait while `.t3/setup-running` names a live PID; inspect `.t3/setup-failed` on failure. Use worktree `.t3` or an explicit `--home-dir`; never write to or run dev against `~/.t3/userdata`.
- Stop only your own process tree using tracked PIDs, never name/path patterns. Do not detach without permission. Never set `VITE_HTTP_URL` or `VITE_WS_URL`; use `vp run dev --share` and give the tester the pairing URL privately without consuming it.

## Terminology

- **you** = the agent reading this file. **we / us / maintainers** = Theo, Julius, and the people building T3 Code. **user** = person driving coding agents in T3 Code. **agent** = coding agent running inside T3 Code.
- Domain terms (environment, project, thread, turn, provider, checkpoint, etc.): [00_glossary.md](docs/internals/00_glossary.md).

## Testing & QA

### Verifying

Use Vitest via `vp`: logic in Node, web `*.browser.test.{ts,tsx}` in Chromium/Playwright with `await using screen = await render(...)` from `apps/web/test/render.tsx`. Test backend behavior at the lowest failing layer. Extend existing cases first. No coverage threshold; leave repo-wide checks to CI unless asked.

Drain `OrchestrationEffectWorkerV2` or await persisted events or `Deferred`; no sleeps, polling, retries, or per-test timeouts. Follow the [test policy](docs/internals/testing.md) for deterministic fixtures and regression proof. The primary agent verifies visible changes once with `test-t3-app` or `test-t3-mobile`; use Replay (dev) unless a real provider is required. Use [scenarios](docs/operations/scenarios.md) for base/head proof, [evals](evals/README.md) for prompts/MCP copy, and [SECURITY.md](SECURITY.md) before audits.

### Test data

With dev stopped, `vp run migrate-dev-db` refreshes isolated V2 state. For plain clones pass `--base-dir <clone>/.t3`, then launch with `--home-dir <clone>/.t3`. Copy from live state read-only; never symlink or copy back.

### Checklists & Conventions

- **Entry points.** Chat view, Settings, command palette, and keybindings. Fixing one is not fixing the feature.
- **Clients.** Web, desktop (Electron shell/IPC), and both mobile clients (`apps/mobile` React Native and `apps/mobile-nitro` Nitro UI). Shared logic lives in `packages/client-runtime`.
- **Providers.** Every provider adapter needs a decision, even if the decision is "not supported here".
- **Agents.** Capabilities a user triggers should be service methods reachable by MCP tools and scheduled tasks, not inline handler code.
- **Contracts.** Wire changes go in `packages/contracts` so server, web, mobile, and desktop follow.
- **Reverse states.** Every way in needs a way out and a way to see it (snooze/unsnooze, close/reopen). A one-way door is a bug.
- **Connection modes.** Local, remote/relay, and tunnel; multi-device and multi-environment.
- **Languages.** Translate user-facing copy in `apps/{web,mobile}/src/i18n/translations` (`vp run i18n:generate` / `vp run i18n:check`) and `apps/marketing/src/i18n`. See [14_i18n.md](docs/internals/14_i18n.md).
- **Docs.** Check whether the change makes existing guidance inaccurate. Follow [Documentation](#documentation).

## Dev servers and test data

See [00_development.md](docs/operations/00_development.md) for setup, ports, seeding (`vp run migrate-dev-db`), and [reusable dev auth](docs/operations/00_development.md#reusable-dev-credential). Agent-specific rules:

- **Worktree setup:** Wait while `.t3/setup-running` names a live PID; do not run `vp i` concurrently. If no `.t3/setup-*` marker exists, run `vp i` yourself.
- **Process lifecycle:** Start dev servers, Metro, and builds from your own shell so they exit with your session—never detach with `systemd-run`, `nohup`, `setsid`, or `tmux` unless asked. Stop background tasks with your harness's own stop (`vp` does not forward SIGTERM to child Vite/server processes).
- **Sharing (`vp run dev --share`):** Wait for `pairingUrl:` and hand the full URL to the user. Never wire `tailscale serve` by hand, open the URL yourself, or consume the user's one-time pairing link. Mint another with `node apps/server/src/bin.ts pair` if needed.
- **Test data:** Always copy in (never symlink) and refresh `statev2.sqlite`, not `state.sqlite`. Bring `secrets` / `settings.json` only if the flow under test needs them.
- **Extra checkouts:** Put `git worktree add` next to this worktree, not in `/tmp`, and remove it when done.

## Verifying

- Before you push, run `vp run check:changed`. **Do not run repo-wide checks** (`vp run -r test`) unless asked—CI owns the full suite.
- Iterate with `vp test run <files>` (add `-t "<name>"` for large files) and `vp run check <paths>` (format, lint, type errors and the Effect rules in one pass; without paths it checks the whole workspace in about a minute). Plain `vp lint` and `vp check` fail with an unknown `effecttsgo` plugin: only this script loads the Effect build of Oxlint. Run `node -e` snippets from the owning package (`effect` does not resolve from repo root).
- Proof of a fix is not automatically a permanent test: commit a new test only when it clears the keep bar in [15_testing.md](docs/internals/15_testing.md) (zero new tests is valid, and almost never add a new standalone test file for a single bug fix). Follow [15_testing.md](docs/internals/15_testing.md) for draining async work (no sleeps/polling), web browser tests (`await using screen = await render(...)`), and real-app [Scenarios](docs/internals/15_testing.md#scenarios) (`vp run scenarios:prove`).
- Give user-visible frontend changes one integrated pass in a real client: `test-t3-app` for web, `test-t3-mobile` for mobile (primary agent only; subagents do not launch dev servers). Inspect the rendered result and walk the flow as a user using the feature—checking layout, visual hierarchy, and ergonomics—and fix anything rough until you are satisfied before handing back. Use the free `Replay (dev)` provider unless the change depends on a real provider (then pick its cheapest model, e.g. Haiku or Luna). On mobile, run `vp run mobile:install <ios|android> [device-id]` before Metro rather than rebuilding from scratch.

## Evals

`evals/` checks how real models behave with T3 Code's model-facing text: agent instructions, MCP tool descriptions and schemas, and generated titles. Before changing that text, read [evals/README.md](evals/README.md) and run the evals it names. When fixing a model behavior bug, add a case that fails before the fix.

## Pull requests

- Never make a PR unless the developer explicitly asks you to do so.
- `origin` is not always GitHub. Check `git remote get-url origin` before your first forge command and use that forge's CLI and skill. See [Forge mirror](docs/operations/00_development.md#forge-mirror-optional).
- Conventional commit titles, plain language: `fix(web): new threads no longer spike CPU`.
- Body: the problem in a sentence or two, then how you fixed it. In Verification, list your proof (including ephemeral repro output or captures); `Tests kept: none` is normal when a fix does not clear the keep bar. End with the model and harness that did the work.
- UI changes need before/after images; motion or timing needs a short video. Upload PR evidence to GitHub—never commit PR-only screenshots or assets.
- One request is one PR. Split only when asked. Outside contributions follow [CONTRIBUTING.md](CONTRIBUTING.md#one-problem).
- When babysitting: call `watch_pull_request` and end your turn. Do not poll or sleep. Verify each bot finding against the source, fix real ones, dismiss false positives with a written reason. Stay quiet when nothing is new; stop when bots are green on the latest commit.

## Documentation

Most code changes do not need an internal documentation change. Agents can read the code.

- `docs/internals/` is for architectural decisions and their reasons, constraints that span components, and implementation traps that are hard to discover from the source. Before adding a paragraph, ask what a maintainer would get wrong without it. If reading the relevant code answers the question, leave it out.
- Do not document every feature, enumerate fields, methods, constants, timeouts, or migration numbers, narrate control flow, maintain file catalogs, or append PR summaries. Anything that can drift will drift; types, tests, and code already record the implementation. The glossary defines shared vocabulary; it is not a feature index.
- A local reason the code can't show goes in a short nearby code comment. Use an internal doc when the reasoning crosses boundaries or needs context the code cannot carry well. Link to the relevant source instead of copying it.
- When a documented decision or constraint changes, rewrite or remove the affected text. Do not append another account of the new behavior. A new internal page needs a distinct, durable reason to exist.
- `docs/user/` helps users accomplish tasks in the shipped product's voice, without implementation details or contributor tooling. Focus on what a feature does, how to start, and anything unintuitive—not descriptions of buttons, layouts, or UI tweaks.
- `docs/operations/` holds maintainer setup, release, and debugging runbooks. Keep end-user server instructions in `docs/user/`.

## Plans and work artifacts

- Do not commit implementation plans, research notes, or agent scratch files (keep temporary material outside the worktree).
- Track active maintainer work in its GitHub issue or project item; external proposals belong in Ideas discussions. A merged PR is the implementation record.

## Where code lives

- `apps/server` - WebSocket, event-sourced orchestration (`Orchestrator` → `EventSink` → `EffectWorker`), providers, checkpointing. Read [02_effect-services.md](docs/internals/02_effect-services.md) and `.repos/effect/LLMS.md`.
- `apps/web` - React/Vite UI. `apps/desktop` wraps it; `apps/mobile` is React Native; `apps/mobile-nitro` is the Nitro UI mobile client; `apps/marketing` is the site.
- `packages/contracts` - Effect/Schema wire contracts plus small derived helpers. No heavy runtime logic.
- `packages/shared` - shared runtime utils, subpath exports, no barrel.
- `packages/client-runtime` - client connection and domain state shared by web and mobile.
- `.repos/` - vendored read-only references. Never edit or import from them (`vpr sync:repos` updates them; if sparse-checked-out, read via `git show origin/main:.repos/<path>`).

### Internal docs by area

Read the matching doc before changing code in that area; code review enforces them.

| Area                                       | Read first                                                                                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture & orchestration               | [00_glossary.md](docs/internals/00_glossary.md), [01_architecture.md](docs/internals/01_architecture.md)                                                                                          |
| Server Effect services & errors            | [02_effect-services.md](docs/internals/02_effect-services.md)                                                                                                                                     |
| Providers & ACP                            | [03_providers.md](docs/internals/03_providers.md)                                                                                                                                                 |
| Auth, MCP, guest links, assets, security   | [04_environment-auth.md](docs/internals/04_environment-auth.md), [SECURITY.md](SECURITY.md)                                                                                                       |
| Remote routes, peer links, previews        | [05_remote.md](docs/internals/05_remote.md)                                                                                                                                                       |
| T3 Connect & relay                         | [06_t3-connect.md](docs/internals/06_t3-connect.md)                                                                                                                                               |
| Server updates & crash recovery            | [07_server-updates.md](docs/internals/07_server-updates.md)                                                                                                                                       |
| Client connection & sync runtime           | [09_connection-runtime.md](docs/internals/09_connection-runtime.md)                                                                                                                               |
| Web UI primitives, styles & React Compiler | [10_web-ui.md](docs/internals/10_web-ui.md)                                                                                                                                                       |
| Mobile layout, navigation & dev lifecycle  | [11_mobile-layout.md](docs/internals/11_mobile-layout.md), [12_mobile-navigation.md](docs/internals/12_mobile-navigation.md), [13_mobile-development.md](docs/internals/13_mobile-development.md) |
| Translations & UI copy                     | [14_i18n.md](docs/internals/14_i18n.md)                                                                                                                                                           |
| Writing & reviewing tests                  | [15_testing.md](docs/internals/15_testing.md)                                                                                                                                                     |
| Wire budgets, server metrics & perf        | [16_performance-regressions.md](docs/internals/16_performance-regressions.md)                                                                                                                     |
| Repo & package scripts                     | [17_scripts.md](docs/internals/17_scripts.md)                                                                                                                                                     |

## Taste

- Complexity belongs at the adapter boundary. Orchestration stays pure, UI stays dumb.
- Client mutations use `createEnvironmentRpcCommand`, declare protected methods in `CLIENT_GUARDED_RPC_SCOPES`, and gate UI with `permissionAtom` (server stays authoritative). Keep raw RPC clients inside `rpc/`.
- Server features are Effect services using `Effect.fn("Service.operation")` with thin transport handlers; see [02_effect-services.md](docs/internals/02_effect-services.md).
- `apps/web/src/components/ui` exports own their look (`shadcn/no-restyle` enforces this); see [10_web-ui.md](docs/internals/10_web-ui.md).
- Inferred types over annotations. `any` is the enemy.
- Default to no comment. Write one only for a constraint, external quirk, or invariant the code can't show (1–4 lines max; `t3code/no-low-value-comments` enforces this).
- React effects are only for synchronizing with external systems. Derive in render and act in handlers; any remaining effect states its reason via `// oxlint-disable-next-line t3code/no-unreasoned-state-sync -- <why>`.
- No continuously repainting animations; they peg the GPU on high-refresh displays.
- Security matters, but do not over-index on dev-mode or maintainer-only features. Read [SECURITY.md](SECURITY.md) before auditing or triaging reports.
- If a rule here fights the task in front of you, say so loudly and get a human sign-off before breaking it.
