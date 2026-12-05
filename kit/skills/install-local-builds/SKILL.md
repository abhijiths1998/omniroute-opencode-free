---
name: install-local-builds
description: Use when building an app and installing or replacing it on the user's machine (copying a build into ~/.local, /usr/local, an app bundle, restarting a service or daemon). Avoids crashing the running copy, installing a stale build, and "works in my shell but not from the launcher".
---

# Installing a local build

## Before replacing files
1. Find what is installed and how it's launched: `command -v <app>`, `ls -la` the target (symlink or copy?), the `.desktop` file's `Exec=` line, any systemd unit.
2. Check whether it is running: `pgrep -af <app>`. Replacing the files of a running app can crash it (shared libraries change under it). If it is running, tell the user and ask them to close it, or install side by side and switch at the end.
3. Never delete or overwrite something you didn't make without asking.

## Build, then install exactly that build
- Build in release mode from the source you just changed, then copy the whole bundle (`rsync -a build/.../bundle/ <target>/`), not just the binary.
- Confirm the installed copy is the new one: `cmp` the main file against the build output, or `strings <lib> | grep <a string you just added>`.
- Scripts that ship next to the app (helper CLIs, engines) need installing too.

## Environment differences
- Apps started from a launcher, and background services, don't read `~/.bashrc`/`~/.zshrc`. A variable that only exists there works when you run the app from a terminal and fails from the menu.
- A long-running service keeps the environment it started with. After changing env vars or config it reads only at startup, restart it, but check first that the user isn't using it (open sessions/clients).

## Test the installed copy
Run the installed command (not the build directory) once: `--version`, a `doctor`/status command, or the specific feature you changed. Say what you ran and what it printed.
