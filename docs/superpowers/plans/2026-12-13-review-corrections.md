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

- [x] Add regressions rejecting swapped initial Earth/Moon shift payloads and later tied shift events. Run npm run build and node --test --test-name-pattern='shift' dist/tests/snapshot.test.js. Expected: the new rejection assertions fail.
- [x] Commit the failing regression tests as their own step.
- [x] Validate shift event insertion chronology, including exact sequence slots for untouched initial shifts. Derive periodic scheduling ancestry in bounded work rather than iterating historical shifts.
- [x] Cover reordered world subsets, custom periods/offsets, partial same-time checkpoints, and a late checkpoint. Genuine exports must continue to restore and agree with replay.
- [x] Run npm run build and node --test dist/tests/snapshot.test.js dist/tests/simulation.test.js. Expected: pass. Commit implementation, additional positive coverage, and the checkpoint note.

### Task 2: Stop hidden playback catch-up on pause

**Files:** demo/controller.ts, tests/controller.test.ts, docs/architecture.md.
**Interfaces:** DemoController.pause() keeps its public void API and paused status.

- [x] Add a failing regression: speed3600, play, advance scheduler to600000ms without callbacks, pause, set speed1, play/pause at the same wall time. Assert the second pause keeps the first paused nowUs.
- [x] Add original/restored equivalence and bounded resumption checks; pending events must remain available.
- [x] Run npm run build and node --test --test-name-pattern='pause|paused' dist/tests/controller.test.js. Expected: new backlog regressions fail. Commit tests.
- [x] Reset the playback target to the actual engine time after the bounded pause, preserving fractional-time behavior and pending events. Document immediate cancellation semantics.
- [x] Run npm run build and node --test dist/tests/controller.test.js dist/tests/telemetry.test.js. Expected: pass. Commit the fix and documentation.

### Task 3: Run relevant browser checks in CI

**Files:** .github/workflows/ci.yml, package.json, package-lock.json, scripts/browser-ci-scope.mjs, tests/browser-ci-scope.test.mjs, CONTRIBUTING.md.
**Interfaces:** Existing npm run smoke:browser and PLAYWRIGHT_MODULE/PLAYWRIGHT_EXECUTABLE_PATH overrides remain supported.

- [x] Add a small browser-scope helper with node:test coverage for docs-only, source/demo/config changes, unknown paths, and changed-file names containing spaces/newlines. Commit the verified helper and its tests.
- [x] Pin Playwright in devDependencies and lockfile (initially 1.62.1, then preserve 1.66.0 from the concurrent 0.2.0 release). Add a browser job with contents:read, no stored Git credentials, a bounded timeout, changed-file scope detection, Chromium installation, and npm run smoke:browser.
- [x] Make the new scope tests part of npm run check. Update contributor commands. Run the helper tests, typecheck/build, and verify workflow syntax. Commit CI integration.

### Task 4: Integrate the concurrent 0.2.0 release safely

**Files:** package.json, package-lock.json, .github/workflows/release.yml, scripts/release-publish-scope.mjs, tests/release-publish-scope.test.mjs, docs/publishing.md.
**Reason:** main advanced after the initial review. The release workflow would interpret the test-script edit as a publication attempt for an existing version.

- [x] Merge the current main in a separate commit, preserving the released version, dependencies and packaging. Validate the integrated test suite.
- [x] Commit regression tests for publication intent before the helper. Exercise real Git revisions, including a multi-commit version bump, a script-only edit, manual dispatch and missing or invalid history.
- [x] Add the version-change gate to the verify job's outputs and publish condition. Preserve existing tag, commit, checksum and draft protections. Keep explicit manual retry and explain skipped automatic publication.
- [x] Verify the helper and existing publisher tests together, plus workflow syntax, output wiring and path filters. Commit the integration fix separately.

## Final validation and handoff

- [x] Run npm run check. Expected: all tests pass.
- [x] Run browser smoke locally if a supported browser is available; otherwise use the PR's hosted browser job and report the exact result.
- [x] Obtain an independent whole-branch review and resolve important findings with regression checks.
- [x] Update this checklist and CHANGELOG.md with verified changes, commit the final documentation step.
- [x] Push the branch, create the PR, verify its current head and CI, and update the existing project context. Do not merge.

## Verified checkpoint

- All implementation steps were committed separately. PR: https://github.com/iluvcashnhash/interplanetary-time-engine/pull/3.
- Local integrated check: strict types, build and 150/150 tests passed. The new snapshot/pause regressions and CI helpers were run failing before their fixes.
- Independent review of the snapshot, pause and browser CI changes found no P1/P2/P3. The separate release-integration review approved the publication gate.
- Hosted CI https://github.com/iluvcashnhash/interplanetary-time-engine/actions/runs/49104635479 passed both check and Chromium browser smoke.
- Hosted release verification https://github.com/iluvcashnhash/interplanetary-time-engine/actions/runs/49104635470 passed checksums, source archive identity, isolated library/type installation and the offline browser demo. The PR publication job was skipped as intended.
- These runs checked merge candidate aac4409e431a8ddac51d80c52ed6c1d54eea6798, whose tree 4a9a64e23031fbd0e329ab2c3a9f050f84bdad95 matched the local implementation exactly. The closing commit changes only this plan, its design record and CHANGELOG.md; final-head workflow links are kept in the PR description.
- The existing project context was updated and read back. No merge or release publication was performed by this correction task. Required-check repository settings remain separate.
