import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  nodeVersionOk,
  parseCliJson,
  pickPassing,
  isRateLimited,
  mergeOpencodeConfig,
  upsertMarkedBlock,
  createCore,
  CODE_CANDIDATES,
  FAST_CANDIDATES,
  KIT_MARK_START,
  listKitFiles,
  COMBO_STRATEGY,
  claudeCodeSkillNames,
} from "../lib/core.mjs";

test("nodeVersionOk follows OmniRoute's engines range", () => {
  for (const v of ["v22.22.2", "22.23.0", "v24.0.0", "v26.13.1"]) assert.ok(nodeVersionOk(v), v);
  for (const v of ["v20.18.0", "v22.22.1", "v22.1.0", "v23.5.0", "v27.0.0"]) assert.ok(!nodeVersionOk(v), v);
});

test("parseCliJson skips the env banner", () => {
  assert.deepEqual(parseCliJson('  📋 Loaded env from /x/.env\n{"a":1}'), { a: 1 });
  assert.deepEqual(parseCliJson("[1,2]"), [1, 2]);
  assert.throws(() => parseCliJson("Combo created: x"));
});

test("pickPassing keeps candidate order and drops failures", () => {
  const results = { b: { pass: true }, a: { pass: false }, c: { pass: true } };
  assert.deepEqual(pickPassing(["a", "b", "c", "d"], results), ["b", "c"]);
});

test("pickPassing keeps rate-limited models, but only alongside a model that passed", () => {
  const results = { a: { pass: true }, b: { pass: false, limited: true }, c: { pass: false } };
  assert.deepEqual(pickPassing(["b", "a", "c"], results), ["b", "a"]);
  assert.deepEqual(pickPassing(["b", "c"], results), []);
  assert.ok(isRateLimited("All credentials for model x:free are cooling down"));
  assert.ok(isRateLimited("[429]: Too Many Requests"));
  assert.ok(!isRateLimited("[401]: Unauthorized access"));
});

test("mergeOpencodeConfig sets provider and defaults, keeps other settings", () => {
  const before = { theme: "tokyonight", provider: { other: { name: "X" } }, model: "other/x" };
  const out = mergeOpencodeConfig(before, { base: "http://localhost:20128", key: "k1", code: ["nvidia/a", "nvidia/x-vl"], fast: ["nvidia/b"] });
  assert.equal(out.theme, "tokyonight");
  assert.deepEqual(out.provider.other, { name: "X" });
  assert.equal(out.model, "omniroute/free-code");
  assert.equal(out.small_model, "omniroute/free-fast");
  assert.equal(out.provider.omniroute.options.baseURL, "http://localhost:20128/v1");
  assert.equal(out.provider.omniroute.options.apiKey, "k1");
  assert.deepEqual(Object.keys(out.provider.omniroute.models), ["free-code", "free-fast", "nvidia/a", "nvidia/x-vl", "nvidia/b"]);
  assert.equal(out.provider.omniroute.models["nvidia/x-vl"].attachment, true);
  assert.equal(out.provider.omniroute.models["nvidia/a"].tool_call, true);
  assert.equal(before.model, "other/x", "input must not be mutated");
  assert.equal(out.default_agent, "engineer", "the kit's engineer agent becomes the default");
});

test("mergeOpencodeConfig keeps a default agent the user chose", () => {
  const out = mergeOpencodeConfig({ default_agent: "build" }, { base: "http://x", key: "k", code: ["a/b"], fast: [] });
  assert.equal(out.default_agent, "build");
});

test("mergeOpencodeConfig wires the memory MCP server and denies memory_* by default", () => {
  const srv = "/home/u/.config/opencode/mcp/memory/server.mjs";
  const out = mergeOpencodeConfig({ mcp: { other: { type: "remote", url: "https://x" } }, permission: { skill: { a: "deny" } } }, { base: "http://x", key: "k", code: ["a/b"], fast: [], memoryServer: srv });
  assert.deepEqual(out.mcp.memory, { type: "local", command: [process.execPath, srv], enabled: true, codemode: false });
  assert.ok(out.mcp.other, "other MCP servers kept");
  assert.equal(out.permission["memory_*"], "deny");
  assert.deepEqual(out.permission.skill, { a: "deny" });
  const win = "C:\\Users\\u\\.config\\opencode\\mcp\\memory\\server.mjs";
  assert.equal(JSON.parse(JSON.stringify(mergeOpencodeConfig({}, { base: "http://x", key: "k", code: [], fast: [], memoryServer: win }))).mcp.memory.command[1], win);
});

