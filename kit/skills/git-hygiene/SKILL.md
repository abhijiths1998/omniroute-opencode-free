---
name: git-hygiene
description: Use when committing, branching, or preparing changes for review. Clean, reviewable commits without losing anyone's work.
---

# Git hygiene

- Commit only when the user asks.
- Look first: `git status` and `git --no-pager diff` (plus `--staged`). Commit only files that belong to the task; leave unrelated changes alone.
- Never commit secrets: `.env`, keys, tokens, credentials, large binaries. If one is already staged, unstage it and tell the user.
- On the default branch (main/master)? Create a branch for the work unless the user says otherwise.
- Commit message: a short imperative subject (≤ 72 chars) saying what changes and why it matters; details in the body if needed. Match the repo's existing style (check `git --no-pager log --oneline -10`).
- One logical change per commit. Don't mix a refactor with a behaviour change.
- Never force-push, rebase shared branches, or amend pushed commits without asking.
- Use `--no-pager` and non-interactive commands; never `-i` flags.
