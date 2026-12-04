# OmniRoute + OpenCode, free models only

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

One command sets up [OpenCode](https://opencode.ai) (an AI coding agent for the terminal) to run on **free models**, routed through [OmniRoute](https://www.npmjs.com/package/omniroute) so it falls back automatically when a model is down or rate-limited. Works on **Linux, Windows and macOS**.

- **Installs everything**: Node.js (if missing), OmniRoute, OpenCode, and starts OmniRoute at login.
- **Local setup UI**: paste your keys, test models and set up OpenCode from a browser page. Prefer the terminal? Use `--cli`.
- **Only models that actually work**: every candidate gets a real tool-calling test (tool call + tool result, which is what an agent does), and only passing models go into the combos.
- **Skills for free models**: rules, playbooks and two helper agents that make smaller models edit precisely, verify their work and spend fewer tokens.

## Quick start

You need two free API keys (about a minute each):
- **NVIDIA NIM**: https://build.nvidia.com → sign in → "Get API Key"
- **OpenRouter**: https://openrouter.ai/settings/keys

Then:

| | |
|---|---|
| **Linux / macOS** | `bash setup.sh` |
| **Windows 10/11** | double-click `setup.cmd` (or `powershell -ExecutionPolicy Bypass -File setup.ps1`) |

The script installs what's missing, starts OmniRoute and opens the setup page at `http://127.0.0.1:20140`:

1. Paste the two keys and press **Save & test**.
2. Press **Test models & set up OpenCode** and wait about a minute.
3. Open a terminal in any project and run `opencode`.

Options: `--cli` / `-Cli` finishes in the terminal instead of the browser (also the default on Linux without a desktop). `--update` / `-Update` updates OmniRoute and OpenCode first. Re-running is safe: keys are kept, models re-tested, combos rebuilt.

## What you get

| OpenCode model | Used for | Fallback chain (priority order) |
|---|---|---|
| `omniroute/free-code` | default model | MiniMax M3.1 Flash → Nemotron 3 Ultra 550B (NIM, then OpenRouter) → GLM 5.3 Flash → Step 5 → Nemotron 3.5 Super VL (NIM, then OpenRouter) |
| `omniroute/free-fast` | `small_model`: titles, summaries | Laguna XS 2.1 → Nemotron 3.5 Super VL → Nemotron 3.5 Lightning |

*Priority* means OpenCode stays on the first model and only falls back when it errors or hits a limit, so a session doesn't hop between models. Models that fail the test are left out automatically; edit `CODE_CANDIDATES` / `FAST_CANDIDATES` in [`lib/core.mjs`](lib/core.mjs) to change the list.

Your existing OpenCode config is backed up (`opencode.json.bak-<time>`) and merged, so your other settings stay.

## Skills and agents for free models

Installed into `~/.config/opencode/` (toggle in the UI, or `node configure.mjs --kit-only`):

| | |
|---|---|
| `AGENTS.md` | Short global rules (sent with every request, so kept under 300 words): look before acting, smallest change, verify, never hang on interactive commands, ask before destructive actions. Merged between markers; your own rules in the file are kept. |
| **Skills** (loaded only when relevant) | `precise-edits` · `verify-changes` · `systematic-debugging` · `efficient-exploration` · `plan-multistep-work` · `safe-shell` · `git-hygiene` · `focused-tests` |
| `@scout` agent | Read-only code search on the fast combo; returns `path:line` findings instead of dumping files into the main context. |
| `@reviewer` agent | Independent read-only review of `git diff`; reports concrete defects only. |
| `/verify`, `/review` | Commands: run the project's checks and fix failures; get a review and act on it. |

Tested with the free combos: OpenCode fixed a seeded bug and verified it with the project's tests, and `@reviewer` caught a seeded off-by-one with a concrete failing input.

**Token saver (optional, off by default)**: a switch in the UI turns on OmniRoute's RTK optimizer for tool output only (build logs, test runs, listings) so free-tier limits last longer. File reads are left intact.

## How it works

```
OpenCode ──> OmniRoute (localhost:20128) ──> NVIDIA NIM / OpenRouter free models
                 └─ combos free-code / free-fast, priority fallback
```

| File | |
|---|---|
| `setup.sh`, `setup.ps1`, `setup.cmd` | Installers: Node.js, OmniRoute, OpenCode, autostart; then the UI or `--cli` |
| `lib/core.mjs` | All setup logic, shared by UI and CLI (zero dependencies) |
| `ui/server.mjs`, `ui/index.html` | Local setup page |
| `configure.mjs` | Terminal front end (`--yes`, `--no-kit`, `--kit-only`, `--port`) |
| `kit/` | Rules, skills, agents and commands copied into OpenCode's config |

**Security**: the setup page listens on `127.0.0.1` only, requires a per-launch token on every API call and rejects foreign `Host` headers (so other websites can't drive it). Provider keys are passed to OmniRoute through an environment variable, never on a command line, and are stored by OmniRoute on your machine. The keyless DuckDuckGo provider is left out on purpose: it accepts tool calls but rejects tool results, which breaks agent loops.

## Development

```bash
npm test          # unit tests (fake OmniRoute), kit validation, UI server security checks
npm run check     # syntax check
npm run ui        # start the setup page
```

CI runs lint (shellcheck, PSScriptAnalyzer), unit tests on Linux/Windows/macOS, and the real installers on fresh Linux and Windows runners (installs OmniRoute + OpenCode, starts OmniRoute, checks the UI, installs the kit).

## License

MIT
