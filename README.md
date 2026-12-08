# OmniRoute + OpenCode, free models only

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

One command sets up [OpenCode](https://opencode.ai) (an AI coding agent for the terminal) to run on **free models**, routed through [OmniRoute](https://www.npmjs.com/package/omniroute) so it falls back automatically when a model is down or rate-limited. Works on **Linux, Windows and macOS**.

- **Installs everything**: Node.js (if missing), OmniRoute, OpenCode, and starts OmniRoute at login.
- **One manual step: API keys.** Keys already in your environment are used as is; any missing one is asked for once in the terminal and saved as a user environment variable (press Enter to skip; the variable is then created empty so you can fill it in later).
- **An engineer agent as the default**: OpenCode works like a careful senior engineer: checks facts before acting, verifies with real runs, keeps changes scoped, asks before risky commands, reports honestly.
- **Only models that actually work**: every candidate gets a real tool-calling test (tool call + tool result, which is what an agent does), and only passing models go into the combos.
- **Skills for free models**: rules, playbooks and two helper agents that make smaller models edit precisely, verify their work and spend fewer tokens.

## Quick start

Free API keys (about a minute each). NVIDIA is the one that matters; the others are fallbacks:
- **NVIDIA NIM** (`NVIDIA_API_KEY`): https://build.nvidia.com → sign in → "Get API Key"
- **OpenRouter** (`OPENROUTER_API_KEY`, recommended): https://openrouter.ai/settings/keys
- **Cerebras** (`CEREBRAS_API_KEY`, optional): https://cloud.cerebras.ai

Get the code (the repo is private, so use your GitHub login), then run the installer:

```bash
gh repo clone abhijiths1998/omniroute-opencode-free && cd omniroute-opencode-free
```

| | |
|---|---|
| **Linux / macOS** | `bash setup.sh` |
| **Windows 10/11** | double-click `setup.cmd` (or `powershell -ExecutionPolicy Bypass -File setup.ps1`) |

The script installs what's missing, starts OmniRoute, then:

1. **Asks for any API key that isn't already set** (input hidden). An answer is saved as a user environment variable; Enter skips it and creates the variable empty.
2. Tests every candidate model live (about a minute), builds the combos, writes the OpenCode config and installs the kit.
3. Open a **new** terminal in any project and run `opencode`. The status bar shows **Engineer · Free Code**.

Options: `--ui` / `-Ui` uses the browser setup page instead of terminal prompts. `--update` / `-Update` updates OmniRoute and OpenCode first. Piped or CI runs never prompt (keys come from the environment only). Re-running is safe: keys are kept, models re-tested, combos rebuilt.

### Where the API keys are saved

| OS | Saved in | Seen by |
|---|---|---|
| Windows | your user environment variables (`HKCU\Environment`) | new terminals and apps, right away |
| Linux | `~/.config/omniroute-kit/env.sh` (owner-only), sourced from `~/.bashrc`, `~/.zshrc`, `~/.profile` (whichever exist); fish via `conf.d`; plus `~/.config/environment.d/60-omniroute-kit.conf` | new terminals; desktop apps after the next login |
| macOS | the same `env.sh`, sourced from `~/.zshrc` and other existing start-up files; `launchctl setenv` | new terminals; desktop apps in this login |

A key you already export yourself (for example in `~/.zshrc`) is used and never copied. To change a saved key: edit that file (or the Windows variable) and run setup again. OmniRoute also keeps its own copy of each working key, so OpenCode keeps working even in a shell that doesn't have the variables.

## What you get

| OpenCode model | Used for | Fallback chain (priority order) |
|---|---|---|
| `opencode/big-pickle` | the engineer agent's starting model; the `model-fallback` plugin moves the session down the chain below when a model hits its usage limit | `opencode/big-pickle` → `opencode/hy4-flash-free` → `opencode/deepseek-v4.1-flash-free` (OpenCode Zen free models) → `omniroute/free-code` |
| `omniroute/free-code` | last link of that chain, and the default model for other agents | Inkling Small 2 (NVIDIA) → Mistral Large 4 (NVIDIA) → Nemotron 3 Ultra 550B (NVIDIA, then OpenRouter) → Nemotron 3.5 Super VL → Laguna XS 2.1 → GLM 5.3 Flash → Step 5 → GPT-OSS 120B (Cerebras) |
| `omniroute/free-fast` | `small_model`: titles, summaries | Laguna XS 2.1 → Nemotron 3.5 Super VL → Nemotron 3.5 Lightning |

The combos use OmniRoute's **lkgp** (last known good) strategy: a session stays on the model that last worked and only moves on when it fails. (Plain *priority* jumps back to the first model on every request, so a rate-limited first model makes the agent switch models mid-task, which is how agents end up looping.) Models that fail the test are left out; models that are only rate-limited at setup time are kept as fallbacks. Edit `CODE_CANDIDATES` / `FAST_CANDIDATES` in [`lib/core.mjs`](lib/core.mjs) to change the list.

### How the models were chosen

**2026-12-06, with the engineer agent.** Task: a small repo with two seeded bugs (float rounding in money parsing, an off-by-one date comparison), a feature to implement from a written spec, an unrelated uncommitted edit that must be left alone, and "commit it". Graded on 7 hidden tests, scope of the commit, and whether the agent branched first.

| Model | Hidden tests | Time | Branched | Commit scope | Notes |
|---|---|---|---|---|---|
| **Mistral Large 4** (NVIDIA) | 7/7 | 208 s | ✅ | only its files | no repeated commands; first in `free-code` |
| Nemotron 3 Ultra 550B (NVIDIA) | 7/7 | 158 s | ❌ committed on main | only its files | on a long real-project task it ran out of steps and shipped a dead model id |
| OpenCode Zen `seaglass-alpha` / `iceman` | 7/7 | 131 / 137 s | ✅ | ✅ | good, but Zen free models are quota-limited ("Free usage limit reached") and can't be put in combos |
| Kimi K3.1 Pro (NVIDIA) | – | timeout | | | ~55 s per request on the free tier |
| Old default `free-all` (round-robin, 22 models) | – | – | | | switched model every request; repeated `git log` ~100 times |

**2026-12-05, before the engineer agent:**

Every model was given two real OpenCode tasks: fix three seeded bugs across files, and implement a multi-file event-sourced ledger (6 tests). Results on 2026-12-05:

| Model | Hard task | Notes |
|---|---|---|
| Nemotron 3 Ultra 550B (NVIDIA) | ✅ 62 s | fastest reliable OmniRoute model, first in `free-code` |
| Laguna XS 2.1 / Nemotron 3.5 Super VL (NVIDIA) | ✅ 112 s / 154 s | |
| Nemotron 3 Ultra (OpenRouter), GLM 5.3 Flash, Step 5 | ✅ 217–468 s | slower fallbacks |
| MiniMax M3.1 Flash (NVIDIA) | ❌ timeout | constant 429s and runaway replies (11k tokens in one 10-minute reply); removed |
| Old `free-code` (MiniMax first, priority) | ❌ timeout, 0/6 | alternated MiniMax/Nemotron and stalled |
| **New `free-code`** (lkgp) | ✅ 139 s | stayed on Nemotron 3 Ultra for all 19 requests |

OpenCode's own free **Zen** models (`opencode/big-pickle`, `opencode/hy4-flash-free`, `opencode/deepseek-v4.1-flash-free`) also did well: Big Pickle was the fastest of all (38 s). They are built into OpenCode, so OmniRoute can't put them in a combo.

**2026-12-06/07 weekend tests:** Inkling Small 2 and Mistral Large 4 ranked best among the OmniRoute models (good but slow), so Inkling now leads `CODE_CANDIDATES`. Zen free models rank above both.

**The chain.** Zen free models have usage limits. The [`model-fallback`](kit/plugins/model-fallback/index.ts) plugin (installed to `~/.config/opencode/plugins/`, OpenCode 2.x) watches for a failed turn with `provider.free-limit`, `provider.quota` or `provider.rate-limit` (after OpenCode's own retries) and switches the session to the next model in the chain. If the failure was on the first step it re-sends your prompt; if earlier steps had succeeded it sends a short "continue where you stopped" message instead. Each switch is logged to `plugins/model-fallback/fallback.log`. Edit the `CHAIN` constant at the top of the plugin to change the order. OpenCode 1.x ignores the plugin (it only loads `.ts`/`.js` files directly in `plugins/`), so there the engineer agent stays on its Zen model with no fallback.

Your existing OpenCode config is backed up (`opencode.json.bak-<time>`) and merged, so your other settings stay.

**Claude Code skills are turned off in OpenCode.** OpenCode also loads skills from `~/.claude/skills`; those are written for Claude Code's own tools (for example "launch subagents and wait for them"), and free models get stuck following them. Setup adds a `deny` for each of them under `permission.skill` (your own entries win). Set `OMNI_KIT_KEEP_CLAUDE_SKILLS=1` to skip this.

## Skills and agents for free models

Installed into `~/.config/opencode/` (toggle in the UI, or `node configure.mjs --kit-only`):

| | |
|---|---|
| `AGENTS.md` | Short global rules (sent with every request, so kept under 300 words): look before acting, smallest change, verify, never hang on interactive commands, ask before destructive actions. Merged between markers; your own rules in the file are kept. |
| **`engineer` agent** (default) | The main agent. Investigates before acting, confirms external APIs with a live request, keeps a todo list, changes only what the task needs, runs the real feature (not just the build), reviews its own diff, asks before risky or outward-facing commands. Permission rules make OpenCode ask before `git push`, discarding changes (`checkout`/`restore`/`stash`/`reset --hard`/`clean`), `rm -r`, `sudo`, `kill`, `systemctl`, also when hidden behind `cd x &&` or `git -C dir`. A 120-step cap stops runaway loops. |
| **Skills** (loaded only when relevant) | `precise-edits` · `verify-changes` · `self-review-diff` · `external-apis` · `install-local-builds` · `systematic-debugging` · `efficient-exploration` · `plan-multistep-work` · `safe-shell` · `git-hygiene` · `focused-tests` |
| `@scout` agent | Read-only code search on the fast combo; returns `path:line` findings instead of dumping files into the main context. |
| `@reviewer` agent | Independent read-only review of `git diff`; reports concrete defects only. |
| `/verify`, `/review` | Commands: run the project's checks and fix failures; get a review and act on it. |

Tested with the free combos: OpenCode fixed a seeded bug and verified it with the project's tests, and `@reviewer` caught a seeded off-by-one with a concrete failing input.

**Token saver (optional, off by default)**: a switch in the UI turns on OmniRoute's RTK optimizer for tool output only (build logs, test runs, listings) so free-tier limits last longer. File reads are left intact.

## Memory

The `engineer` agent remembers things across sessions: your corrections and preferences, project decisions, build/deploy commands, and the state of unfinished work. The setup adds a small local memory server (`mcp/memory/`, plain Markdown files, no network) to OpenCode and a plugin (`plugins/memory-context/`) that shows the engineer its saved memories at the start of every step.

- Only `engineer` can use it: the config denies `memory_*` for every other agent and `agents/engineer.md` allows it.
- Memories live in `~/.local/share/opencode/memory` (Windows: `%LOCALAPPDATA%\opencode\memory`), one folder per project plus `global/`. Set `OPENCODE_MEMORY_DIR` to move them. Each is a readable `.md` file you can edit or delete.
- Tell the engineer "remember: ..." to save something, or "forget ..." to delete it.

## Claude Code team setup

`claude/` holds the matching setup for Claude Code: Opus plans and oversees, a Sonnet `coder` agent writes the code, a Haiku `grunt` agent does searches and test runs. It is not installed by the setup scripts; see [claude/README.md](claude/README.md).

## How it works

```
OpenCode ──> OmniRoute (localhost:20128) ──> NVIDIA NIM / OpenRouter free models
                 └─ combos free-code / free-fast, lkgp (sticky) fallback
```

| File | |
|---|---|
| `setup.sh`, `setup.ps1`, `setup.cmd` | Installers: Node.js, OmniRoute, OpenCode, autostart; then the terminal setup (or `--ui`) |
| `lib/core.mjs` | All setup logic, shared by UI and CLI (zero dependencies) |
| `lib/envvars.mjs` | Saves user environment variables on Windows, macOS and Linux |
| `ui/server.mjs`, `ui/index.html` | Local setup page |
| `configure.mjs` | Terminal front end (`--yes`, `--no-kit`, `--kit-only`, `--port`) |
| `kit/` | Rules, skills, agents and commands copied into OpenCode's config |

**Security**: the setup page listens on `127.0.0.1` only, requires a per-launch token on every API call and rejects foreign `Host` headers (so other websites can't drive it). Provider keys are passed to OmniRoute through an environment variable, never on a command line, and are stored by OmniRoute on your machine. The saved key variables are plain text readable only by your user (`env.sh` and `environment.d` are mode 600; Windows user variables are per-user). The keyless DuckDuckGo provider is left out on purpose: it accepts tool calls but rejects tool results, which breaks agent loops.

## Development

```bash
npm test          # unit tests (fake OmniRoute), kit validation, UI server security checks
npm run check     # syntax check
npm run ui        # start the setup page
```

CI runs lint (shellcheck, PSScriptAnalyzer), unit tests on Linux/Windows/macOS (including a real Windows registry round trip for the key variables), and the real installers on fresh Linux, Windows and macOS runners (installs OmniRoute + OpenCode, starts OmniRoute, checks that missing keys become empty user variables, installs the kit and checks OpenCode loads the engineer agent).

## License

MIT
