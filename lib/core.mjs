// Shared logic for the CLI (configure.mjs) and the web UI (ui/server.mjs).
// Zero dependencies; works on Windows, Linux and macOS with Node 22.22+/24+.
//
// Management calls go through the OmniRoute CLI (it authenticates to a local server
// on its own); model probes go straight to the OpenAI-compatible endpoint.

import { spawn, execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, statSync, mkdtempSync, rmSync, chmodSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const KIT_DIR = join(ROOT, "kit");
export const DEFAULT_PORT = 20128;

// Candidates in preference order. Each one is probed live; only passing ones go into a combo.
// Order comes from agent benchmarks with the engineer agent (see README "How the models were chosen"):
// 2026-12-06/07 weekend tests ranked Inkling Small 2 and Mistral Large 4 as the best OmniRoute models
// (good but slow). OpenCode's own Zen free models rank above them but cannot go in an OmniRoute
// combo, so kit/plugins/model-fallback tries them first and falls back to this combo.
// 2026-12-06: Mistral Large 4 solved the bug-fix + spec task with all hidden tests passing and
// followed the working rules (branch first, scoped commit, no loops); Nemotron 3 Ultra solved it
// too but ignored the rules (committed on main) and failed the long real-project task.
// The OpenRouter copy of Nemotron is the fallback for NVIDIA rate limits.
// Removed: nvidia/minimaxai/minimax-m3.1-flash: on NVIDIA's free tier it hit 429s constantly and
// sometimes generated 10k+ tokens in one reply for ~10 minutes (runaway loop).
// Not used: nvidia/moonshotai/kimi-k3.1-pro (~55 s per request on the free tier; timed out at 15 min).
export const CODE_CANDIDATES = [
  "nvidia/thinkingmachines/inkling-2-small",
  "nvidia/mistralai/mistral-large-4-1t-a52b",
  "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
  "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nvidia/poolside/laguna-xs-2.1",
  "nvidia/z-ai/glm-5.3-flash",
  "nvidia/stepfun-ai/step-5-preview",
  // Cerebras free tier: good but a tight requests/minute limit, so last.
  "cerebras/gpt-oss-120b",
];
// Models OmniRoute's catalog may lack. Registered as manual models before probing, only when the
// provider has a connection. Inkling is missing from OmniRoute's built-in NVIDIA catalog (2026-12-07).
export const MANUAL_MODELS = [{ provider: "nvidia", id: "thinkingmachines/inkling-2-small", name: "Inkling Small 2" }];
export const FAST_CANDIDATES = [
  "nvidia/poolside/laguna-xs-2.1",
  "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
  "openrouter/nvidia/nemotron-3.5-lightning:free",
];
// Not used on purpose: keyless DuckDuckGo (ddgw/*) emits tool calls but rejects tool
// results with HTTP 400, which breaks OpenCode's agent loop.

export const PROVIDERS = [
  { id: "nvidia", label: "NVIDIA NIM", env: "NVIDIA_API_KEY", url: "https://build.nvidia.com" },
  { id: "openrouter", label: "OpenRouter", env: "OPENROUTER_API_KEY", url: "https://openrouter.ai/settings/keys" },
  { id: "cerebras", label: "Cerebras", optional: true, env: "CEREBRAS_API_KEY", url: "https://cloud.cerebras.ai" },
];

/** The kit's main agent (kit/agents/engineer.md). Setup makes it OpenCode's default agent. */
export const DEFAULT_AGENT = "engineer";

// lkgp = "last known good path": stay on the model that last worked; only move on when it fails.
// "priority" returned to the first model on every request, so a rate-limited first model made the
// agent alternate between models mid-task, which caused loops.
export const COMBO_STRATEGY = "lkgp";

export const KIT_MARK_START = "<!-- omniroute-free-kit:start -->";
export const KIT_MARK_END = "<!-- omniroute-free-kit:end -->";

// ---------------------------------------------------------------- pure helpers

/** OmniRoute's engines field: >=22.22.2 <23 || >=24 <27 */
export function nodeVersionOk(version) {
  const [a, b, c] = String(version).replace(/^v/, "").split(".").map(Number);
  return (a === 22 && (b > 22 || (b === 22 && c >= 2))) || (a >= 24 && a < 27);
}

/** CLI output may carry a "Loaded env" banner before the JSON. */
export function parseCliJson(stdout) {
  const text = String(stdout)
    .split("\n")
    .filter((l) => !l.includes("Loaded env from"))
    .join("\n");
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in output");
  return JSON.parse(text.slice(start));
}

/** Rate limits are temporary: such a model isn't broken, it is just busy right now. */
export function isRateLimited(message) {
  return /cooling down|rate.?limit|too many requests|\b429\b|quota/i.test(String(message || ""));
}

/**
 * Keep candidate order; drop models that failed the probe. Models that were only rate-limited
 * are kept in their place, as long as at least one model passed (proof the keys work).
 */
export function pickPassing(candidates, results) {
  const anyPass = candidates.some((m) => results[m]?.pass);
  return candidates.filter((m) => results[m]?.pass || (anyPass && results[m]?.limited));
}

export function opencodeConfigPath(env = process.env) {
  return env.OPENCODE_CONFIG || join(homedir(), ".config", "opencode", "opencode.json");
}
/** Where OpenCode reads global rules/skills/agents. OPENCODE_CONFIG only moves the JSON file, not this. */
export function opencodeConfigDir(env = process.env) {
  return env.OPENCODE_CONFIG_DIR || join(homedir(), ".config", "opencode");
}

function modelEntry(name, attachment = false) {
  return { name, attachment, reasoning: true, temperature: true, tool_call: true, limit: { context: 128000, output: 16384 } };
}

/**
 * Skills written for Claude Code (in ~/.claude/skills) that OpenCode also loads. They assume Claude
 * Code's own tools (e.g. "launch subagents and wait"), which sends free models into loops.
 */
export function claudeCodeSkillNames(dir = join(homedir(), ".claude", "skills")) {
  const names = new Set();
  const walk = (d, depth) => {
    if (depth > 5 || !existsSync(d)) return;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (name === "SKILL.md") {
        const fm = readFrontmatter(readFileSync(p, "utf8"));
        if (fm?.name) names.add(fm.name);
      }
    }
  };
  walk(dir, 0);
  return [...names].sort();
}

