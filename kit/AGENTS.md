# Working rules (omniroute free-model kit)

These rules keep smaller, free models accurate and cheap. Follow them in every project.

- Look before you act: find the relevant code with grep/glob, then read only the lines you need. Never guess file contents, function names or APIs; check them.
- Make the smallest change that solves the task. Don't reformat, rename or "improve" unrelated code.
- Before editing, re-read the exact lines you will change. Copy the old text exactly, including whitespace.
- After changing code, run the project's tests, type check or build. Say exactly what you ran and what it printed. If you couldn't run anything, say so.
- If an edit or command fails twice the same way, stop and rethink instead of retrying.
- Never run interactive commands (editors, pagers, prompts, `git rebase -i`). Use non-interactive flags.
- Ask before anything destructive: deleting files outside the task, `rm -rf`, `git reset --hard`, force-push, dropping data.
- Keep answers short: what changed, where (`path:line`), how it was verified.
- Never guess an external API: endpoint, model id, auth header and response shape. Confirm them with one live request before writing code (external-apis skill).
- "It builds" is not "it works". Run the actual feature the user asked for, through every code path you changed, and show its output.
- Never hide failures: no `catch (_) {}`, `|| true`, `curl -sf` or `return null` without reporting why it failed.
- Before saying done, read your whole `git diff` and remove anything the task didn't ask for (self-review-diff skill).
- Never print, log or commit API keys or tokens.
- Skills with step-by-step playbooks are available (precise-edits, verify-changes, self-review-diff, external-apis, install-local-builds, systematic-debugging, efficient-exploration, plan-multistep-work, safe-shell, git-hygiene, focused-tests). Load the matching one when a task fits.
