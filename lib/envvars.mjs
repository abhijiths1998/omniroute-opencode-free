// Persistent user environment variables on Windows, macOS and Linux. Zero dependencies.
//
// Windows: HKCU\Environment (what "Edit environment variables for your account" writes), then a
//   settings-change broadcast so new terminals and apps see it without signing out.
// macOS / Linux: one managed file, ~/.config/omniroute-kit/env.sh (owner-only), sourced from the
//   shell start-up files that exist (bash, zsh, sh; fish gets its own conf.d file). On Linux the
//   values also go to ~/.config/environment.d/ so apps started from the desktop get them after the
//   next login; on macOS `launchctl setenv` covers desktop apps for the current login.
//
// A variable can be saved with an empty value: it then exists, so `{env:NAME}` in configs
// resolves cleanly, and setup knows the user already chose to skip that key.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";

export const KIT_ENV_MARK = "# omniroute-kit: environment";
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

// ---------------------------------------------------------------- pure helpers (tested)

/** POSIX sh single-quoting. */
export function shQuote(v) {
  return `'${String(v).replace(/'/g, `'\\''`)}'`;
}
/** fish single-quoting: only \\ and \' are special inside '...'. */
export function fishQuote(v) {
  return `'${String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
/** systemd environment.d: double quotes, escape \ " $ and backtick. */
export function envdQuote(v) {
  return `"${String(v).replace(/[\\"$`]/g, (c) => `\\${c}`)}"`;
}

/** Parse the managed env.sh back into a Map (only lines this module writes). */
export function parseEnvSh(text) {
  const vars = new Map();
  for (const line of String(text || "").split("\n")) {
    const m = /^export ([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/'\\''/g, "'");
    vars.set(m[1], v);
  }
  return vars;
}

export function renderEnvSh(vars) {
  const lines = [...vars].map(([k, v]) => `export ${k}=${shQuote(v)}`);
  return `${KIT_ENV_MARK} (written by setup; edit the values or re-run setup)\n${lines.join("\n")}\n`;
}
export function renderFish(vars) {
  return `${KIT_ENV_MARK}\n${[...vars].map(([k, v]) => `set -gx ${k} ${fishQuote(v)}`).join("\n")}\n`;
}
export function renderEnvd(vars) {
  return `${KIT_ENV_MARK}\n${[...vars].map(([k, v]) => `${k}=${envdQuote(v)}`).join("\n")}\n`;
}

/** The line added to shell start-up files. */
export function sourceLine(envFile, home) {
  const rel = envFile.startsWith(home) ? `$HOME${envFile.slice(home.length)}` : envFile;
  return `[ -f "${rel}" ] && . "${rel}"  ${KIT_ENV_MARK}`;
}

/** Which start-up files to hook: the ones that exist, plus a sensible default if none do. */
// POSIX-only (never runs on Windows), so POSIX paths even when tests run on Windows.
export function rcFilesFor(home, platform, exists = existsSync) {
  const all = [".bashrc", ".bash_profile", ".zshrc", ".profile"].map((f) => posix.join(home, f));
  const found = all.filter((f) => exists(f));
  if (platform === "darwin" && !found.includes(posix.join(home, ".zshrc"))) found.push(posix.join(home, ".zshrc")); // macOS default shell
  if (!found.length) found.push(posix.join(home, ".profile"));
  return found;
}

// ---------------------------------------------------------------- persistence

/**
 * Save NAME=value for the user, for future terminals and apps, and in this process.
 * @returns {{where: string[]}} human-readable list of what was updated
 */
export function persistEnv(name, value, { platform = process.platform, home = homedir(), env = process.env, run = spawnSync } = {}) {
  if (!NAME_RE.test(name)) throw new Error(`bad variable name: ${name}`);
  value = String(value ?? "");
  if (/[\r\n\0]/.test(value)) throw new Error(`${name}: value must be a single line`);
  env[name] = value;
  return platform === "win32" ? persistWindows(name, value, run) : persistPosix(name, value, { platform, home, env, run });
}

function persistWindows(name, value, run) {
  const r = run("reg", ["add", "HKCU\\Environment", "/v", name, "/t", "REG_SZ", "/d", value, "/f"], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`could not save ${name} (reg add): ${(r.stderr || r.error || "").toString().trim()}`);
  // Setting any user variable through .NET broadcasts WM_SETTINGCHANGE, so Explorer and new
  // terminals pick up the new value without a sign-out. A throwaway variable does it safely.
  run(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-Command", "[Environment]::SetEnvironmentVariable('OMNI_KIT_REFRESH','1','User');[Environment]::SetEnvironmentVariable('OMNI_KIT_REFRESH',$null,'User')"],
    { windowsHide: true },
  );
  return { where: ["your Windows user environment variables"] };
}

function persistPosix(name, value, { platform, home, env, run }) {
  const where = [];
  const cfgHome = env.XDG_CONFIG_HOME || join(home, ".config");
  const dir = join(cfgHome, "omniroute-kit");
  const envFile = join(dir, "env.sh");
  mkdirSync(dir, { recursive: true });
  const vars = parseEnvSh(existsSync(envFile) ? readFileSync(envFile, "utf8") : "");
  vars.set(name, value);
  writeFileSync(envFile, renderEnvSh(vars), { mode: 0o600 });
  chmodSync(envFile, 0o600); // holds API keys
  where.push(envFile);

  const line = sourceLine(envFile, home);
  for (const rc of rcFilesFor(home, platform)) {
    const text = existsSync(rc) ? readFileSync(rc, "utf8") : "";
    if (text.includes(KIT_ENV_MARK)) continue;
    appendFileSync(rc, `${text && !text.endsWith("\n") ? "\n" : ""}\n${line}\n`);
    where.push(rc);
  }

  // fish doesn't read sh files.
  const fishDir = join(cfgHome, "fish");
  if (existsSync(fishDir)) {
    mkdirSync(join(fishDir, "conf.d"), { recursive: true });
    const f = join(fishDir, "conf.d", "omniroute-kit.fish");
    writeFileSync(f, renderFish(vars), { mode: 0o600 });
    where.push(f);
  }

  if (platform === "linux") {
    // systemd user sessions (most desktops) load these for apps started outside a terminal.
    const d = join(cfgHome, "environment.d");
    mkdirSync(d, { recursive: true });
    const f = join(d, "60-omniroute-kit.conf");
    writeFileSync(f, renderEnvd(vars), { mode: 0o600 });
    chmodSync(f, 0o600);
    where.push(`${f} (desktop apps, after next login)`);
  } else if (platform === "darwin") {
    const r = run("launchctl", ["setenv", name, value], { stdio: "ignore" });
    if (r?.status === 0) where.push("launchctl (desktop apps, this login)");
  }
  return { where };
}

/** Is NAME defined at all (even empty) for this user? Process env first, then what we persisted. */
export function envDefined(name, { env = process.env, home = homedir(), platform = process.platform, run = spawnSync } = {}) {
  if (Object.prototype.hasOwnProperty.call(env, name)) return true;
  // Windows leaves empty variables out of new processes' environment; the registry still has them.
  if (platform === "win32") return run("reg", ["query", "HKCU\\Environment", "/v", name], { stdio: "ignore", windowsHide: true }).status === 0;
  const f = join(env.XDG_CONFIG_HOME || join(home, ".config"), "omniroute-kit", "env.sh");
  return existsSync(f) && parseEnvSh(readFileSync(f, "utf8")).has(name);
}
