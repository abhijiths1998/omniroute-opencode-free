# OmniRoute + OpenCode, free models only: one-shot setup for Windows 10/11.
# Easiest: double-click setup.cmd. Or from PowerShell:
#   powershell -ExecutionPolicy Bypass -File setup.ps1            install, start, ask for API keys here,
#                                                                 test models, configure OpenCode + kit
#   powershell -ExecutionPolicy Bypass -File setup.ps1 -Ui        use the browser setup page instead
#   powershell -ExecutionPolicy Bypass -File setup.ps1 -Update    also update OmniRoute + OpenCode
# API keys: a variable already in your environment is used; otherwise you're asked once and the
# answer is saved as a user environment variable (an empty answer creates it empty).
# Safe to re-run: it keeps working provider keys, re-tests models and rebuilds the combos.
param([switch]$Update, [switch]$Cli, [switch]$Ui)   # -Cli is the default now; kept for old instructions
$ErrorActionPreference = 'Stop'
$Port = if ($env:OMNIROUTE_PORT) { $env:OMNIROUTE_PORT } else { '20128' }

function Say($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Ok($m)  { Write-Host "  + $m" -ForegroundColor Green }
function Die($m) { Write-Host "x $m" -ForegroundColor Red; exit 1 }
function Have($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
# Add newly installed tools' PATH entries without dropping this session's own entries.
function Refresh-Path {
  $known = $env:Path -split ';' | Where-Object { $_ }
  $fresh = ([Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
            [Environment]::GetEnvironmentVariable('Path', 'User')) -split ';' | Where-Object { $_ -and ($known -notcontains $_) }
  $env:Path = (@($known) + @($fresh)) -join ';'
}
function Check($what) { if ($LASTEXITCODE -ne 0) { Die "$what failed (exit $LASTEXITCODE)" } }

# OmniRoute needs Node >=22.22.2 <23, or 24-26.
function Test-NodeOk {
  if (-not (Have node)) { return $false }
  $v = ((node --version) -replace '^v', '').Split('.') | ForEach-Object { [int]$_ }
  return (($v[0] -eq 22 -and ($v[1] -gt 22 -or ($v[1] -eq 22 -and $v[2] -ge 2))) -or ($v[0] -ge 24 -and $v[0] -lt 27))
}

# ---------- 1. Node.js ----------
Say 'Checking Node.js'
if (-not (Test-NodeOk)) {
  if (-not (Have winget)) { Die 'Install Node.js 24 LTS from https://nodejs.org, then re-run this script.' }
  Write-Host '  Installing Node.js LTS with winget...'
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
  if (-not (Test-NodeOk)) { Die "Node.js is missing or too old ($(node --version 2>$null)). Install Node.js 24 LTS from https://nodejs.org, then re-run." }
}
Ok "node $(node --version)"

# ---------- 2. OmniRoute ----------
Say 'OmniRoute'
$npmFlags = @()
# npm 11+ blocks install scripts unless allowed; OmniRoute's postinstall is required.
if ([int]((npm.cmd --version).Split('.')[0]) -ge 11) {
  $npmFlags += '--allow-scripts=omniroute,keytar,onnxruntime-node,@parcel/watcher,@swc/core,protobufjs,esbuild'
}
if (-not (Have omniroute) -or $Update) {
  npm.cmd install -g @npmFlags omniroute@latest; Check 'npm install omniroute'
  Refresh-Path
}
Ok 'omniroute installed'

# ---------- 3. OpenCode ----------
Say 'OpenCode'
if (-not (Have opencode) -or $Update) {
  npm.cmd install -g opencode-ai@latest; Check 'npm install opencode-ai'
  Refresh-Path
}
if (-not (Have opencode)) { Die 'OpenCode did not install. See https://opencode.ai/docs' }
Ok "opencode $(& (Get-Command opencode).Source --version)"   # .cmd shim or .exe

# ---------- 4. Start OmniRoute (and at every login) ----------
Say "Starting OmniRoute on port $Port"
function Test-Healthy {
  try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "http://localhost:$Port/api/health" | Out-Null; $true } catch { $false }
}
if (Test-Healthy) {
  Ok 'already running'
  if ($Update) { try { omniroute.cmd stop *> $null } catch {}; Start-Sleep 2 }
}
if (-not (Test-Healthy)) {
  try { omniroute.cmd autostart enable --no-tray *> $null } catch {}   # Startup-folder entry
  Start-Process -WindowStyle Hidden -FilePath 'omniroute.cmd' -ArgumentList 'serve', '--no-open', '--no-tray', '--port', $Port
  Ok 'started in the background (also starts at login)'
}

for ($i = 0; $i -lt 45 -and -not (Test-Healthy); $i++) { Start-Sleep 2 }
if (Test-Healthy) { Ok 'OmniRoute is answering' } else { Write-Host '  ! OmniRoute is still starting; the next step waits for it' }

# ---------- 5. Providers, combos, OpenCode config ----------
if ($env:SETUP_SKIP_CONFIGURE -eq '1') { Ok 'install finished (configure skipped)'; exit 0 }
if ($Ui) {
  Say 'Opening the setup UI in your browser (close this window when you are done)'
  node "$PSScriptRoot\ui\server.mjs" --omniroute-port $Port
} else {
  node "$PSScriptRoot\configure.mjs" --port $Port; Check 'configure'
  Write-Host 'Open a new terminal (so PATH and API key variables apply), cd into a project and run: opencode'
}