/** Returns a new OpenCode config with the omniroute provider + defaults set; other settings kept. */
export function mergeOpencodeConfig(cfg, { base, key, code, fast, denySkills = [], memoryServer = null }) {
  const out = structuredClone(cfg && typeof cfg === "object" ? cfg : {});
  out.$schema ??= "https://opencode.ai/config.json";
  const models = { "free-code": modelEntry("Free Code (combo)"), "free-fast": modelEntry("Free Fast (combo)") };
  for (const m of [...new Set([...code, ...fast])]) models[m] = modelEntry(m, m.includes("-vl"));
  out.provider = { ...(out.provider || {}) };
  out.provider.omniroute = {
    name: "OmniRoute",
    npm: "@ai-sdk/openai-compatible",
    options: { baseURL: `${base}/v1`, apiKey: key },
    models,
  };
  out.model = "omniroute/free-code";
  out.small_model = "omniroute/free-fast";
  out.default_agent ??= DEFAULT_AGENT; // a default the user picked themselves is kept
  if (denySkills.length) {
    const perm = out.permission && typeof out.permission === "object" ? { ...out.permission } : {};
    const skill = perm.skill && typeof perm.skill === "object" ? { ...perm.skill } : {};
    for (const n of denySkills) if (!(n in skill)) skill[n] = "deny"; // never override the user's own choice
    perm.skill = skill;
    out.permission = perm;
  }
  if (memoryServer) {
    // Memory MCP server: tools are denied everywhere; only the engineer agent's frontmatter allows memory_*.
    out.mcp = out.mcp && typeof out.mcp === "object" ? { ...out.mcp } : {};
    out.mcp.memory ??= { type: "local", command: [process.execPath, memoryServer], enabled: true, codemode: false };
    const perm = out.permission && typeof out.permission === "object" ? { ...out.permission } : {};
    perm["memory_*"] ??= "deny";
    out.permission = perm;
  }
  return out;
}

/** Insert or replace our marked block in a text file (AGENTS.md); user text outside it is kept. */
export function upsertMarkedBlock(text, block) {
  const wrapped = `${KIT_MARK_START}\n${block.trim()}\n${KIT_MARK_END}`;
  const s = text ?? "";
  const i = s.indexOf(KIT_MARK_START);
  if (i >= 0) {
    const j = s.indexOf(KIT_MARK_END, i);
    // End marker missing (block was hand-edited): our block was appended last, so replace to the end.
    const tail = j >= 0 ? s.slice(j + KIT_MARK_END.length) : "\n";
    return s.slice(0, i) + wrapped + tail.replace(new RegExp(`${KIT_MARK_END}\\n?`, "g"), "");
  }
  const clean = s.split(KIT_MARK_END).join("");
  return clean.trim() ? `${clean.trimEnd()}\n\n${wrapped}\n` : `${wrapped}\n`;
}

