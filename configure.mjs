#!/usr/bin/env node
// Terminal front end. The web UI (ui/server.mjs) runs the same steps from lib/core.mjs.
//
//   node configure.mjs              ask for keys, test models, build combos, write OpenCode config, install skills
//   node configure.mjs --yes        no prompts: keys from NVIDIA_API_KEY / OPENROUTER_API_KEY or keep saved ones
//   node configure.mjs --no-kit     skip installing skills/agents/rules
//   node configure.mjs --kit-only   only (re)install skills/agents/rules
//   node configure.mjs --port 20128 OmniRoute port
// OPENCODE_CONFIG overrides the OpenCode config path (default ~/.config/opencode/opencode.json).

import readline from "node:readline";
import { createCore, PROVIDERS, DEFAULT_PORT } from "./lib/core.mjs";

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

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(s);
      else if (/[\r\n]/.test(s)) rl.output.write("\n");
      else rl.output.write("*".repeat(s.length));
    };
    rl.question(question, (a) => {
      rl.close();
      resolve(a.trim());
    });
  });
}

async function main() {
  const core = createCore({ port: PORT });

  if (flag("--kit-only")) {
    const k = core.installKit();
    log("ok", `${k.written.length} kit files installed in ${k.dest}`);
    return;
  }

  const keys = {};
  for (const p of PROVIDERS) keys[p.id] = process.env[p.env] || "";
  if (!ASSUME_YES && (await core.health())) {
    const existing = new Set((await core.listConnections()).map((x) => x.provider));
    log("step", "Provider keys (free tiers); input is hidden");
    for (const p of PROVIDERS) {
      if (keys[p.id]) continue;
      console.log(`  ${p.label}: get a key at ${p.url}`);
      keys[p.id] = await askHidden(`  ${p.label} API key (${existing.has(p.id) ? "Enter to keep the saved key" : "Enter to skip"}): `);
    }
  }

  await core.runSetup({ keys, kit: !flag("--no-kit"), log });
  console.log(`\n${c("32", "Done.")} Run ${c("1", "opencode")} in any project folder. Dashboard: ${core.base}`);
  console.log("Free models come and go: run setup again any time to re-test and rebuild the combos.");
}

main().catch((e) => {
  console.error(c("31", "✗ ") + (e?.message || e));
  process.exit(1);
});
