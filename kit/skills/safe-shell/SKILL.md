---
name: safe-shell
description: Use before running shell commands that install, delete, move, or rewrite things, or that might hang. Avoid destructive mistakes and stuck interactive commands.
---

# Safe shell

## Never hang the session
- No interactive programs: editors (vim, nano), pagers (less, `git log` without `--no-pager`), REPLs, `git rebase -i`, `git add -p`, prompts.
- Use non-interactive flags: `-y`/`--yes`, `--no-pager`, `CI=1`, `--non-interactive`, `DEBIAN_FRONTEND=noninteractive`.
- Servers and watchers run forever: start them in the background, or use a one-shot mode. Add a timeout to anything that might wait on the network.

## Don't destroy work
Ask the user first, and say what will be lost, before:
- `rm -rf`, deleting files you didn't create, emptying directories;
- `git reset --hard`, `git checkout -- .`, `git clean -fd`, `git push --force`, rewriting published history;
- dropping or migrating databases, overwriting config files outside the project;
- `sudo` or system-wide installs.

Prefer reversible options: move to a backup, `git stash`, create a branch, `--dry-run` first.

## Quote and scope
- Quote paths (`"$file"`); they can contain spaces.
- Check what a glob or `find` matches (list it) before deleting or moving with it.
- Run commands from the project root unless told otherwise, and use relative paths inside the project.

## Read the result
Check the exit code and the end of the output. A command that printed errors did not "work" just because it finished.
