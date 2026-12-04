#!/usr/bin/env node
// Local web UI for the setup kit. Zero dependencies.
//   node ui/server.mjs [--port 20140] [--omniroute-port 20128] [--no-open]
// Binds to 127.0.0.1 only. API calls need a per-launch token and a localhost Host header.
// The token travels only in the URL fragment of the link we open/print (never served by GET /),
// so neither other websites (CSRF, DNS rebinding) nor other local users can drive the API.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createCore, toolVersions, PROVIDERS, CODE_CANDIDATES, FAST_CANDIDATES, DEFAULT_PORT, findOmnirouteCli } from "../lib/core.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argVal = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const UI_PORT = Number(argVal("--port", process.env.OMNI_KIT_UI_PORT || 20140));
const OMNI_PORT = Number(argVal("--omniroute-port", process.env.OMNIROUTE_PORT || DEFAULT_PORT));
const TOKEN = process.env.OMNI_KIT_UI_TOKEN || randomBytes(18).toString("base64url");
const ALLOWED_HOSTS = new Set([`127.0.0.1:${UI_PORT}`, `localhost:${UI_PORT}`, `[::1]:${UI_PORT}`]);

const core = createCore({ port: OMNI_PORT });

// One setup job at a time; the page polls /api/job.
let job = { id: 0, running: false, log: [], result: null, error: null };

function startJob(fn) {
  if (job.running) return { error: "a job is already running" };
  job = { id: job.id + 1, running: true, log: [], result: null, error: null, startedAt: Date.now() };
  const log = (level, msg, extra) => job.log.push({ t: Date.now(), level, msg, ...(extra || {}) });
  fn(log)
    .then((r) => (job.result = r ?? true))
    .catch((e) => {
      job.error = e?.message || String(e);
      log("fail", job.error);
    })
    .finally(() => (job.running = false));
  return { id: job.id };
}

async function status() {
  const up = await core.health();
  const [connections, combos, tokenSaver] = up
    ? await Promise.all([core.listConnections(), core.listCombos(), core.getTokenSaver().catch(() => ({ available: false }))])
    : [[], [], { available: false }];
  return {
    tools: toolVersions(),
    omniroute: { up, base: core.base, dashboard: core.base },
    providers: PROVIDERS.map((p) => ({ ...p, connections: connections.filter((c) => c.provider === p.id) })),
    combos: combos.filter((c) => c.name === "free-code" || c.name === "free-fast"),
    otherCombos: combos.filter((c) => c.name !== "free-code" && c.name !== "free-fast").map((c) => c.name),
    candidates: { code: CODE_CANDIDATES, fast: FAST_CANDIDATES },
    opencode: core.readOpencodeState(),
    kit: core.kitStatus(),
    tokenSaver: { available: !!tokenSaver.available, enabled: !!tokenSaver.enabled },
  };
}

function startOmniroute() {
  const child = spawn(process.execPath, [findOmnirouteCli(), "serve", "--no-open", "--no-tray", "--port", String(OMNI_PORT)], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
}

const routes = {
  "GET /api/status": async () => status(),
  "GET /api/job": async () => job,
  "POST /api/setup": async (body) =>
    startJob((log) => core.runSetup({ keys: body.keys || {}, kit: body.kit !== false, log })),
  "POST /api/provider": async (body) => {
    if (!PROVIDERS.some((p) => p.id === body.provider)) throw new Error("unknown provider");
    if (!body.key) throw new Error("key is empty");
    return core.setProviderKey(body.provider, String(body.key));
  },
  "POST /api/kit": async () => core.installKit(),
  "POST /api/token-saver": async (body) => ({ enabled: await core.setTokenSaver(!!body.enabled) }),
  "POST /api/start-omniroute": async () => {
    if (await core.health()) return { started: false, alreadyUp: true };
    startOmniroute();
    return { started: true, up: await core.waitForHealth(90) };
  },
};

function send(res, code, body, type = "application/json") {
  res.writeHead(code, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (d) => {
      data += d;
      if (data.length > 64 * 1024) reject(new Error("body too large"));
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
  });
}

const page = readFileSync(join(HERE, "index.html"), "utf8");

const server = createServer(async (req, res) => {
  if (!ALLOWED_HOSTS.has(req.headers.host || "")) return send(res, 403, { error: "forbidden host" });
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === "GET" && url.pathname === "/") {
    return send(res, 200, page, "text/html; charset=utf-8");
  }
  const route = routes[`${req.method} ${url.pathname}`];
  if (!route) return send(res, 404, { error: "not found" });
  if (req.headers["x-kit-token"] !== TOKEN) return send(res, 401, { error: "bad token" });
  try {
    const body = req.method === "POST" ? await readBody(req) : {};
    send(res, 200, await route(body));
  } catch (e) {
    send(res, 400, { error: e?.message || String(e) });
  }
});

function openBrowser(url) {
  const [cmd, cmdArgs] =
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, cmdArgs, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref();
  } catch {}
}

server.listen(UI_PORT, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${UI_PORT}/#t=${TOKEN}`;
  console.log(`Setup UI running. Open: ${url}  (Ctrl+C to stop)`);
  if (!args.includes("--no-open")) openBrowser(url);
});
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${UI_PORT} is busy. Is the UI already open? Try --port 20141` : e.message);
  process.exit(1);
});
