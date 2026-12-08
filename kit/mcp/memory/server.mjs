#!/usr/bin/env node
// Persistent-memory MCP server (stdio, newline-delimited JSON-RPC 2.0). Zero dependencies.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

import { TYPES, ToolError, scopeDir, checkName, checkScope, listEntries, atomicWrite, indexText } from './store.mjs';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const projectProp = { type: 'string', description: 'Absolute path of the repo/working directory you are currently working in (e.g. /home/me/code/myapp). Must be absolute.' };
const nameProp = { type: 'string', description: 'Memory name: lowercase letters, digits and hyphens only, max 64 chars (e.g. "build-commands").' };

const tools = {
  index: {
    description: 'List all saved memories (names + one-line descriptions) for this project and for the user globally. CALL THIS FIRST at the start of every task, before doing anything else, to recall project state, past decisions and user corrections. Then use memory_read for any entry that looks relevant.',
    inputSchema: { type: 'object', properties: { project: projectProp }, required: ['project'] },
    run(a) {
      return indexText(a.project);
    },
  },
  read: {
    description: 'Read the full text of one saved memory by name (see memory_index for names). Looks in the project scope first, then global.',
    inputSchema: { type: 'object', properties: { project: projectProp, name: nameProp }, required: ['project', 'name'] },
    run(a) {
      checkName(a.name);
      for (const scope of ['project', 'global']) {
        const file = path.join(scopeDir(scope, a.project, false), `${a.name}.md`);
        if (fs.existsSync(file)) return `[${scope}] ${a.name}\n\n${fs.readFileSync(file, 'utf8')}`;
      }
      throw new ToolError(`No memory named "${a.name}" (checked project and global). Use memory_index to list names.`);
    },
  },
  save: {
    description: 'Save or overwrite a memory that should survive across sessions: user preferences, corrections the user gave you, project decisions, current project state, or pointers to reference material. Keep each memory focused on one topic; saving an existing name replaces it. Do not save secrets or things easily re-derived from the code.',
    inputSchema: {
      type: 'object',
      properties: {
        project: projectProp,
        scope: { type: 'string', enum: ['project', 'global'], description: '"project" (default) = only this repo; "global" = applies to every project (e.g. user preferences).' },
        name: nameProp,
        description: { type: 'string', description: 'One-line summary (max 200 chars) shown in the index; make it specific enough to decide whether to read the memory.' },
        type: { type: 'string', enum: TYPES, description: 'user = facts about the user; feedback = corrections/preferences on how to work; project = state/decisions of the project; reference = pointers to docs/resources.' },
        body: { type: 'string', description: 'Full memory content (max 8000 chars). Markdown is fine.' },
      },
      required: ['project', 'name', 'description', 'type', 'body'],
    },
    run(a) {
      const scope = checkScope(a.scope, 'project');
      checkName(a.name);
      if (typeof a.description !== 'string' || !a.description.trim()) throw new ToolError('`description` is required.');
      if (/[\r\n]/.test(a.description) || a.description.length > 200) throw new ToolError('`description` must be one line, max 200 chars.');
      if (!TYPES.includes(a.type)) throw new ToolError(`\`type\` must be one of: ${TYPES.join(', ')}.`);
      if (typeof a.body !== 'string' || !a.body.trim()) throw new ToolError('`body` is required.');
      if (a.body.length > 8000) throw new ToolError('`body` must be at most 8000 chars; split into several memories.');
      const dir = scopeDir(scope, a.project, true);
      const file = path.join(dir, `${a.name}.md`);
      const existed = fs.existsSync(file);
      const content = `---\nname: ${a.name}\ndescription: ${a.description.trim()}\ntype: ${a.type}\nupdated: ${new Date().toISOString()}\n---\n${a.body}\n`;
      atomicWrite(file, content);
      return `${existed ? 'updated' : 'saved'} [${scope}] ${a.name}: ${file}`;
    },
  },
  search: {
    description: 'Case-insensitive text search across all saved memories (name, description and body) in both project and global scope. Use when memory_index does not make clear which memory holds something.',
    inputSchema: { type: 'object', properties: { project: projectProp, query: { type: 'string', description: 'Text to look for.' } }, required: ['project', 'query'] },
    run(a) {
      if (typeof a.query !== 'string' || !a.query.trim()) throw new ToolError('`query` is required.');
      const q = a.query.toLowerCase();
      const out = [];
      for (const e of [...listEntries('global', a.project), ...listEntries('project', a.project)]) {
        const hay = `${e.name}\n${e.meta.description || ''}\n${e.body}`;
        if (!hay.toLowerCase().includes(q)) continue;
        out.push(`- [${e.scope}] ${e.name} — ${e.meta.description || ''}`);
        const lines = e.body.split(/\r?\n/).filter((l) => l.toLowerCase().includes(q)).slice(0, 2);
        for (const l of lines) out.push(`    ${l.trim().slice(0, 200)}`);
      }
      if (!out.length) return `No memories match "${a.query}".`;
      return out.length > 40 ? out.slice(0, 40).join('\n') + '\n... (truncated; refine the query)' : out.join('\n');
    },
  },
  delete: {
    description: 'Delete a saved memory by name. Use when a memory is wrong, obsolete, or the user asks you to forget something.',
    inputSchema: {
      type: 'object',
      properties: {
        project: projectProp,
        scope: { type: 'string', enum: ['project', 'global'], description: 'Which scope to delete from (default "project").' },
        name: nameProp,
      },
      required: ['project', 'name'],
    },
    run(a) {
      const scope = checkScope(a.scope, 'project');
      checkName(a.name);
      const file = path.join(scopeDir(scope, a.project, false), `${a.name}.md`);
      if (!fs.existsSync(file)) throw new ToolError(`No ${scope} memory named "${a.name}".`);
      fs.unlinkSync(file);
      return `deleted [${scope}] ${a.name}`;
    },
  },
};

function callTool(name, args) {
  const t = Object.hasOwn(tools, name) ? tools[name] : null;
  if (!t) return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  try {
    const a = args && typeof args === 'object' ? args : {};
    return { content: [{ type: 'text', text: t.run(a) }] };
  } catch (e) {
    if (!(e instanceof ToolError)) console.error('memory tool error:', e);
    return { content: [{ type: 'text', text: e instanceof ToolError ? e.message : `Error: ${e.message}` }], isError: true };
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handle(msg) {
  const hasId = msg && typeof msg === 'object' && 'id' in msg && msg.id !== null && msg.id !== undefined;
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
    if (hasId) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32600, message: 'Invalid Request' } });
    return;
  }
  const { id, method, params } = msg;
  const ok = (result) => hasId && send({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize': {
      const v = params && params.protocolVersion;
      return ok({
        protocolVersion: PROTOCOLS.includes(v) ? v : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'memory', version: '1.0.0' },
      });
    }
    case 'ping': return ok({});
    case 'tools/list':
      return ok({ tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
    case 'tools/call':
      return ok(callTool(params && params.name, params && params.arguments));
    default:
      if (method.startsWith('notifications/')) return;
      if (hasId) send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  try { handle(msg); } catch (e) {
    console.error('memory server error:', e);
    if (msg && msg.id !== undefined && msg.id !== null) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: 'Internal error' } });
  }
});
rl.on('close', () => process.exit(0));