/** Minimal YAML-ish frontmatter reader (key: value lines), enough to validate kit files. */
export function readFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

/** Files shipped in kit/, as paths relative to kit/. */
export function listKitFiles(dir = KIT_DIR) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      statSync(p).isDirectory() ? walk(p) : out.push(relative(dir, p).split("\\").join("/"));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

// ---------------------------------------------------------------- the core

/**
 * @param {object} o
 * @param {number|string} [o.port]
 * @param {(args: string[], env?: object) => Promise<{code:number, stdout:string, stderr:string}>} [o.runCli]  injectable for tests
 * @param {typeof fetch} [o.fetchImpl]  injectable for tests
 * @param {object} [o.env]
 */
export function createCore({ port = DEFAULT_PORT, runCli, fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const base = `http://localhost:${port}`;
  const cli = runCli || makeCliRunner(base);

  async function omniJson(args, extraEnv) {
    const r = await cli(["--base-url", base, "--output", "json", ...args], extraEnv);
    let data;
    try {
      data = parseCliJson(r.stdout);
    } catch {}
    return { ok: r.code === 0 && data !== undefined, data, raw: (r.stderr || r.stdout || "").trim() };
  }
  async function omniPlain(args) {
    const r = await cli(["--base-url", base, ...args]);
    return { ok: r.code === 0, raw: (r.stderr || r.stdout || "").trim() };
  }
  // Request bodies go through a temp file: no shell quoting issues on any OS.
  async function withBody(obj, fn) {
    const dir = mkdtempSync(join(tmpdir(), "omni-kit-"));
    const f = join(dir, "body.json");
    writeFileSync(f, JSON.stringify(obj));
    try {
      return await fn(`@${f}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  // OmniRoute can stall for a few seconds under load; be patient before calling it down.
  async function health(timeoutMs = 8000) {
    try {
      const r = await fetchImpl(`${base}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
      return r.ok;
    } catch {
      return false;
    }
  }

  async function waitForHealth(seconds = 90) {
    for (let i = 0; i < seconds; i++) {
      if (await health()) return true;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  async function listConnections() {
    const r = await omniJson(["api", "providers", "get-api-providers"]);
    if (!r.ok || !Array.isArray(r.data?.connections)) throw new Error(`could not list provider connections: ${r.raw.slice(0, 200)}`);
    return r.data.connections.map(({ id, provider, name, isActive, testStatus }) => ({ id, provider, name, isActive, testStatus }));
  }

  /**
   * Add the key as a new connection and test it. Only when it works are the provider's older
   * connections removed; a rejected key is removed again and the saved one stays untouched.
   */
  async function setProviderKey(providerId, key) {
    const old = (await listConnections()).filter((c) => c.provider === providerId);
    const add = await omniJson(["providers", "add", providerId, "--name", "main", "--credential-env", "OMNI_KIT_CRED", "--yes", "--json"], {
      OMNI_KIT_CRED: key,
    });
    const id = add.data?.connection?.id;
    if (!id) return { ok: false, valid: false, error: add.raw.slice(0, 200) || "could not add provider" };
    const t = await omniJson(["api", "providers", "post-api-providers-id-test", "--id", id]);
    const remove = (cid) => omniJson(["api", "providers", "delete-api-providers-id-", "--id", cid]);
    if (!t.data?.valid) {
      await remove(id);
      return { ok: true, valid: false, error: t.data?.error || "key test failed", keptOld: old.length > 0 };
    }
    for (const c of old) await remove(c.id);
    return { ok: true, valid: true, error: null };
  }

  /** True if this OmniRoute client key still authenticates (so re-runs can reuse it). */
  async function clientKeyWorks(key) {
    if (!key) return false;
    try {
      const r = await fetchImpl(`${base}/v1/combos`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
      return r.ok;
    } catch {
      return false;
    }
  }

  async function createClientKey(name = `opencode-${new Date().toISOString().slice(0, 10)}`) {
    const r = await withBody({ name }, (b) => omniJson(["api", "api-keys", "post-api-keys", "--body", b]));
    if (!r.data?.key) throw new Error(`could not create an OmniRoute API key: ${r.raw.slice(0, 200)}`);
    return r.data.key;
  }

  async function chat(key, body, timeoutMs) {
    const r = await fetchImpl(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return r.json();
  }

  /** Pass = emits a valid tool call AND answers correctly from a tool result (the agent loop). */
  async function probe(key, model) {
    const tools = [
      { type: "function", function: { name: "read_file", description: "Read a file", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } },
    ];
    const t0 = Date.now();
    try {
      const a = await chat(key, { model, max_tokens: 300, tools, messages: [{ role: "user", content: "Read config.json using the tool." }] }, 60000);
      const call = a?.choices?.[0]?.message?.tool_calls?.[0];
      if (!call) {
        const why = a?.error?.message?.slice(0, 100) || "no tool call";
        return { model, pass: false, limited: isRateLimited(why), why };
      }
      const b = await chat(
        key,
        {
          model,
          max_tokens: 400,
          tools,
          messages: [
            { role: "user", content: "What port does config.json set? Read it." },
            { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "read_file", arguments: '{"path":"config.json"}' } }] },
            { role: "tool", tool_call_id: "call_1", content: '{"port": 8743}' },
          ],
        },
        90000,
      );
      const text = b?.choices?.[0]?.message?.content || "";
      if (!text.includes("8743")) {
        const why = b?.error?.message?.slice(0, 100) || "wrong answer from tool result";
        return { model, pass: false, limited: isRateLimited(why), why };
      }
      return { model, pass: true, secs: Number(((Date.now() - t0) / 1000).toFixed(1)) };
    } catch (e) {
      return { model, pass: false, why: e?.name === "TimeoutError" ? "timeout" : String(e?.message || e).slice(0, 100) };
    }
  }

  async function probeAll(key, models, onResult = () => {}, concurrency = 4) {
    const results = {};
    let i = 0;
    await Promise.all(
      Array.from({ length: Math.min(concurrency, models.length) }, async () => {
        while (i < models.length) {
          const m = models[i++];
          results[m] = await probe(key, m);
          onResult(results[m]);
        }
      }),
    );
    return results;
  }

  async function listCombos() {
    const r = await omniJson(["api", "combos", "get-api-combos"]);
    return (r.data?.combos || []).map((c) => ({ id: c.id, name: c.name, strategy: c.strategy, models: (c.models || []).map((m) => m.model || m) }));
  }

  /** Replace a combo; if creating the new one fails, the previous one is restored. */
  async function writeCombo(name, models) {
    const old = (await listCombos()).filter((c) => c.name === name);
    for (const c of old) await omniJson(["api", "combos", "delete-api-combos-id-", "--id", c.id]);
    const create = (list, strategy = COMBO_STRATEGY) => omniPlain(["combo", "create", name, "--strategy", strategy, "--models", list.join(",")]);
    const r = await create(models);
    if (!r.ok) {
      if (old[0]?.models?.length) await create(old[0].models, old[0].strategy || COMBO_STRATEGY);
      throw new Error(`could not create combo ${name}: ${r.raw.slice(0, 200)}`);
    }
  }

  function readOpencodeState() {
    const path = opencodeConfigPath(env);
    if (!existsSync(path)) return { path, exists: false };
    try {
      const cfg = JSON.parse(readFileSync(path, "utf8"));
      return { path, exists: true, model: cfg.model || null, smallModel: cfg.small_model || null, defaultAgent: cfg.default_agent || null, omniroute: !!cfg.provider?.omniroute };
    } catch {
      return { path, exists: true, unreadable: true };
    }
  }

  function writeOpencodeConfig({ key, code, fast }) {
    const path = opencodeConfigPath(env);
    let cfg = {};
    let backup = null;
    let note = null;
    if (existsSync(path)) {
      backup = `${path}.bak-${Date.now()}`;
      copyFileSync(path, backup);
      chmodSync(backup, 0o600); // may hold an API key
      try {
        cfg = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        note = "old config was not plain JSON (comments?); started fresh, old file kept in the backup";
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    // Holds the OmniRoute client key: readable by this user only (no-op on Windows).
    const denySkills = env.OMNI_KIT_KEEP_CLAUDE_SKILLS === "1" ? [] : claudeCodeSkillNames(env.OMNI_KIT_CLAUDE_SKILLS_DIR);
    writeFileSync(path, JSON.stringify(mergeOpencodeConfig(cfg, { base, key, code, fast, denySkills, memoryServer: join(opencodeConfigDir(env), "mcp", "memory", "server.mjs") }), null, 2) + "\n", { mode: 0o600 });
    chmodSync(path, 0o600);
    return { path, backup, note, deniedSkills: denySkills };
  }

  /** Copy kit/ (skills, agents, commands) into the OpenCode config dir; merge AGENTS.md via markers. */
  function installKit() {
    const dest = opencodeConfigDir(env);
    const written = [];
    for (const rel of listKitFiles()) {
      const src = join(KIT_DIR, rel);
      const out = join(dest, rel);
      mkdirSync(dirname(out), { recursive: true });
      if (rel === "AGENTS.md") {
        const prev = existsSync(out) ? readFileSync(out, "utf8") : "";
        writeFileSync(out, upsertMarkedBlock(prev, readFileSync(src, "utf8")));
      } else {
        copyFileSync(src, out);
      }
      written.push(rel);
    }
    return { dest, written };
  }

  function kitStatus() {
    const dest = opencodeConfigDir(env);
    const files = listKitFiles();
    const installed = files.filter((rel) => {
      const out = join(dest, rel);
      if (!existsSync(out)) return false;
      if (rel === "AGENTS.md") return readFileSync(out, "utf8").includes(KIT_MARK_START);
      return readFileSync(out, "utf8") === readFileSync(join(KIT_DIR, rel), "utf8");
    });
    return { dest, total: files.length, installed: installed.length, files };
  }

  // Token saver = OmniRoute's RTK optimizer on tool results only (logs, test output, listings).
  async function getTokenSaver() {
    const r = await omniJson(["api", "compression", "get-api-context-rtk-config"]);
    return r.data ? { available: true, enabled: !!r.data.enabled, config: r.data } : { available: false, enabled: false };
  }
  async function setTokenSaver(enabled) {
    const cur = await getTokenSaver();
    if (!cur.available) throw new Error("token saver settings are not available on this OmniRoute version");
    const body = {
      ...cur.config,
      enabled: !!enabled,
      intensity: "minimal",
      applyToToolResults: true,
      applyToCodeBlocks: false,
      applyToAssistantMessages: false,
      // Generous limits so file reads stay intact; the gains come from noisy logs/test output.
      maxLinesPerResult: Math.max(cur.config.maxLinesPerResult || 0, 600),
      maxCharsPerResult: Math.max(cur.config.maxCharsPerResult || 0, 40000),
    };
    const r = await withBody(body, (b) => omniJson(["api", "compression", "put-api-context-rtk-config", "--body", b]));
    if (!r.ok) throw new Error(`could not update token saver: ${r.raw.slice(0, 200)}`);
    return (await getTokenSaver()).enabled;
  }

  /** Register MANUAL_MODELS that the catalog lacks. Idempotent; a failure only warns. */
  async function ensureManualModels(log = () => {}) {
    try {
      const have = new Set((await listConnections()).map((c) => c.provider));
      for (const m of MANUAL_MODELS) {
        if (!have.has(m.provider)) continue;
        const listed = await omniJson(["models", "manual", m.provider]);
        if (listed.ok && Array.isArray(listed.data) && listed.data.some((x) => x.id === m.id)) {
          log("ok", `${m.provider}/${m.id}: manual model already registered`);
          continue;
        }
        const r = await omniPlain(["models", "add", m.provider, m.id, "--name", m.name, "--api-format", "chat-completions"]);
        if (r.ok && !/already exists/i.test(r.raw)) log("ok", `${m.provider}/${m.id}: registered as a manual model`);
        else if (/already exists/i.test(r.raw)) log("ok", `${m.provider}/${m.id}: manual model already registered`);
        else log("warn", `${m.provider}/${m.id}: could not register it as a manual model (${r.raw.slice(0, 120)}); it may be skipped`);
      }
    } catch (e) {
      log("warn", `manual models: ${e.message}`);
    }
  }

  /**
   * The whole setup, shared by CLI and UI.
   * @param {{keys?: Record<string,string>, kit?: boolean, log?: (level:string, msg:string, extra?:object)=>void}} o
   */
  async function runSetup({ keys = {}, kit = true, log = () => {} } = {}) {
    log("step", `Checking OmniRoute on ${base}`);
    if (!(await waitForHealth(60))) throw new Error(`OmniRoute is not answering on ${base}. Start it with: omniroute serve --daemon --no-open`);
    log("ok", "server is up");

    log("step", "Provider keys");
    const conns = await listConnections();
    for (const p of PROVIDERS) {
      const key = (keys[p.id] || "").trim();
      const existing = conns.some((c) => c.provider === p.id);
      if (!key) {
        log(existing ? "ok" : "warn", existing ? `${p.label}: keeping existing connection` : `${p.label}: skipped (no key)`);
        continue;
      }
      const r = await setProviderKey(p.id, key);
      if (r.valid) log("ok", `${p.label}: connected, key works`);
      else log("warn", `${p.label}: key rejected (${r.error})${r.keptOld ? "; kept the saved key" : ""}. Get one at ${p.url}`);
    }

    log("step", "OmniRoute API key for OpenCode");
    let clientKey = null;
    try {
      clientKey = JSON.parse(readFileSync(opencodeConfigPath(env), "utf8")).provider?.omniroute?.options?.apiKey || null;
    } catch {}
    if (await clientKeyWorks(clientKey)) {
      log("ok", "reusing the key already in the OpenCode config");
    } else {
      clientKey = await createClientKey();
      log("ok", "key created");
    }

    await ensureManualModels(log);

    log("step", "Testing free models (tool call + tool result), about a minute");
    const all = [...new Set([...CODE_CANDIDATES, ...FAST_CANDIDATES])];
    const results = await probeAll(clientKey, all, (r) =>
      r.pass
        ? log("ok", `${r.model} (${r.secs}s)`, { probe: r })
        : r.limited
          ? log("warn", `${r.model}: rate-limited right now; kept as a fallback`, { probe: r })
          : log("fail", `${r.model}: ${r.why}`, { probe: r }),
    );
    const code = pickPassing(CODE_CANDIDATES, results);
    const fast = pickPassing(FAST_CANDIDATES, results);
    if (!code.length) throw new Error("No free model passed. Check your provider keys and run setup again.");

    log("step", "Creating combos free-code and free-fast");
    await writeCombo("free-code", code);
    log("ok", `free-code: ${code.length} models`);
    const fastFinal = fast.length ? fast : code;
    await writeCombo("free-fast", fastFinal);
    log("ok", `free-fast: ${fastFinal.length} models`);

    log("step", "Writing OpenCode config");
    const w = writeOpencodeConfig({ key: clientKey, code, fast: fastFinal });
    if (w.backup) log("ok", `backed up old config to ${w.backup}`);
    if (w.note) log("warn", w.note);
    if (w.deniedSkills.length) log("ok", `turned off ${w.deniedSkills.length} Claude Code skills in OpenCode (they cause loops with free models)`);
    log("ok", `${w.path}: default omniroute/free-code, small model omniroute/free-fast, agent ${readOpencodeState().defaultAgent || DEFAULT_AGENT}`);

    if (kit) {
      log("step", "Installing skills, agents and rules for OpenCode");
      const k = installKit();
      log("ok", `${k.written.length} files in ${k.dest}`);
    }
    return { code, fast: fastFinal, results, configPath: w.path };
  }

  return {
    base,
    health,
    waitForHealth,
    listConnections,
    setProviderKey,
    clientKeyWorks,
    createClientKey,
    probe,
    probeAll,
    listCombos,
    writeCombo,
    readOpencodeState,
    writeOpencodeConfig,
    installKit,
    kitStatus,
    getTokenSaver,
    setTokenSaver,
    runSetup,
  };
}

// Run the OmniRoute CLI through node directly (no shell): paths with spaces and
// Windows .cmd shims are never a problem.
let omniMjsCache;
export function findOmnirouteCli() {
  if (omniMjsCache) return omniMjsCache;
  const root = execSync("npm root -g", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const p = join(root, "omniroute", "bin", "omniroute.mjs");
  if (!existsSync(p)) throw new Error(`OmniRoute not found at ${p}. Install it: npm install -g omniroute`);
  return (omniMjsCache = p);
}

function makeCliRunner() {
  return (args, extraEnv = {}) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [findOmnirouteCli(), ...args], {
        env: { ...process.env, OMNIROUTE_API_KEY: "", NO_COLOR: "1", ...extraEnv },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.on("error", (e) => resolve({ code: 1, stdout, stderr: String(e) }));
    });
}

/** Which tools are installed (for the UI status card). */
export function toolVersions() {
  const v = (cmd) => {
    try {
      return execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15000 })
        .split("\n")
        .filter((l) => l.trim() && !l.includes("Loaded env"))
        .pop()
        .trim();
    } catch {
      return null;
    }
  };
  let omniroute = null;
  try {
    omniroute = JSON.parse(readFileSync(join(dirname(dirname(findOmnirouteCli())), "package.json"), "utf8")).version;
  } catch {}
  return { node: process.version, nodeOk: nodeVersionOk(process.version), omniroute, opencode: v("opencode --version") };
}
