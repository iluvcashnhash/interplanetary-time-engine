# Review corrections design

## Intent

Close the two P2 findings from the 2026-12-13 repository review and prepare a pull request with a commit for every completed step. The user authorized implementation from that review. The implementation choices below are engineering decisions.

## Approaches and decisions

- Checkpoint ordering: validate the deterministic scheduling chronology of retained shift events using world profiles and processed shift counts. Preserve schema v1 and direct restore. Replaying all elapsed history would break late-checkpoint restoration; adding a new wire format is unnecessary.
- Pause: use immediate, bounded cancellation. Account for elapsed wall time with the existing event budget, then reset the playback target to the actual displayed simulation time. Pending engine events remain queued. Resume must not retain invisible catch-up work. Draining the full target would require a separate stopping UI state and would delay a user's pause.
- CI: pin Playwright as a development dependency and run the existing browser smoke suite for changes other than documentation-only edits. Keep a named browser check that succeeds explicitly when browser testing is irrelevant. GitHub branch protection is an account/repository setting, outside this pull request.
- Concurrent release integration: main advanced to the published 0.2.0 release during implementation. Preserve its version, esbuild 0.28.2, Playwright 1.66.0 and packaging. Gate automatic publication on a package version change across the complete push, so the expanded test command cannot attempt to republish 0.2.0. Explicit manual publication and all existing publisher protections remain available.

## Constraints

- TypeScript ESM, Node.js >=24.12.0, zero runtime dependencies.
- Preserve ite.snapshot.v1 and ite.replay.v1 and direct restoration without replaying elapsed history.
- Support arbitrary validated world order, subsets, day lengths, offsets, long runs, and partially processed simultaneous events.
- Preserve exact bigint event time and stable time/priority/insertion ordering.
- Pause performs at most 128 event dispatches; it must not discard pending simulation events.
- Keep unrelated UI, model defaults, and release work unchanged.
- Commit each completed step on fix/review-determinism-and-pause; push the completed checkpoint and open a PR.
- Use focused checks during implementation; run the full applicable checks on the final PR candidate.

## Acceptance

A reordered shift queue is rejected, while ordinary and custom late checkpoints still restore and replay consistently. Paused original and restored controllers resume from the same displayed time; a zero-time Play/Pause cannot jump days. Existing browser workflows run in CI for this PR. Document the pause semantics and verification results.