test("mergeOpencodeConfig keeps a user-set memory server and memory_* permission", () => {
  const mine = { type: "local", command: ["node", "/mine.mjs"], enabled: false };
  const out = mergeOpencodeConfig({ mcp: { memory: mine }, permission: { "memory_*": "ask" } }, { base: "http://x", key: "k", code: [], fast: [], memoryServer: "/s.mjs" });
  assert.deepEqual(out.mcp.memory, mine);
  assert.equal(out.permission["memory_*"], "ask");
  assert.equal(mergeOpencodeConfig({}, { base: "http://x", key: "k", code: [], fast: [] }).mcp, undefined, "no memory server path, no mcp entry");
});

test("every provider has an env var name and a key URL", async () => {
  const { PROVIDERS } = await import("../lib/core.mjs");
  for (const p of PROVIDERS) {
    assert.match(p.env, /^[A-Z][A-Z0-9_]*_API_KEY$/);
    assert.match(p.url, /^https:\/\//);
  }
});

test("upsertMarkedBlock appends once and replaces on re-run", () => {
  const user = "# My rules\n\nBe nice.\n";
  const once = upsertMarkedBlock(user, "v1");
  assert.ok(once.startsWith(user.trimEnd()));
  assert.ok(once.includes("v1"));
  const twice = upsertMarkedBlock(once, "v2");
  assert.ok(twice.includes("v2") && !twice.includes("v1"));
  assert.equal(twice.split(KIT_MARK_START).length, 2, "exactly one block");
  assert.ok(twice.includes("Be nice."));
  assert.equal(upsertMarkedBlock("", "x").trim(), `${KIT_MARK_START}\nx\n<!-- omniroute-free-kit:end -->`);
});

test("candidate lists never include the keyless DuckDuckGo provider", () => {
  for (const m of [...CODE_CANDIDATES, ...FAST_CANDIDATES]) assert.ok(!m.startsWith("ddgw/"), m);
});

// ---------------------------------------------------------------- runSetup with a fake OmniRoute

function fakeOmniroute({ passing = [], providers = [], failCreate = false, failList = false, validKeys = [], manual = [], failAdd = false } = {}) {
  const state = { manual: [...manual], connections: providers.map((p, i) => ({ id: `c${i}`, provider: p, isActive: true, testStatus: "active" })), combos: [], keys: 0, nextId: 0, calls: [] };
  const runCli = async (args, env = {}) => {
    const a = args.slice(args.indexOf("--base-url") + 2).filter((x) => x !== "--output" && x !== "json");
    state.calls.push(a.join(" "));
    const out = (o) => ({ code: 0, stdout: "  📋 Loaded env from x\n" + JSON.stringify(o), stderr: "" });
    const cmd = a.slice(0, 3).join(" ");
    if (cmd === "api providers get-api-providers") return failList ? { code: 1, stdout: "", stderr: "401" } : out({ connections: state.connections });
    if (cmd === "api providers delete-api-providers-id-") {
      state.connections = state.connections.filter((c) => c.id !== a[4]);
      return out({ ok: true });
    }
    if (a[0] === "providers" && a[1] === "add") {
      const c = { id: `n${state.connections.length + 10}`, provider: a[2], isActive: true, testStatus: "active", _key: env.OMNI_KIT_CRED };
      state.connections.push(c);
      return out({ connection: c });
    }
    if (cmd === "api providers post-api-providers-id-test") {
      const c = state.connections.find((x) => x.id === a[4]);
      return out(c?._key === "good" ? { valid: true } : { valid: false, error: "Invalid API key" });
    }
    if (cmd === "models manual nvidia") return out(state.manual.map((id) => ({ id, provider: "nvidia", source: "manual" })));
    if (a[0] === "models" && a[1] === "add") {
      if (failAdd) return { code: 1, stdout: "", stderr: "HTTP 500" };
      state.manual.push(a[3]);
      return { code: 0, stdout: "added", stderr: "" };
    }
    if (cmd === "api api-keys post-api-keys") return out({ key: `sk-test-${++state.keys}` });
    if (cmd === "api combos get-api-combos") return out({ combos: state.combos });
    if (cmd === "api combos delete-api-combos-id-") {
      state.combos = state.combos.filter((c) => c.id !== a[4]);
      return out({});
    }
    if (a[0] === "combo" && a[1] === "create") {
      if (failCreate && !state.combos.length && a[6] !== "old/model") return { code: 1, stdout: "", stderr: "bad model" };
      state.combos.push({ id: `k${++state.nextId}`, name: a[2], strategy: a[4], models: a[6].split(",").map((model) => ({ model })) });
      return { code: 0, stdout: `Combo created: ${a[2]}`, stderr: "" };
    }
    return { code: 1, stdout: "", stderr: `unexpected: ${a.join(" ")}` };
  };
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/health")) return { ok: true, json: async () => ({ status: "ok" }) };
    if (url.endsWith("/v1/combos")) return { ok: validKeys.includes(init.headers.Authorization.slice(7)), json: async () => ({}) };
    const body = JSON.parse(init.body);
    const ok = passing.includes(body.model);
    const isRoundTrip = body.messages.some((m) => m.role === "tool");
    const resp = !ok
      ? { error: { message: "No active credentials" } }
      : isRoundTrip
        ? { choices: [{ message: { content: "The port is 8743." } }] }
        : { choices: [{ message: { tool_calls: [{ id: "x", function: { name: "read_file", arguments: '{"path":"config.json"}' } }] } }] };
    return { ok: true, json: async () => resp };
  };
  return { state, runCli, fetchImpl };
}

