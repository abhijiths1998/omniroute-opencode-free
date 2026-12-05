#!/usr/bin/env node
// Terminal front end. The web UI (ui/server.mjs) runs the same steps from lib/core.mjs.
//
//   node configure.mjs              ask for keys, test models, build combos, write OpenCode config, install skills
//   node configure.mjs --yes        no prompts: keys come from the environment (missing ones are created empty)
//
// API keys (the only manual step): for each provider variable (NVIDIA_API_KEY, OPENROUTER_API_KEY,
// CEREBRAS_API_KEY), a value already in the environment is used as is. Otherwise you are asked once;
// an answer is saved as a user environment variable. An empty answer creates the variable empty
// (if it doesn't exist yet), so you can fill it in later and re-run setup.
//   node configure.mjs --no-kit     skip installing skills/agents/rules
//   node configure.mjs --kit-only   only (re)install skills/agents/rules
//   node configure.mjs --port 20128 OmniRoute port
// OPENCODE_CONFIG overrides the OpenCode config path (default ~/.config/opencode/opencode.json).

import readline from "node:readline";
import { createCore, PROVIDERS, DEFAULT_PORT } from "./lib/core.mjs";
import { persistEnv, envDefined } from "./lib/envvars.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const argVal = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const PORT = argVal("--port", process.env.OMNIROUTE_PORT || DEFAULT_PORT);
// Non-interactive (piped/CI): never prompt.
const ASSUME_YES = flag("--yes") || !process.stdin.isTTY;

const tty = process.stdout.isTTY;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const printers = {
  step: (m) => console.log(c("36", "==> ") + m),
  ok: (m) => console.log(c("32", "  ✓ ") + m),
  warn: (m) => console.log(c("33", "  ! ") + m),
  fail: (m) => console.log(c("2", `  ✗ ${m}`)),
};
const log = (level, msg) => (printers[level] || console.log)(msg);

// One readline for all prompts: separate interfaces drop lines that were typed ahead, and
// a closed stdin (Ctrl+D, piped input running out) must answer "" instead of hanging.
let rl = null;
let masking = null;
function askHidden(question) {
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (!masking || s.includes(masking)) rl.output.write(s);
      else if (/[\r\n]/.test(s)) rl.output.write("\n");
      else rl.output.write("*".repeat(s.length));
    };
  }
  return new Promise((resolve) => {
    if (rl.closed) return resolve("");
    const onClose = () => resolve("");
    rl.once("close", onClose);
    masking = question;
    rl.question(question, (a) => {
      rl.off("close", onClose);
      masking = null;
      resolve(a.trim());
    });
  });
}
function closePrompts() {
  if (rl && !rl.closed) rl.close();
}

/** Env var set → use it. Else ask once; save the answer, or create the variable empty. */
async function collectKeys(core) {
  const keys = {};
  let existing = new Set();
  try {
    if (await core.health(3000)) existing = new Set((await core.listConnections()).map((x) => x.provider));
  } catch {}
  log("step", `API keys (free tiers)${ASSUME_YES ? "" : "; input is hidden"}`);
  for (const p of PROVIDERS) {
    const cur = (process.env[p.env] || "").trim();
    if (cur) {
      keys[p.id] = cur;
      log("ok", `${p.env}: using the value from your environment`);
      continue;
    }
    let answer = "";
    if (!ASSUME_YES) {
      console.log(`  ${p.label}${p.optional ? " (optional)" : ""}: free key at ${p.url}`);
      const keep = existing.has(p.id) ? ", OmniRoute keeps the key it already has" : "";
      answer = await askHidden(`  ${p.env} (Enter to skip${keep}): `);
    }
    try {
      if (answer) {
        const { where } = persistEnv(p.env, answer);
        keys[p.id] = answer;
        log("ok", `${p.env} saved for future sessions: ${where.join(", ")}`);
      } else if (!envDefined(p.env)) {
        const { where } = persistEnv(p.env, "");
        log("warn", `${p.env}: no key given; created it empty (${where[0]}). Fill it in and run setup again to use ${p.label}.`);
      } else {
        log("warn", `${p.env}: empty, skipped`);
      }
    } catch (e) {
      log("warn", `${p.env}: could not save it as an environment variable (${e.message}); using it for this run only`);
      if (answer) keys[p.id] = answer;
    }
  }
  return keys;
}

async function main() {
  const core = createCore({ port: PORT });

  if (flag("--kit-only")) {
    const k = core.installKit();
    log("ok", `${k.written.length} kit files installed in ${k.dest}`);
    return;
  }

  const keys = await collectKeys(core);
  closePrompts();

  await core.runSetup({ keys, kit: !flag("--no-kit"), log });
  console.log(`\n${c("32", "Done.")} Run ${c("1", "opencode")} in any project folder. Dashboard: ${core.base}`);
  console.log("Free models come and go: run setup again any time to re-test and rebuild the combos.");
}

main().catch((e) => {
  console.error(c("31", "✗ ") + (e?.message || e));
  process.exit(1);
});
