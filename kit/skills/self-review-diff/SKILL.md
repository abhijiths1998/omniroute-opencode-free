---
name: self-review-diff
description: Use right before saying a coding task is done, committing, or handing off. A checklist for reading your own git diff to catch unrelated changes, copy-paste slips, inverted conditions, swallowed errors and mismatched duplicate code before the user finds them.
---

# Review your own diff before finishing

Run `git --no-pager diff` (and `--stat`). Read every hunk as if someone else wrote it. Fix what you find, then re-run the checks.

Do this once, before committing. If the diff is empty because you already committed, review `git --no-pager show HEAD` once instead. Then move on: don't re-run git commands whose output you already have.

## 1. Scope: is every hunk part of the task?
- Revert any change the task didn't ask for: removed flags or wrappers (`setsid`, `nohup`, `sudo`, `set -e`), reformatting, renamed things, "cleanups", debug prints, commented-out code.
- Lockfiles (`pubspec.lock`, `package-lock.json`, `Cargo.lock`) changed but you didn't change dependencies? Leave them out; it's just a newer local toolchain.
- If you think an unrelated change *is* needed, keep it out and tell the user why.

## 2. Copy-paste slips
When you copied a block to make a new case (a new provider, option, platform), check every name in the copy was changed:
- A label, condition or variable still pointing at the original (e.g. a new "NVIDIA" text that checks `ollama` availability).
- Defaults left over from a template or example.
- Redundant leftovers like `x = a ?? ''; if (x.isEmpty) x = d; return x.isEmpty ? d : x;`: simplify.

## 3. Conditions
- Read each new boolean aloud. Is it inverted? (`obscure: !hasKey` hides the field only when it's empty.)
- Check `==`/`!=`, `&&`/`||`, `>`/`>=`, and null cases (`?.`, `??`) give the right answer for the empty, missing and normal value.

## 4. Errors
- Look for new `catch (_)`, `except: pass`, `|| true`, `2>/dev/null`, `curl -sf`, `return null` on failure. Each must report *why* it failed (message, status code), or it will be undebuggable later.
- In shell scripts, messages must go to stderr (`>&2`) when stdout is captured into a file or variable.

## 5. Duplicated logic
- If the same feature exists in two places (shell + app, server + client, Linux + Windows), diff them against each other: same URL, headers, defaults, precedence, error handling.
- Prefer one shared constant over two copies of a URL or model name.

## 6. User-visible text and secrets
- Help text, hints and labels describe what the code does now (no wrong URLs or stale names).
- No keys, tokens or personal paths in the diff, logs or test fixtures.

## Report
List what you fixed from this review (or "self-review: no issues"), then the checks you ran after it.
