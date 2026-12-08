import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'kit', 'mcp', 'memory', 'server.mjs');

// Servers still running when a test fails (it never reaches stop()) would keep the runner alive.
const live = new Set();
after(() => { for (const c of live) c.kill(); });

function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-test-'));
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, OPENCODE_MEMORY_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe'] });
  live.add(child);
  child.on('exit', () => live.delete(child));
  let buf = '';
  const waiters = [];
  const queue = [];
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      const msg = JSON.parse(line);
      const w = waiters.shift();
      if (w) w(msg); else queue.push(msg);
    }
  });
  const next = () => new Promise((res) => (queue.length ? res(queue.shift()) : waiters.push(res)));
  let id = 0;
  const rpc = async (method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n'); return next(); };
  const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
  const stop = async () => {
    const exited = new Promise((r) => child.on('exit', r));
    child.stdin.end();
    const code = await exited;
    fs.rmSync(dir, { recursive: true, force: true });
    return code;
  };
  return { dir, child, rpc, call, next, stop };
}

const text = (r) => r.content[0].text;
// Absolute on every OS (on Windows resolve() adds the drive letter, as the server does).
const P1 = path.resolve('/tmp/work/alpha');
const P2 = path.resolve('/tmp/work/beta');
const mem = (extra) => ({ project: P1, name: 'build-cmds', description: 'How to build', type: 'project', body: 'Run npm test\nthen npm run check', ...extra });

test('initialize negotiates version and ping works', async () => {
  const s = start();
  let r = await s.rpc('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(r.result.protocolVersion, '2024-11-05');
  assert.deepEqual(r.result.capabilities, { tools: {} });
  assert.deepEqual(r.result.serverInfo, { name: 'memory', version: '1.0.0' });
  r = await s.rpc('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(r.result.protocolVersion, '2025-06-18');
  s.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  r = await s.rpc('ping');
  assert.deepEqual(r.result, {});
  assert.equal(await s.stop(), 0);
});

test('tools/list exposes five tools with schemas', async () => {
  const s = start();
  const { tools } = (await s.rpc('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name).sort(), ['delete', 'index', 'read', 'save', 'search']);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object');
    assert.ok(t.description.length > 20);
    assert.ok(t.inputSchema.required.includes('project'));
  }
  await s.stop();
});

test('round trip in both scopes, overwrite, search, delete', async () => {
  const s = start();
  assert.match(text(await s.call('index', { project: P1 })), /No memories yet/);

  let r = await s.call('save', mem());
  assert.ok(!r.isError);
  assert.match(text(r), /^saved/);
  r = await s.call('save', mem({ scope: 'global', name: 'user-prefs', description: 'User prefs', type: 'user', body: 'Likes terse answers' }));
  assert.match(text(r), /^saved/);

  const idx = text(await s.call('index', { project: P1 })).split('\n');
  assert.equal(idx.length, 2);
  assert.match(idx[0], /^- \[global\] user-prefs — User prefs \(user, \d{4}-\d\d-\d\d\)$/);
  assert.match(idx[1], /^- \[project\] build-cmds — How to build \(project, /);

  const file = text(await s.call('read', { project: P1, name: 'build-cmds' }));
  assert.match(file, /name: build-cmds\ndescription: How to build\ntype: project\nupdated: /);
  assert.match(file, /Run npm test/);
  assert.match(text(await s.call('read', { project: P1, name: 'user-prefs' })), /terse/);

  r = await s.call('save', mem({ body: 'new body NPM' }));
  assert.match(text(r), /^updated/);

  const found = text(await s.call('search', { project: P1, query: 'npm' }));
  assert.match(found, /build-cmds/);
  assert.ok(!found.includes('user-prefs'));
  assert.match(text(await s.call('search', { project: P1, query: 'zzz-none' })), /No memories match/);

  r = await s.call('delete', { project: P1, scope: 'project', name: 'build-cmds' });
  assert.ok(!r.isError);
  r = await s.call('read', { project: P1, name: 'build-cmds' });
  assert.equal(r.isError, true);
  r = await s.call('delete', { project: P1, scope: 'project', name: 'build-cmds' });
  assert.equal(r.isError, true);
  await s.stop();
});

test('different projects are isolated; .project marker written', async () => {
  const s = start();
  await s.call('save', mem());
  assert.match(text(await s.call('index', { project: P2 })), /No memories yet/);
  assert.equal((await s.call('read', { project: P2, name: 'build-cmds' })).isError, true);
  const projects = fs.readdirSync(path.join(s.dir, 'projects'));
  assert.equal(projects.length, 1);
  assert.match(projects[0], /^alpha-[0-9a-f]{10}$/);
  assert.equal(fs.readFileSync(path.join(s.dir, 'projects', projects[0], '.project'), 'utf8').trim(), P1);
  await s.stop();
});

test('invalid input yields isError, not protocol errors', async () => {
  const s = start();
  for (const name of ['../x', 'Bad Name', '', 'a/b']) {
    const r = await s.call('save', mem({ name }));
    assert.equal(r.isError, true, name);
  }
  assert.equal((await s.call('save', mem({ project: 'relative/path' }))).isError, true);
  assert.equal((await s.call('index', { project: 'rel' })).isError, true);
  assert.equal((await s.call('save', mem({ type: 'bogus' }))).isError, true);
  assert.equal((await s.call('save', mem({ description: 'two\nlines' }))).isError, true);
  assert.equal((await s.call('save', mem({ body: 'x'.repeat(8001) }))).isError, true);
  assert.equal((await s.call('nope', {})).isError, true);
  assert.equal(fs.existsSync(path.join(s.dir, 'projects')), false);
  await s.stop();
});

test('malformed JSON and unknown methods', async () => {
  const s = start();
  s.child.stdin.write('{not json\n');
  let r = await s.next();
  assert.equal(r.error.code, -32700);
  assert.equal(r.id, null);
  r = await s.rpc('does/not/exist');
  assert.equal(r.error.code, -32601);
  r = await s.rpc('ping');
  assert.deepEqual(r.result, {});
  await s.stop();
});
