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
    assert.match(fm.model, /^omniroute\/free-(code|fast)$/, "uses a free combo");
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

test("AGENTS.md stays small (it is sent with every request)", () => {
  const words = read("AGENTS.md").split(/\s+/).length;
  assert.ok(words < 350, `AGENTS.md has ${words} words`);
});

test("AGENTS.md mentions every shipped skill", () => {
  const rules = read("AGENTS.md");
  for (const rel of files.filter((f) => f.startsWith("skills/"))) assert.ok(rules.includes(rel.split("/")[1]), rel);
});
