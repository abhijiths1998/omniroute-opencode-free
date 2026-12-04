---
name: plan-multistep-work
description: Use for tasks with several steps or files (a feature, a refactor, a migration, a bug touching many places). Break the work into small verified steps so mistakes are caught early.
---

# Plan multi-step work

## Plan first (briefly)
1. Restate the goal in one sentence and list what "done" means (behaviour, tests, docs).
2. Find the touch points (files, functions) with a quick search. Don't read everything yet.
3. Write a short numbered todo list: each step small enough to finish and check on its own. Order steps so the code still builds after each one when possible (add new code first, switch callers, then remove old code).
4. Note open questions. Ask the user only about things you can't decide from the code or sensible defaults.

## Execute
- Do one step at a time: make the change, run the quickest relevant check, tick it off.
- Keep the todo list updated; if you discover new work, add it as a step instead of doing it in passing.
- If a step turns out wrong, stop and adjust the plan rather than piling fixes on top.

## Finish
- Run the full relevant checks once at the end.
- Summarise: what changed per step (files), how it was verified, anything left undone.