function tmpEnv() {
  const dir = mkdtempSync(join(tmpdir(), "kit-test-"));
  // OPENCODE_CONFIG_DIR keeps the kit out of the real ~/.config/opencode during tests.
  return { dir, env: { OPENCODE_CONFIG: join(dir, "opencode", "opencode.json"), OPENCODE_CONFIG_DIR: join(dir, "kitdir"), OMNI_KIT_CLAUDE_SKILLS_DIR: join(dir, "claude-skills") } };
}

test("runSetup: builds combos from passing models in order, writes config, installs kit", async () => {
  const passing = [CODE_CANDIDATES[1], CODE_CANDIDATES[0], FAST_CANDIDATES[2]];
  const fake = fakeOmniroute({ passing, providers: ["openrouter"] });
  const { env } = tmpEnv();
  const logs = [];
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  const r = await core.runSetup({ keys: { nvidia: "good" }, log: (l, m) => logs.push(`${l}: ${m}`) });

  assert.deepEqual(r.code, [CODE_CANDIDATES[0], CODE_CANDIDATES[1]]);
  assert.deepEqual(r.fast, [FAST_CANDIDATES[2]]);
  assert.deepEqual(fake.state.combos.map((c) => [c.name, c.strategy]), [["free-code", COMBO_STRATEGY], ["free-fast", COMBO_STRATEGY]]);
  assert.ok(logs.some((l) => l.includes("NVIDIA NIM: connected, key works")));
  assert.ok(logs.some((l) => l.includes("OpenRouter: keeping existing connection")));
  assert.ok(!fake.state.calls.some((c) => c.includes("good")), "provider key must never appear in CLI args");

  const cfg = JSON.parse(readFileSync(env.OPENCODE_CONFIG, "utf8"));
  assert.equal(cfg.model, "omniroute/free-code");
  assert.equal(cfg.provider.omniroute.options.apiKey, "sk-test-1");

  const kitDir = env.OPENCODE_CONFIG_DIR;
  for (const rel of listKitFiles()) assert.ok(existsSync(join(kitDir, rel)), rel);
  assert.equal(core.kitStatus().installed, listKitFiles().length);
  assert.ok(existsSync(join(kitDir, "plugins", "model-fallback", "index.ts")), "plugin installed next to agents/skills");
});

test("Inkling Small 2 leads the code candidates, then Mistral Large 4", () => {
  assert.deepEqual(CODE_CANDIDATES.slice(0, 2), ["nvidia/thinkingmachines/inkling-2-small", "nvidia/mistralai/mistral-large-4-1t-a52b"]);
});

test("runSetup: registers the manual Inkling model before probing, once", async () => {
  const fake = fakeOmniroute({ passing: [CODE_CANDIDATES[0]], providers: ["nvidia"] });
  const { env } = tmpEnv();
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  await core.runSetup({ kit: false });
  assert.deepEqual(fake.state.manual, ["thinkingmachines/inkling-2-small"]);
  assert.ok(fake.state.calls.some((c) => c.startsWith("models add nvidia thinkingmachines/inkling-2-small --name Inkling Small 2")));
  await core.runSetup({ kit: false });
  assert.equal(fake.state.calls.filter((c) => c.startsWith("models add")).length, 1, "second run skips the add");
});

