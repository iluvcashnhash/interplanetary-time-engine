# Review corrections implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Fix snapshot shift ordering and paused playback backlog, then add relevant browser CI and prepare a PR.
**Architecture:** Extend retained-state validation without replaying history. Reset the wall-time target at a bounded pause. Keep browser smoke in a separate conditional CI job.
**Tech Stack:** TypeScript, Node.js node:test, GitHub Actions, Playwright.
**Spec:** docs/superpowers/specs/2026-12-13-review-corrections-design.md

## Global Constraints

- TypeScript ESM, Node.js >=24.12.0, zero runtime dependencies.
- Preserve ite.snapshot.v1 and ite.replay.v1 and direct restoration without replaying elapsed history.
- Support arbitrary validated world order, subsets, day lengths, offsets, long runs, and partially processed simultaneous events.
- Preserve exact bigint event time and stable time/priority/insertion ordering.
- Pause performs at most 128 event dispatches; it must not discard pending simulation events.
- Keep unrelated UI, model defaults, and release work unchanged.
- Commit each completed step on fix/review-determinism-and-pause; push the completed checkpoint and open a PR.
- Use focused checks during implementation; run the full applicable checks on the final PR candidate.

## Review Focus

- Reordered or subset worlds must retain scenario insertion order; Task 1 covers both.
- A checkpoint between tied shifts must restore normally; Task 1 continues and compares replay.
- Different periods or offsets can make scheduling order differ from world order; Task 1 covers crossed recurrence and late checkpoints.
- Paused callbacks, speed changes, and restored snapshots must not reactivate old wall-time targets; Task 2 uses a controlled scheduler and resume checks.
- Documentation-only changes should avoid browser installation, while unknown or executable paths must request it; Task 3 verifies the scope predicate with real inputs.

### Task 1: Validate shift scheduling order

**Files:** src/snapshot.ts, tests/snapshot.test.ts, docs/checkpoints.md.
**Interfaces:** Simulation.fromSnapshot(input) remains unchanged; pending shift validation uses existing profiles and facts.

- [ ] Add regressions rejecting swapped initial Earth/Moon shift payloads and later tied shift events. Run npm run build and node --test --test-name-pattern='shift' dist/tests/snapshot.test.js. Expected: the new rejection assertions fail.
- [ ] Commit the failing regression tests as their own step.
- [ ] Validate shift event insertion chronology, including exact sequence slots for untouched initial shifts. Derive periodic scheduling ancestry in bounded work rather than iterating historical shifts.
- [ ] Cover reordered world subsets, custom periods/offsets, partial same-time checkpoints, and a late checkpoint. Genuine exports must continue to restore and agree with replay.
- [ ] Run npm run build and node --test dist/tests/snapshot.test.js dist/tests/simulation.test.js. Expected: pass. Commit implementation, additional positive coverage, and the checkpoint note.

### Task 2: Stop hidden playback catch-up on pause

**Files:** demo/controller.ts, tests/controller.test.ts, docs/architecture.md.
**Interfaces:** DemoController.pause() keeps its public void API and paused status.

- [ ] Add a failing regression: speed3600, play, advance scheduler to600000ms without callbacks, pause, set speed1, play/pause at the same wall time. Assert the second pause keeps the first paused nowUs.
- [ ] Add original/restored equivalence and bounded resumption checks; pending events must remain available.
- [ ] Run npm run build and node --test --test-name-pattern='pause|paused' dist/tests/controller.test.js. Expected: new backlog regressions fail. Commit tests.
- [ ] Reset the playback target to the actual engine time after the bounded pause, preserving fractional-time behavior and pending events. Document immediate cancellation semantics.
- [ ] Run npm run build and node --test dist/tests/controller.test.js dist/tests/telemetry.test.js. Expected: pass. Commit the fix and documentation.

### Task 3: Run relevant browser checks in CI

**Files:** .github/workflows/ci.yml, package.json, package-lock.json, scripts/browser-ci-scope.mjs, tests/browser-ci-scope.test.mjs, CONTRIBUTING.md.
**Interfaces:** Existing npm run smoke:browser and PLAYWRIGHT_MODULE/PLAYWRIGHT_EXECUTABLE_PATH overrides remain supported.

- [ ] Add a small browser-scope helper with node:test coverage for docs-only, source/demo/config changes, unknown paths, and changed-file names containing spaces/newlines. Commit the verified helper and its tests.
- [ ] Pin playwright1.62.1 in devDependencies and lockfile. Add a browser job with contents:read, no stored Git credentials, a bounded timeout, changed-file scope detection, Chromium installation, and npm run smoke:browser.
- [ ] Make the new scope tests part of npm run check. Update contributor commands. Run the helper tests, typecheck/build, and verify workflow syntax. Commit CI integration.

## Final validation and handoff

- [ ] Run npm run check. Expected: all tests pass.
- [ ] Run browser smoke locally if a supported browser is available; otherwise use the PR's hosted browser job and report the exact result.
- [ ] Obtain an independent whole-branch review and resolve important findings with regression checks.
- [ ] Update this checklist and CHANGELOG.md with verified changes, commit the final documentation step.
- [ ] Push the branch, create the PR, verify its current head and CI, and update the existing project context. Do not merge.

