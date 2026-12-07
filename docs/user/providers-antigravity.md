# Antigravity

T3 Code runs Google's official Antigravity ACP agent on your selected environment. The default instance uses the host user's native Antigravity sign-in. Additional instances can sign in to separate Google accounts. Google controls model and plan access.

## Set up Antigravity

1. Open **Settings → Providers** (web or desktop), choose your environment, and enable **Antigravity**.
2. Install the managed runtime (requires 1.25+ GiB free disk space; supports macOS Apple Silicon/Intel, Linux x64/ARM64 glibc/musl, and Windows x64/ARM64).
3. Click **Sign in** and complete browser sign-in. Wait for T3 Code to confirm access and load models. (Once installed, you can also sign in from mobile.)

- **Remote sign-in**: Paste the temporary code (or full URL) from Google's completion page into T3 Code's code field.
- **Manual binary**: Install [Antigravity CLI](https://antigravity.google/docs/getting-started) and set **Binary path** to `agy`. Leave blank to prefer a compatible `agy` on `PATH` before falling back to the managed runtime.
- **Updates**: An outdated managed runtime updates with your other providers from the sidebar **Update** button (see [Updating](updating.md)), or from **Update Antigravity** in provider settings. Rutico requires Antigravity **1.5.1+** (1.5.22+ recommended); running threads finish on their original runtime.

### Sign-in methods

Choose **Sign-in method** in the Antigravity instance settings:

| Method                         | Credentials                                                             |
| ------------------------------ | ----------------------------------------------------------------------- |
| **Google account**             | Personal Google browser sign-in                                         |
| **Gemini Enterprise**          | Browser sign-in, GCP project, and GCP location                          |
| **Gemini API key**             | API key (no browser required)                                           |
| **Agent Platform / Vertex AI** | API key, or GCP project + location with Application Default Credentials |

API keys are stored outside `settings.json`, and ambient `GEMINI_API_KEY` / Google env vars do not override the instance's configured method.

## Models, planning, and goals

- Models (including Claude and GPT when included in your plan) and thinking levels come from your Antigravity account.
- Use `/plan` for planning, `/compact` to summarize (if supported by your runtime), or `/clear` for a fresh session.
- Antigravity runs as an ACP thin client without synthetic conversation-history replay, and ACP does not support native conversation truncation; **Edit from here** is not available on Antigravity threads.
- **Native goals**: Send `/goal <objective>` when supported by your runtime. Use **Stop** to interrupt, then tell Antigravity to stop pursuing it before starting new work (`pause`/`resume`/`clear` are not supported).
- **Subagents**: Batched subagent and `/swarm` activity is inspectable read-only via **Subagent work** (**Work** on mobile).
- Antigravity creates empty `.gemini/skills` and `.agents/skills` directories in workspaces on start (untracked by Git).
- When **Binary path** is blank, T3 prefers a compatible `agy` executable on `PATH` before falling back to the managed runtime.

### Skills and attachments

- **Project skills**: Loaded in priority order from `.gemini/skills`, `.agents/skills`, then `.agent/skills`.
- **Global skills**: Loaded from `~/.gemini/config/skills` or `~/.gemini/antigravity-cli/skills` (list `~/.agents/skills` in `~/.gemini/config/skills.json` or `.agents/skills.json` to include it).
- **Global MCP servers**: The native instance loads servers from `~/.gemini/config/mcp_config.json`. A new session waits up to 5 seconds for them to start before the first turn. Separate accounts do not inherit the native Antigravity MCP configuration.
- **Attachments**: Images and audio go directly to the model; PDFs and text files load as documents; videos and other files pass a saved file path (supported videos go natively to Gemini models).

## Multiple accounts and removal

To add another personal Google account, open **Settings → Providers → Add provider**, choose **Antigravity**, and give the instance a distinct name. Open its settings, click **Sign in**, and paste the code shown by Google. Select the named instance in the model picker when starting a thread.

Additional instances share the installed `agy` binary but keep their own sign-ins and sessions. Existing native instances keep their login and conversation history. Gemini Enterprise sign-in requires a native instance.

| Action                              | Effect                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------- |
| **Disable**                         | Stops sessions; keeps saved login and history.                          |
| **Sign out** (or `/logout` in chat) | Stops sessions and removes saved login; keeps history.                  |
| **Remove downloaded runtime**       | Deletes shared runtime after instances are disabled; keeps credentials. |

## Usage and troubleshooting

- Signing out of an additional instance stops only that instance's sessions and leaves other accounts signed in. Signing out of a native instance also signs out the host CLI.
- **Usage → Limits** shows Google account quotas through `agy usage --json`. Both native and separate instances need `agy` 1.5.22 or newer for quota reads.
- Use **Refresh provider status** (web/desktop) or **Refresh models** (mobile) to reload models and access.
- For `SUBSCRIPTION_REQUIRED` or account restriction errors, see [Google's account plans](https://antigravity.google/docs/plans).
