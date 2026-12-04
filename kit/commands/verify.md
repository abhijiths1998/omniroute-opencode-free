---
description: Run this project's tests/type check/build and fix what fails
---

Verify the current state of this project. Load the verify-changes skill and follow it.

1. Find the project's check commands (tests, type check, lint, build).
2. Run the most relevant ones for the recent changes, then the wider suite if it is fast.
3. If something fails because of our changes, fix it and re-run. If it fails on untouched code, report it instead of changing it.

Report exactly what you ran and the results. $ARGUMENTS
