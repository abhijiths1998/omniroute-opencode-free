---
name: precise-edits
description: Use before editing any file, and whenever an edit fails with "old text not found" or "found multiple times". Step-by-step method for edits that apply on the first try and don't break surrounding code.
---

# Precise edits

Most failed edits come from editing from memory. Work from the file as it is now.

## Before the edit
1. Read the exact region you will change (with line numbers), plus a few lines around it.
2. Pick an anchor: the smallest block of the current text that appears **once** in the file. Include a distinctive line (a function signature, a unique string) if the block itself is common.
3. Copy the old text character for character: indentation (tabs vs spaces), quotes, trailing commas, blank lines.

## Making the edit
- One logical change per edit. Several small edits beat one giant replacement.
- Keep the file's existing style: indentation width, quote style, naming, import order.
- When adding a function or import, check that it doesn't already exist (grep for it first).
- Replacing most of a file? Rewrite the whole file only if it is small (< ~150 lines) and you have just read all of it.

## If the edit fails
- "Not found": re-read the region; the text changed or your copy differs (whitespace, an earlier edit). Don't retry the same text.
- "Found multiple times": extend the old text with neighbouring lines until it is unique.
- After two failures on the same spot, read a larger range and start over from the real text.

## After the edit
- Re-read the changed lines once: brackets balanced, nothing duplicated, indentation consistent.
- Then verify the change (see the verify-changes skill).
