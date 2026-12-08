// Shared storage/read logic for the memory MCP server and the memory-context plugin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const TYPES = ['user', 'feedback', 'project', 'reference'];
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function storageRoot() {
  if (process.env.OPENCODE_MEMORY_DIR) return path.resolve(process.env.OPENCODE_MEMORY_DIR);
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'opencode', 'memory');
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(xdg, 'opencode', 'memory');
}

export class ToolError extends Error {}

export function projectDir(project, create) {
  if (typeof project !== 'string' || !project.trim()) throw new ToolError('`project` is required: the absolute path of the current repo/working directory.');
  if (!path.isAbsolute(project)) throw new ToolError(`\`project\` must be an absolute path, got "${project}".`);
  const abs = path.resolve(project);
  const base = (path.basename(abs) || 'root').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'root';
  const hash = crypto.createHash('sha1').update(abs).digest('hex').slice(0, 10);
  const dir = path.join(storageRoot(), 'projects', `${base}-${hash}`);
  if (create) {
    fs.mkdirSync(dir, { recursive: true });
    const marker = path.join(dir, '.project');
    if (!fs.existsSync(marker)) fs.writeFileSync(marker, abs + '\n');
  }
  return dir;
}

export function scopeDir(scope, project, create) {
  if (scope === 'global') {
    const dir = path.join(storageRoot(), 'global');
    if (create) fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  return projectDir(project, create);
}

export function checkName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new ToolError('`name` must match ^[a-z0-9][a-z0-9-]{0,63}$ (lowercase letters, digits, hyphens; e.g. "build-commands").');
  return name;
}

export function checkScope(scope, dflt) {
  const s = scope === undefined ? dflt : scope;
  if (s !== 'project' && s !== 'global') throw new ToolError('`scope` must be "project" or "global".');
  return s;
}

export function parseFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta = {};
  let body = raw;
  if (m) {
    body = m[2];
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return { meta, body, raw };
}

export function listEntries(scope, project) {
  const dir = scopeDir(scope, project, false);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const file = path.join(dir, f);
    const { meta, body, raw } = parseFile(file);
    return { scope, name: f.slice(0, -3), file, meta, body, raw };
  });
}

export function atomicWrite(file, content) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

/** The text memory_index returns (also injected into the engineer agent's context). */
export function indexText(project) {
  const entries = [...listEntries('global', project), ...listEntries('project', project)];
  if (!entries.length) return 'No memories yet for this project or globally. Use memory_save to record durable facts worth remembering.';
  return entries.map((e) => `- [${e.scope}] ${e.name} — ${e.meta.description || ''} (${e.meta.type || '?'}, ${(e.meta.updated || '').slice(0, 10)})`).join('\n');
}

/** Index plus the full text of as many memories as fit in `budget` chars (newest first), for context injection. */
export function contextText(project, budget = 6000) {
  const index = indexText(project);
  const entries = [...listEntries('global', project), ...listEntries('project', project)]
    .sort((a, b) => String(b.meta.updated || '').localeCompare(String(a.meta.updated || '')));
  let used = 0;
  const bodies = [];
  for (const e of entries) {
    const text = `## [${e.scope}] ${e.name}\n${e.body.trim()}`;
    if (used + text.length > budget) continue;
    used += text.length;
    bodies.push(text);
  }
  return bodies.length ? `${index}\n\nContents:\n${bodies.join('\n\n')}` : index;
}
