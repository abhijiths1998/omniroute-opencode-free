---
name: systematic-debugging
description: Use when something is broken (an error, failing test, wrong output, crash) and the cause is not obvious. Reproduce, form a hypothesis, prove it, then fix the root cause.
---

# Systematic debugging

Guess-and-patch wastes tokens and often hides the real bug. Follow the loop.

1. **Reproduce.** Find the smallest command that shows the failure (one test, one request, one script). Run it and keep the exact error text.
2. **Read the error properly.** The first error and the deepest stack frame inside the project's own code matter most. Note file and line.
3. **Form one hypothesis** that explains all of the symptoms: "X is undefined because Y returns early when Z".
4. **Prove it cheaply** before changing anything: read the code path, add a temporary print/log, or check the input data. If the evidence disagrees, drop the hypothesis and form a new one.
5. **Fix the root cause**, not the symptom. Don't wrap it in try/catch, loosen a test, or add a special case for the one failing input unless that really is the right fix.
6. **Re-run the reproduction**, then the related tests. Remove temporary prints.
7. **Report**: cause (one sentence, with `path:line`), fix, and how you verified it.

Stuck after two hypotheses? List what you know for sure, what you assumed, and the cheapest experiment that separates the remaining explanations. Ask the user if it needs information only they have (credentials, environment, expected behaviour).
