# Brief templates

Fill in the `<...>` parts and delete lines that don't apply. Keep briefs short: every line you write is read by the agent, and every line it writes back is read by you.

## Scout (grunt)

```
Goal: <question to answer>. I need this to <why: e.g. decide where to add late-fee logic>.
Known so far: <paths/symbols you already found, language/framework, repo root>.
Do not edit anything.
Report (max <20> lines):
- Findings: `path:line`: one-line explanation (most relevant first)
- How the pieces connect: 2–4 lines
- Unknowns: anything you couldn't determine
Do not paste code blocks longer than 3 lines.
```

## Planner (lead writes this itself; kept as a checklist)

```
Goal: <feature/migration>, because <why>.
Constraints: <compat, performance, style conventions, no new deps, ...>.
Relevant code (already mapped): <path:line list from scouts>.
Produce: units of work, each with the files it owns, the interfaces (exact signatures/types) it exposes or consumes,
the order or dependencies between units, and how each is verified. Flag risks. Max <40> lines.
```

## Implementer (coder)

```
Goal: <unit of work>, part of <overall feature>.
You own these files (edit only these): <paths>. Do not touch: <paths>.
Interfaces you must honor exactly:
  <signatures/types/data shapes>
Conventions: <error handling, naming, test framework>.
Done when: <behavior>, and `<test command>` passes.
Report (max 10 lines): files changed, tests run + result, anything you could not do or had to assume.
```

## Test writer (coder)

```
Write tests for <feature> against this spec (write them from the spec alone; don't read or edit the implementation):
  <interfaces + expected behavior + edge cases>
Put tests in <path>, following the style of <existing test file>.
Done when the tests exist and are syntactically valid. Failing because the implementation is missing is expected.
Report (max 6 lines): test file, cases covered.
```

## Reviewer (fresh coder that did not write the change)

```
Independently review a change. You did not write it, so be skeptical.
Goal of the change: <goal>. Acceptance criteria: <list>.
Changed files: <paths> (or run `git diff <base>`).
Run: `<test command>`.
Report ONLY concrete defects, max 15 lines, each as:
  `path:line`: what is wrong, plus a concrete failing input/scenario
Also list any acceptance criterion not met. No style nits, no praise, no summary of the change.
If you find nothing, reply "No defects found" plus the test result line.
```

## Hypothesis checker (grunt for evidence only; coder if it needs code changes)

```
Symptom: <failing test / error, with how to reproduce>.
Hypothesis to test: <specific suspected cause>.
Confirm or refute it with evidence: run code, add temporary prints (remove them afterwards), read the relevant lines.
Do NOT fix anything.
Report (max 10 lines): verdict (confirmed / refuted / unclear), evidence with `path:line`, and the minimal fix you'd suggest if confirmed.
```

## Docs researcher (grunt, or web-fetch for a single page)

```
I'm using <library> <version> to <task>. Find the exact API for <thing>: signatures, required parameters, and one minimal usage example.
Report (max 15 lines) with source URLs. Skip background and history.
```
