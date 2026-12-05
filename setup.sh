#!/usr/bin/env bash
# OmniRoute + OpenCode, free models only: one-shot setup for Linux and macOS.
#   bash setup.sh            install what's missing, start OmniRoute, ask for API keys in the
#                            terminal, test models, write the OpenCode config and install the kit
#   bash setup.sh --ui       use the browser setup page instead of terminal prompts
#   bash setup.sh --update   also update OmniRoute and OpenCode to the latest versions
# API keys: a variable already in your environment is used; otherwise you're asked once and the
# answer is saved as a user environment variable (an empty answer creates it empty).
# Safe to re-run: it keeps working provider keys, re-tests models and rebuilds the combos.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${OMNIROUTE_PORT:-20128}"
UPDATE=0; MODE=cli
for a in "$@"; do
  case "$a" in
    --update) UPDATE=1 ;;
    --cli) MODE=cli ;;   # default; kept for old instructions
    --ui) MODE=ui ;;
    *) echo "unknown option: $a (use --update, --cli, --ui)"; exit 2 ;;
  esac
done

say()  { printf '\033[36m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[32m  ✓\033[0m %s\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# OmniRoute needs Node >=22.22.2 <23, or 24-26.
node_ok() {
  have node || return 1
  node -e 'const [a,b,c]=process.versions.node.split(".").map(Number);
    process.exit((a===22&&(b>22||(b===22&&c>=2)))||(a>=24&&a<27)?0:1)'
}

add_to_path_rc() { # $1 = dir
  local line="export PATH=\"$1:\$PATH\""
  for rc in "$HOME/.bashrc" "$HOME/.zshrc" "$HOME/.profile"; do
    [[ -f "$rc" ]] && ! grep -qF "$1" "$rc" && printf '\n%s\n' "$line" >> "$rc"
  done
  export PATH="$1:$PATH"
}

# ---------- 1. Node.js ----------
say "Checking Node.js"
if ! node_ok; then
  echo "  Node.js 24 LTS is needed (found: $(node --version 2>/dev/null || echo none)). Installing with sudo..."
  if have pacman; then sudo pacman -S --needed --noconfirm nodejs npm
  elif have apt-get; then
    curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
    sudo apt-get install -y nodejs
  elif have dnf; then sudo dnf install -y nodejs npm
  elif have zypper; then sudo zypper --non-interactive install nodejs24 npm24
  elif have brew; then brew install node
  else die "Install Node.js 24 LTS from https://nodejs.org, then re-run this script."
  fi
  node_ok || die "Node.js $(node --version) is too old. Install Node.js 24 LTS (https://nodejs.org or 'fnm install 24'), then re-run."
fi
ok "node $(node --version)"

# Global npm installs without sudo: use ~/.npm-global if the system prefix isn't writable.
GROOT="$(npm root -g)"
[[ -d "$GROOT" ]] || GROOT="$(npm config get prefix)"
if [[ ! -w "$GROOT" ]]; then
  mkdir -p "$HOME/.npm-global"
  npm config set prefix "$HOME/.npm-global"
  add_to_path_rc "$HOME/.npm-global/bin"
  ok "npm global packages go to ~/.npm-global (added to PATH)"
fi

# ---------- 2. OmniRoute ----------
say "OmniRoute"
NPM_FLAGS=()
# npm 11+ blocks install scripts unless allowed; OmniRoute's postinstall is required.
[[ "$(npm --version | cut -d. -f1)" -ge 11 ]] && NPM_FLAGS+=("--allow-scripts=omniroute,keytar,onnxruntime-node,@parcel/watcher,@swc/core,protobufjs,esbuild")
if ! have omniroute || (( UPDATE )); then
  npm install -g ${NPM_FLAGS[@]+"${NPM_FLAGS[@]}"} omniroute@latest  # safe with an empty array on bash 3.2
fi
ok "omniroute $(node -p "require(\"$(npm root -g)/omniroute/package.json\").version")"

# ---------- 3. OpenCode ----------
say "OpenCode"
[[ -d "$HOME/.opencode/bin" ]] && export PATH="$HOME/.opencode/bin:$PATH"
if ! have opencode; then
  curl -fsSL https://opencode.ai/install | bash
  export PATH="$HOME/.opencode/bin:$PATH"
elif (( UPDATE )); then
  opencode upgrade || true
fi
have opencode || die "OpenCode did not install. See https://opencode.ai/docs"
ok "opencode $(opencode --version)"

# ---------- 4. Start OmniRoute (and on every login) ----------
say "Starting OmniRoute on port $PORT"
healthy() { curl -fsS -m 10 "http://localhost:$PORT/api/health" >/dev/null 2>&1; }
if healthy; then
  ok "already running"
  (( UPDATE )) && have systemctl && systemctl --user restart omniroute.service 2>/dev/null || true
else
  omniroute autostart enable --no-tray >/dev/null 2>&1 || true
  if have systemctl && systemctl --user daemon-reload 2>/dev/null && systemctl --user start omniroute.service 2>/dev/null; then
    ok "started as a systemd user service (starts at login)"
  else
    omniroute serve --daemon --no-open --no-tray --port "$PORT" >/dev/null 2>&1 &
    ok "started in the background"
  fi
fi

for _ in $(seq 1 45); do healthy && break; sleep 2; done
healthy && ok "OmniRoute is answering" || echo "  ! OmniRoute is still starting; the next step waits for it"

# ---------- 5. Providers, combos, OpenCode config ----------
[[ "${SETUP_SKIP_CONFIGURE:-}" == 1 ]] && { ok "install finished (configure skipped)"; exit 0; }
if [[ "$MODE" == ui ]]; then
  say "Opening the setup UI in your browser (Ctrl+C here when you are done)"
  exec node "$DIR/ui/server.mjs" --omniroute-port "$PORT"
fi
node "$DIR/configure.mjs" --port "$PORT"
echo "Open a new terminal (so PATH and API key variables apply), cd into a project and run: opencode"