test("runSetup: manual model already present is not re-added; no nvidia connection means no add", async () => {
  const have = fakeOmniroute({ passing: [CODE_CANDIDATES[0]], providers: ["nvidia"], manual: ["thinkingmachines/inkling-2-small"] });
  await createCore({ runCli: have.runCli, fetchImpl: have.fetchImpl, env: tmpEnv().env }).runSetup({ kit: false });
  assert.ok(!have.state.calls.some((c) => c.startsWith("models add")));
  const none = fakeOmniroute({ passing: [CODE_CANDIDATES[0]], providers: ["openrouter"] });
  await createCore({ runCli: none.runCli, fetchImpl: none.fetchImpl, env: tmpEnv().env }).runSetup({ kit: false });
  assert.ok(!none.state.calls.some((c) => c.startsWith("models ")));
});

test("runSetup: a failed manual add only warns and setup still finishes", async () => {
  const fake = fakeOmniroute({ passing: [CODE_CANDIDATES[0]], providers: ["nvidia"], failAdd: true });
  const logs = [];
  const r = await createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env: tmpEnv().env }).runSetup({ kit: false, log: (l, m) => logs.push(`${l}: ${m}`) });
  assert.deepEqual(r.code, [CODE_CANDIDATES[0]]);
  assert.ok(logs.some((l) => l.startsWith("warn:") && l.includes("manual model")));
});

test("runSetup: re-run replaces combos instead of duplicating, and backs up config", async () => {
  const fake = fakeOmniroute({ passing: [CODE_CANDIDATES[0]] });
  const { env } = tmpEnv();
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  await core.runSetup({ kit: false });
  await core.runSetup({ kit: false });
  assert.equal(fake.state.combos.filter((c) => c.name === "free-code").length, 1);
  // free-fast falls back to the code list when no fast model passes
  assert.deepEqual(fake.state.combos.find((c) => c.name === "free-fast").models.map((m) => m.model), [CODE_CANDIDATES[0]]);
  const dir = join(env.OPENCODE_CONFIG, "..");
  assert.ok(readdirSync(dir).some((f) => f.startsWith("opencode.json.bak-")));
});

test("runSetup: a rejected key is reported, and no passing model is an error", async () => {
  const fake = fakeOmniroute({ passing: [] });
  const { env } = tmpEnv();
  const logs = [];
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  await assert.rejects(core.runSetup({ keys: { nvidia: "bad" }, log: (l, m) => logs.push(`${l}: ${m}`) }), /No free model passed/);
  assert.ok(logs.some((l) => l.startsWith("warn: NVIDIA NIM: key rejected (Invalid API key)")));
  assert.ok(!existsSync(env.OPENCODE_CONFIG), "config must not be written when nothing passed");
});

test("writeOpencodeConfig keeps a backup and survives a JSONC file", async () => {
  const fake = fakeOmniroute();
  const { env } = tmpEnv();
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(env.OPENCODE_CONFIG, ".."), { recursive: true });
  writeFileSync(env.OPENCODE_CONFIG, '{ // comment\n "theme": "x" }');
  const w = core.writeOpencodeConfig({ key: "k", code: ["a"], fast: ["b"] });
  assert.ok(w.backup && existsSync(w.backup));
  assert.match(w.note, /not plain JSON/);
  assert.equal(JSON.parse(readFileSync(env.OPENCODE_CONFIG, "utf8")).model, "omniroute/free-code");
});

test("setProviderKey: a rejected key keeps the saved connection", async () => {
  const fake = fakeOmniroute({ providers: ["nvidia"] });
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env: tmpEnv().env });
  const r = await core.setProviderKey("nvidia", "typo");
  assert.equal(r.valid, false);
  assert.equal(r.keptOld, true);
  assert.deepEqual(fake.state.connections.map((c) => c.id), ["c0"]);
  const ok = await core.setProviderKey("nvidia", "good");
  assert.equal(ok.valid, true);
  assert.equal(fake.state.connections.length, 1);
  assert.notEqual(fake.state.connections[0].id, "c0", "old connection replaced only after the new key passed");
});

