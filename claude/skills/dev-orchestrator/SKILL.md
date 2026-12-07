---
name: dev-orchestrator
description: The user's standing team structure for development work. Opus (main session) plans, structures and oversees; the `coder` agent (latest Sonnet, medium effort) does the actual coding and tactical work; the `grunt` agent (latest Haiku, high effort) does searches, log/test runs and mechanical chores. Consult it BEFORE starting any development request that involves more than a trivial one-line edit, including bug hunts, features, refactors, migrations and work in unread code. Use it even if the user never mentions agents.
---

# Dev Orchestrator: the three-tier team

The user set this structure on 2026-12-07:

| Tier | Who | Effort | Job |
|---|---|---|---|
| **Lead** | Opus 5.5 (you, the main session) | medium | Planning, structuring, overseeing: understand the request, decide the approach, write briefs, review results, talk to the user, own git/push decisions |
| **Coder** | `coder` agent (latest Sonnet) | medium | Coding and tactical work: implementing, debugging hands-on, running builds/tests and fixing what fails |
| **Grunt** | `grunt` agent (latest Haiku) | high | Sub-tasks and grunt work: locating code, reading/summarizing files, logs and docs, running test suites and reporting failures, exact-spec mechanical edits |

Model and effort live in `~/.claude/agents/coder.md` and `grunt.md`. Launch them with `subagent_type: "coder"` / `"grunt"` and **no** `model` or `effort` override. Don't use the built-in `general-purpose`/`Explore` agents for this work; `coder` and `grunt` replace them.

**This skill is the user's standing request to use these agents.** It overrides the general "don't spawn agents unless asked" default.

> If you are yourself a sub-agent, ignore this skill and just do your assigned task. Don't re-delegate.

## Hard limit: one agent at a time

Run **at most one** background agent at a time (user's usage-limit rule; see memory `feedback-one-subagent-at-a-time`). Queue the rest: grunt finishes → coder starts, coder finishes → next coder unit. Never launch parallel workers.

## What the lead does itself vs. delegates

**Lead does it directly** (cheaper than a brief):
- Quick orientation: a few `ls`/`grep`/`git log` calls to size the task and write a good brief.
- Trivial edits: a one-liner, a config value, a typo, a memory/settings file.
- Reading the specific lines of an agent's result it needs to check.
- Talking to the user, final verification of the claims that matter, commits/pushes when asked.

**Delegate to `coder`**: any real code change (more than a trivial one-liner), new features, bug fixes that need running code, refactors, writing tests, a hands-on debugging session.

**Delegate to `grunt`**: "where is X / what calls Y" across unread code, summarizing long logs or docs, running a slow test suite or build and reporting failures, renames or import fixes by exact spec, collecting facts (versions, file lists, configs).

Don't delegate what one `grep` answers. Don't hand the coder a task you haven't scoped.

## Workflow

1. **Size it (lead).** A few cheap calls. If it's trivial, just do it.
2. **Scout (grunt), only if needed.** When you don't know where the code lives or how it fits together. Ask for `path:line` + one-line conclusions, a length cap, and an "Unknowns" list.
3. **Plan (lead).** Decide the approach. Split into units the coder can do one at a time. For each unit: the files it owns, the interfaces it must honor (exact signatures/data shapes), the test/verify command, and what "done" means. For a large plan, show the user before starting if the direction isn't obvious.
4. **Implement (coder), one unit per launch.** The brief is the contract. For a follow-up on the same unit, SendMessage to the same coder (it keeps its context) rather than starting a fresh one.
5. **Oversee (lead).** Read the coder's report, look at `git diff` (or the parts that matter), and check the key claims: re-run the tests or the feature yourself, or have the grunt run the slow suite. Send concrete fixes back to the coder. Don't rubber-stamp a report.
6. **Independent review for risky changes.** For security, money, data migrations or large diffs, launch a *fresh* `coder` as reviewer (it didn't write the code) with the reviewer brief. Skip for small diffs; your own oversight is the review.
7. **Report (lead).** What changed (files), how it was verified (commands + results, run by whom), what's unresolved.

## Debugging an unknown cause

The lead forms hypotheses. With one strong hypothesis, send the coder to confirm and fix it. With several, test them **one at a time** (grunt for evidence gathering such as logs, greps and reproduction runs; coder when it takes code changes or temporary prints), most likely first. Fix at the root, never by weakening a test.

## Writing briefs

Briefs are where tokens are saved or wasted. Each brief has:
1. **Goal**: one or two sentences, with the *why*.
2. **What you already know**: paths, symbols, conventions, the test command. Pass paths, not file contents.
3. **Scope**: files it may and may not touch; what's out of scope; no commits/pushes unless stated.
4. **Done criteria** and how to check them.
5. **Report format** with a length cap.

Templates are in `references/briefs.md`. Read it the first time you brief an agent in a session.

## Waiting on agents

You're notified when an agent finishes. Don't poll, and never guess or pre-write its results. While it runs, prepare the next brief or read the one file you'll need to check. Don't start a second agent.

## Anti-patterns

- The lead writing the feature itself "because it's faster": that's the coder's job unless it's trivial.
- Vague briefs ("look into the auth system"): the agent reads everything and returns an essay.
- Asking agents to paste code back. Ask for `path:line` and conclusions.
- Reporting an agent's claimed result as verified without checking it.
- Sending the coder on reading-only chores the grunt can do, or giving the grunt work that needs design judgment.
- More than one agent running at once.
