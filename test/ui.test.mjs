// Starts the real UI server (pointed at a port where no OmniRoute runs) and checks its guards.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { join } from "node:path";
import { ROOT, PROVIDERS } from "../lib/core.mjs";

const PORT = 20000 + Math.floor(Math.random() * 900) + 50;
const TOKEN = "test-token-123";
let child;

function req(path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = request({ host: "127.0.0.1", port: PORT, path, method, headers: { Host: `127.0.0.1:${PORT}`, ...headers } }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on("error", reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

before(async () => {
  child = spawn(process.execPath, [join(ROOT, "ui", "server.mjs"), "--port", String(PORT), "--omniroute-port", "1", "--no-open"], {
    env: { ...process.env, OMNI_KIT_UI_TOKEN: TOKEN },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => String(d).includes(`#t=${TOKEN}`) && resolve());
    child.on("exit", (code) => reject(new Error(`server exited ${code}`)));
    setTimeout(() => reject(new Error("server did not start")), 15000);
  });
});
after(() => child?.kill());

test("serves the page WITHOUT the token (other local users can't read it) and with a CSP", async () => {
  const r = await req("/");
  assert.equal(r.status, 200);
  assert.ok(!r.body.includes(TOKEN));
  assert.ok(r.body.includes("location.hash"));
  assert.match(r.headers["content-security-policy"], /frame-ancestors 'none'/);
});

test("rejects foreign Host headers (DNS rebinding)", async () => {
  const r = await req("/", { headers: { Host: `evil.example:${PORT}` } });
  assert.equal(r.status, 403);
});

test("API needs the token", async () => {
  assert.equal((await req("/api/status")).status, 401);
  assert.equal((await req("/api/setup", { method: "POST", body: {} })).status, 401);
});

test("status works with OmniRoute down", { timeout: 30000 }, async () => {
  const r = await req("/api/status", { headers: { "X-Kit-Token": TOKEN } });
  assert.equal(r.status, 200);
  const s = JSON.parse(r.body);
  assert.equal(s.omniroute.up, false);
  assert.equal(s.providers.length, PROVIDERS.length);
  assert.ok(s.kit.total > 0);
});

test("unknown provider is refused", async () => {
  const r = await req("/api/provider", { method: "POST", headers: { "X-Kit-Token": TOKEN }, body: { provider: "evil", key: "x" } });
  assert.equal(r.status, 400);
});
