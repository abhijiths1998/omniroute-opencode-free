---
name: verify-changes
description: Use after changing code and before saying a task is done. How to find and run the project's own checks (tests, type check, lint, build) and report results honestly.
---

# Verify changes

A change is done when the project's checks pass, not when the code looks right.

## Find the checks (cheapest first)
- `package.json` "scripts": test, typecheck, lint, build. Use the lockfile to pick the runner: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lockb` → bun, else npm.
- `Makefile` / `justfile` / `Taskfile.yml` targets such as `test`, `check`, `lint`.
- Language defaults: `cargo test` / `cargo check`; `go test ./...` / `go vet ./...`; `pytest` (or `python -m pytest`); `dotnet test`; `mvn -q test` / `./gradlew test`.
- CI config (`.github/workflows/*.yml`) shows the exact commands the project trusts.
- Project docs: README, CONTRIBUTING, AGENTS.md.

## Run them well
- Run the narrowest check first (the one test file or package you touched), then the wider suite if it is reasonably fast.
- Use non-interactive, non-watch modes: `CI=1`, `--run` (vitest), `--watchAll=false` (jest), `--no-pager`.
- Long output: look at the summary and the first failure, not all of it.

## Report
- Say exactly what you ran and the result: "ran `npm test -- src/date.test.ts`: 12 passed".
- If something fails, show the first error and either fix it or say it is unrelated, with evidence (it fails on the unchanged code too).
- If nothing could be run (no tests, missing deps), say so plainly. Never claim "tests pass" without running them.