test("writeCombo restores the previous combo when creating the new one fails", async () => {
  const fake = fakeOmniroute({ failCreate: true });
  fake.state.combos.push({ id: "old1", name: "free-code", strategy: "priority", models: [{ model: "old/model" }] });
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env: tmpEnv().env });
  await assert.rejects(core.writeCombo("free-code", ["new/model"]), /could not create combo/);
  assert.deepEqual(fake.state.combos.map((c) => [c.name, c.models.map((m) => m.model)]), [["free-code", ["old/model"]]]);
});

test("runSetup reuses a working client key from the existing OpenCode config", async () => {
  const fake = fakeOmniroute({ passing: [CODE_CANDIDATES[0]], validKeys: ["sk-test-1"] });
  const { env } = tmpEnv();
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  await core.runSetup({ kit: false });
  await core.runSetup({ kit: false });
  assert.equal(fake.state.keys, 1, "second run must not mint another key");
});

test("runSetup fails loudly when provider connections can't be listed", async () => {
  const fake = fakeOmniroute({ failList: true });
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env: tmpEnv().env });
  await assert.rejects(core.runSetup({ keys: { nvidia: "good" } }), /could not list provider connections/);
  assert.equal(fake.state.connections.length, 0, "no duplicate connection added");
});

test("upsertMarkedBlock repairs a block whose end marker was deleted", () => {
  const broken = "# Mine\n\n" + KIT_MARK_START + "\nold rules\n";
  const fixed = upsertMarkedBlock(broken, "new rules");
  assert.equal(fixed.split(KIT_MARK_START).length, 2);
  assert.ok(fixed.includes("new rules") && !fixed.includes("old rules") && fixed.includes("# Mine"));
  assert.equal(upsertMarkedBlock(fixed, "new rules"), fixed, "idempotent");
});

test("opencode.json is written owner-only (it holds an API key)", { skip: process.platform === "win32" }, async () => {
  const { statSync } = await import("node:fs");
  const fake = fakeOmniroute();
  const { env } = tmpEnv();
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  core.writeOpencodeConfig({ key: "k", code: ["a"], fast: ["b"] });
  const w = core.writeOpencodeConfig({ key: "k", code: ["a"], fast: ["b"] });
  assert.equal(statSync(env.OPENCODE_CONFIG).mode & 0o777, 0o600);
  assert.equal(statSync(w.backup).mode & 0o777, 0o600);
});

test("combos use a sticky strategy so a rate-limited model doesn't make the agent alternate", () => {
  assert.equal(COMBO_STRATEGY, "lkgp");
});

test("Claude Code skills are turned off in OpenCode, user choices kept", async () => {
  const { mkdirSync } = await import("node:fs");
  const fake = fakeOmniroute();
  const { env } = tmpEnv();
  for (const [dir, name] of [["a", "dev-orchestrator"], ["synced/x/docx", "docx"], ["mine", "keep-me"]]) {
    mkdirSync(join(env.OMNI_KIT_CLAUDE_SKILLS_DIR, dir), { recursive: true });
    writeFileSync(join(env.OMNI_KIT_CLAUDE_SKILLS_DIR, dir, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\nbody`);
  }
  assert.deepEqual(claudeCodeSkillNames(env.OMNI_KIT_CLAUDE_SKILLS_DIR), ["dev-orchestrator", "docx", "keep-me"]);
  mkdirSync(join(env.OPENCODE_CONFIG, ".."), { recursive: true });
  writeFileSync(env.OPENCODE_CONFIG, JSON.stringify({ permission: { bash: "ask", skill: { "keep-me": "allow" } } }));
  const core = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env });
  core.writeOpencodeConfig({ key: "k", code: ["a"], fast: ["b"] });
  const cfg = JSON.parse(readFileSync(env.OPENCODE_CONFIG, "utf8"));
  assert.deepEqual(cfg.permission.skill, { "keep-me": "allow", "dev-orchestrator": "deny", docx: "deny" });
  assert.equal(cfg.permission.bash, "ask");
  const off = createCore({ runCli: fake.runCli, fetchImpl: fake.fetchImpl, env: { ...env, OMNI_KIT_KEEP_CLAUDE_SKILLS: "1", OPENCODE_CONFIG: join(env.OPENCODE_CONFIG, "..", "other.json") } });
  off.writeOpencodeConfig({ key: "k", code: ["a"], fast: ["b"] });
  assert.deepEqual(JSON.parse(readFileSync(join(env.OPENCODE_CONFIG, "..", "other.json"), "utf8")).permission, { "memory_*": "deny" }, "no skill denies, only the memory rule");
});
