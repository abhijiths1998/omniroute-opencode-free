---
name: focused-tests
description: Use when adding or fixing tests, or when a bug fix needs a regression test. Write small tests that fail for the right reason and match the project's existing test style.
---

# Focused tests

1. **Copy the house style.** Find an existing test next to the code you changed and mirror its framework, file naming, imports, helpers and assertion style.
2. **Test behaviour, not implementation.** Call the public function or endpoint with inputs and check outputs or effects, not private internals.
3. **Bug fix? Reproduce first.** Write the test that fails on the current code, run it and see it fail for the expected reason, then fix the code and see it pass.
4. **Cover the edges that matter**: the normal case, the boundary (empty, zero, max), and the error path. Skip combinatorial explosions.
5. **Keep tests deterministic**: no real network, no sleeping, no dependence on the current time or test order. Use the project's existing mocks/fixtures.
6. **Run just the new test first**, then the surrounding file or suite.
7. **Never weaken an existing test** (loosen assertions, skip it, change expected values) to make your change pass, unless the old expectation was actually wrong. Then say so explicitly.
