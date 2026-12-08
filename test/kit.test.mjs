// Validates the shipped OpenCode kit: every skill/agent/command has the frontmatter OpenCode needs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_DIR, listKitFiles, readFrontmatter } from "../lib/core.mjs";

const files = listKitFiles();
const read = (rel) => readFileSync(join(KIT_DIR, rel), "utf8");

test("kit has rules, skills, agents and commands", () => {
  assert.ok(files.includes("AGENTS.md"));
  assert.ok(files.filter((f) => f.startsWith("skills/")).length >= 5);
  assert.ok(files.some((f) => f.startsWith("agents/")));
  assert.ok(files.some((f) => f.startsWith("commands/")));
});

for (const rel of files.filter((f) => f.startsWith("skills/"))) {
  test(`skill ${rel}`, () => {
    assert.match(rel, /^skills\/[a-z0-9-]+\/SKILL\.md$/, "skills live in skills/<name>/SKILL.md");
    const fm = readFrontmatter(read(rel));
    assert.ok(fm, "has frontmatter");
    assert.equal(fm.name, rel.split("/")[1], "name matches its directory");
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fm.description && fm.description.length >= 40 && fm.description.length <= 1024, "useful description");
    assert.ok(read(rel).split("\n").length < 120, "keep skills short; they cost tokens when loaded");
  });
}

for (const rel of files.filter((f) => f.startsWith("agents/"))) {
  test(`agent ${rel}`, () => {
    const fm = readFrontmatter(read(rel));
    assert.ok(fm?.description, "has description");
    assert.match(fm.mode, /^(subagent|primary)$/);
    // The engineer starts on a Zen free model; the model-fallback plugin moves it to omniroute/free-code.
    const allowed = rel === "agents/engineer.md" ? /^opencode\/big-pickle$/ : /^omniroute\/free-(code|fast)$/;
    assert.match(fm.model, allowed, "uses a free model or combo");
  });
}

for (const rel of files.filter((f) => f.startsWith("commands/"))) {
  test(`command ${rel}`, () => {
    assert.ok(readFrontmatter(read(rel))?.description, "has description");
  });
}

test("the engineer agent is a primary agent with safety rules for chained commands", () => {
  const text = read("agents/engineer.md");
  const fm = readFrontmatter(text);
  assert.equal(fm.mode, "primary");
  assert.match(fm.steps, /^\d+$/, "a step cap stops runaway loops");
  // OpenCode matches permission patterns against the whole command: a leading * catches "cd x && ...".
  for (const p of ['"*git *push*": ask', '"*git *checkout*": ask', '"*git *restore*": ask', '"*rm -rf*": ask', '"*git *checkout -b *": allow'])
    assert.ok(text.includes(p), p);
});

test("engineer allows memory_* (the config denies it for every other agent) and documents memory use", () => {
  const text = read("agents/engineer.md");
  const fm = text.split(/^---$/m)[1];
  assert.match(fm, /^ {2}"memory_\*": allow$/m);
  assert.match(text, /^# Memory$/m);
  for (const w of ["memory_read", "memory_save", "feedback", "Never save secrets"]) assert.ok(text.includes(w), w);
});

test("memory-context plugin only injects for the engineer agent and never throws", () => {
  assert.ok(files.includes("plugins/memory-context/index.ts"));
  assert.ok(files.includes("mcp/memory/store.mjs"));
  const src = read("plugins/memory-context/index.ts");
  assert.match(src, /import \{ Plugin \} from "@opencode\/plugin"/);
  assert.match(src, /input\.agent !== AGENT\) return/);
  assert.match(src, /const AGENT = "engineer"/);
  assert.match(src, /catch \(e: any\)/);
});

test("model-fallback plugin: chain ends in the free-code combo and Zen models come first", () => {
  assert.ok(files.includes("plugins/model-fallback/index.ts"));
  const src = read("plugins/model-fallback/index.ts");
  assert.match(src, /import \{ Plugin \} from "@opencode\/plugin"/);
  const chain = src.match(/\[\s*("opencode\/[^\]]*omniroute\/free-code")\s*,?\s*\]/s);
  assert.ok(chain, "CHAIN constant");
  const models = [...chain[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(models[0], readFrontmatter(read("agents/engineer.md")).model, "engineer starts at the head of the chain");
  assert.equal(models.at(-1), "omniroute/free-code");
  for (const e of ["provider.free-limit", "provider.quota", "provider.rate-limit"]) assert.ok(src.includes(e), e);
});

test("AGENTS.md stays small (it is sent with every request)", () => {
  const words = read("AGENTS.md").split(/\s+/).length;
  assert.ok(words < 350, `AGENTS.md has ${words} words`);
});

test("AGENTS.md mentions every shipped skill", () => {
  const rules = read("AGENTS.md");
  for (const rel of files.filter((f) => f.startsWith("skills/"))) assert.ok(rules.includes(rel.split("/")[1]), rel);
});
