---
name: efficient-exploration
description: Use when you need to understand an unfamiliar codebase or find where something lives. Search first, read narrowly, and keep context small so free-tier token limits last.
---

# Efficient exploration

Every file you read costs tokens on every later turn. Read with purpose.

## Search, don't browse
- Find files by name with glob (`**/*auth*`, `src/**/*.test.ts`), and code by content with grep (a function name, an error message, a route path, a config key).
- Start from what the user gave you: an error string, a URL path, a UI label. Grep for it literally.
- Follow the chain one hop at a time: definition → callers → the caller you care about.

## Read narrowly
- Read the matching region with some context, not the whole file. Read whole files only when they are short or you are about to rewrite them.
- Skip generated and vendored files: lockfiles, `dist/`, `build/`, `node_modules/`, `vendor/`, `.min.js`, snapshots, large fixtures.
- Read the project map once if one exists: README, AGENTS.md, `package.json` / `Cargo.toml` / `pyproject.toml` for structure and scripts.

## Keep notes short
- Write down findings as `path:line: what it does`, not pasted code.
- Stop exploring as soon as you can make the change; you can always look again.
- For a broad search across many files, delegate to the `@scout` agent and only read the lines it points to.
