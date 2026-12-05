// Persistent user environment variables (the API-key step of setup).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { shQuote, fishQuote, envdQuote, parseEnvSh, renderEnvSh, rcFilesFor, persistEnv, envDefined, KIT_ENV_MARK } from "../lib/envvars.mjs";

test("sh quoting round-trips through parseEnvSh, including quotes and $", () => {
  const vars = new Map([["A", "nvapi-abc_123"], ["B", ""], ["C", "it's $HOME `x`"]]);
  assert.deepEqual(parseEnvSh(renderEnvSh(vars)), vars);
  assert.equal(shQuote("a'b"), `'a'\\''b'`);
  assert.equal(fishQuote("a'b\\c"), `'a\\'b\\\\c'`);
  assert.equal(envdQuote('a"$b'), `"a\\"\\$b"`);
});

test("sh quoting is what /bin/sh reads back", { skip: process.platform === "win32" }, () => {
  const v = "it's $HOME `x` \"q\"";
  const r = spawnSync("sh", ["-c", `X=${shQuote(v)}; printf %s "$X"`], { encoding: "utf8" });
  assert.equal(r.stdout, v);
});

test("rcFilesFor: existing start-up files; .profile when none; .zshrc always on macOS", () => {
  const home = "/h";
  const has = (set) => (f) => set.includes(f);
  assert.deepEqual(rcFilesFor(home, "linux", has(["/h/.bashrc", "/h/.zshrc"])), ["/h/.bashrc", "/h/.zshrc"]);
  assert.deepEqual(rcFilesFor(home, "linux", has([])), ["/h/.profile"]);
  assert.deepEqual(rcFilesFor(home, "darwin", has(["/h/.bash_profile"])), ["/h/.bash_profile", "/h/.zshrc"]);
});

test("persistEnv rejects bad names and multi-line values", () => {
  assert.throws(() => persistEnv("1BAD", "x", { env: {} }), /bad variable name/);
  assert.throws(() => persistEnv("OK_NAME", "a\nb", { env: {} }), /single line/);
});

test("persistEnv on Linux/macOS: env file, start-up hooks once, empty values, new shell sees it", { skip: process.platform === "win32" }, () => {
  const home = mkdtempSync(join(tmpdir(), "kit-home-"));
  writeFileSync(join(home, ".bashrc"), "# user stuff");
  const env = { XDG_CONFIG_HOME: join(home, ".config") };
  const run = () => ({ status: 0 });
  persistEnv("KIT_TEST_KEY", "nvapi-x'y", { platform: "linux", home, env, run });
  persistEnv("KIT_TEST_EMPTY", "", { platform: "linux", home, env, run });
  persistEnv("KIT_TEST_KEY", "nvapi-new", { platform: "linux", home, env, run }); // update, not duplicate

  const envFile = join(home, ".config", "omniroute-kit", "env.sh");
  assert.deepEqual([...parseEnvSh(readFileSync(envFile, "utf8"))], [["KIT_TEST_KEY", "nvapi-new"], ["KIT_TEST_EMPTY", ""]]);
  assert.equal(statSync(envFile).mode & 0o777, 0o600, "holds keys: owner-only");
  const rc = readFileSync(join(home, ".bashrc"), "utf8");
  assert.ok(rc.startsWith("# user stuff"), "user text kept");
  assert.equal(rc.split(KIT_ENV_MARK).length - 1, 1, "hooked once");
  assert.match(readFileSync(join(home, ".config", "environment.d", "60-omniroute-kit.conf"), "utf8"), /KIT_TEST_KEY="nvapi-new"/);
  assert.equal(env.KIT_TEST_KEY, "nvapi-new", "this process sees it too");

  // A fresh shell that reads the start-up file gets both variables, the empty one defined.
  const r = spawnSync("sh", ["-c", `. "${join(home, ".bashrc")}"; printf '%s|%s' "$KIT_TEST_KEY" "\${KIT_TEST_EMPTY+defined}"`], {
    encoding: "utf8",
    env: { HOME: home, PATH: process.env.PATH },
  });
  assert.equal(r.stdout, "nvapi-new|defined");
  assert.ok(envDefined("KIT_TEST_EMPTY", { env: { XDG_CONFIG_HOME: env.XDG_CONFIG_HOME }, home, platform: "linux" }));
  assert.ok(!envDefined("KIT_TEST_NOPE", { env: { XDG_CONFIG_HOME: env.XDG_CONFIG_HOME }, home, platform: "linux" }));
});

test("persistEnv on Windows calls reg add with the value as one argument", () => {
  const calls = [];
  const run = (cmd, args) => (calls.push([cmd, args]), { status: 0 });
  const env = {};
  persistEnv("KIT_TEST_KEY", "a b&c", { platform: "win32", env, run });
  assert.deepEqual(calls[0], ["reg", ["add", "HKCU\\Environment", "/v", "KIT_TEST_KEY", "/t", "REG_SZ", "/d", "a b&c", "/f"]]);
  assert.equal(env.KIT_TEST_KEY, "a b&c");
});

// Real registry round trip on Windows CI runners (not on developers' machines).
test("Windows registry: value and empty value are really saved", { skip: process.platform !== "win32" || !process.env.CI }, () => {
  const env = {};
  persistEnv("OMNI_KIT_CI_TEST", "v1", { env });
  let q = spawnSync("reg", ["query", "HKCU\\Environment", "/v", "OMNI_KIT_CI_TEST"], { encoding: "utf8" });
  assert.match(q.stdout, /OMNI_KIT_CI_TEST\s+REG_SZ\s+v1/);
  persistEnv("OMNI_KIT_CI_EMPTY", "", { env });
  assert.ok(envDefined("OMNI_KIT_CI_EMPTY", { env: {} }), "empty variable exists");
  const ps = spawnSync("powershell", ["-NoProfile", "-Command", "[Environment]::GetEnvironmentVariable('OMNI_KIT_CI_TEST','User')"], { encoding: "utf8" });
  assert.equal(ps.stdout.trim(), "v1", "visible through the .NET API new processes use");
  for (const n of ["OMNI_KIT_CI_TEST", "OMNI_KIT_CI_EMPTY"]) spawnSync("reg", ["delete", "HKCU\\Environment", "/v", n, "/f"]);
});
