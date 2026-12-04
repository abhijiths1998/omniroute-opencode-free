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
- Skills with step-by-step playbooks are available (precise-edits, verify-changes, systematic-debugging, efficient-exploration, plan-multistep-work, safe-shell, git-hygiene, focused-tests). Load the matching one when a task fits.
