# Interplanetary Time Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a tested open-source simulation engine, browser sandbox and portable GitHub-ready archive.

**Architecture:** A pure TypeScript library owns time, clocks, an event heap, agents, messages and deterministic replay. A small browser layer projects immutable views and drives budgeted advances. Runtime state never depends on wall-clock scheduling.

**Tech Stack:** Node.js >=24.12, TypeScript 5.9.3, @types/node 24.0.0, native node:test, browser ES modules. Zero runtime dependencies.

**Spec:** docs/superpowers/specs/2026-12-12-interplanetary-time-engine.md

## Global Constraints

- TypeScript ESM with strict types, Node.js >=24.12, zero runtime dependencies.
- Internal timestamps and durations are signed bigint microseconds on a synthetic simulation coordinate axis. Precision of storage is not a claim about physical accuracy.
- Stable deterministic event ordering by time, priority, insertion sequence; monotonic advancement; explicit processing budgets; snapshots retain counters and pending events.
- Scenario epoch label is 2026-12-12T00:00:00.000Z. It is a display anchor, not a real ephemeris or UTC/TAI conversion.
- Facts in the simulated world and a settlement's knowledge of remote facts are separate. Remote knowledge changes only upon message delivery and retains source time and receipt time.
- Import limit 5 MiB; <=100 worlds, <=10,000 pending messages, <=100,000 queued events. Retain at most 2,000 completed messages and 2,000 log entries with lifetime counters. Commands are capped at 10,000 and rejected rather than silently truncated.
- No em dashes in authored documentation. No credentials, private context or internal review artifacts in the archive.

## Review Focus

- Negative timestamps and huge exact durations: arithmetic stays exact and numeric conversion fails when unsafe (Task 1).
- Fractional local clock boundaries across thousands of sols: recurrence remains anchored and strictly future (Task 2).
- Malformed or adversarial checkpoints and message references: reject before replacing state (Task 3).
- Requests arriving at shift boundaries and outages: no early knowledge or duplicate reply (Task 3).
- Reset/import during a long browser advance: cancelled generation never mutates the replacement state (Task 4).

### Task 1: Exact time and deterministic event kernel

**Files:** package.json, package-lock.json, tsconfig.json, .gitignore; src/time.ts, src/json.ts, src/events.ts, src/kernel.ts, src/index.ts; tests/time.test.ts, tests/events.test.ts, tests/kernel.test.ts.

**Interfaces:**
- Export `SECOND`, `EARTH_DAY`, `seconds(value: number): bigint`, `toSeconds(value: bigint): number`, `floorDiv(value: bigint, divisor: bigint): bigint`, `mod(value: bigint, divisor: bigint): bigint`.
- Export JSON value validation/cloning, a stable binary heap EventQueue, and event snapshot types. Events have timeUs, priority, insertion sequence, id, type, payload. Queue data is copied at boundaries. Snapshots use bigint in memory.
- `SimulationKernel` starts at a supplied bigint (default zero), schedules no events before now, exposes nowUs and a runtime-read-only queue view (peek/size/snapshot).
- `advanceTo(targetUs, handler, {maxEvents})` is monotonic, defaults to 100,000 events, supports zero budget, reports processed/reachedTarget, handles new same-time events. `nextEvent(handler)` dispatches one event. `SimulationKernel.restore(nowUs,snapshot)` restores exact queue/counters.
- Handler errors propagate; only dispatched event is consumed. IDs use event-${sequence}. Public types include EventHandler, EventQueueView, AdvanceResult, EventQueueSnapshot, ScheduledEvent, JsonValue.

- [x] Write failing node:test assertions for signed time arithmetic, unsafe numeric conversion, priority/FIFO ties, defensive copies, snapshot counters, scheduling rejection, same-time chains, bounded pause/resume and handler errors.
- [x] Run focused tests to demonstrate RED, then implement the small pure modules and package scaffold. Source imports use .js; compile src/tests/demo/examples preserving layout into dist.
- [x] Run `npm run check` (strict typecheck/build/tests), expect all tests pass with no warnings. Runtime dependencies stay empty.
- [x] Commit and report exact exported interfaces and test evidence.

### Task 2: World clocks, recurrence and signal propagation

**Files:** src/worlds.ts, src/recurrence.ts, src/links.ts; tests/worlds.test.ts, tests/recurrence.test.ts, tests/links.test.ts; src/index.ts.

**Interfaces:**
- Consume the Task 1 exact time helpers; inspect their signatures only as needed.
- `WorldProfile` has id, name, dayLengthUs, solarDayLengthUs, seasonalYearUs, longitudeDeg, clockMode (`civil` or `mean-solar`), civilOffsetUs. Export immutable default profiles through a factory or constants with defensive copies.
- Exact constants: `MARS_SOL = 88_775_244_000n`; `EARTH_DAY = 86_400_000_000n`. Moon solar cycle 29.53059 Earth days, Mars seasonal year 686.9725 Earth days, Earth seasonal year 365.2425 Earth days. Earth/Moon civil days use EARTH_DAY. Mars 137.4 east, Earth/Moon 0. Synthetic zero phase.
- `localTime(timeUs,world)` returns dayIndex bigint, hour/minute/second numbers, dayFraction, solarPhase, seasonFraction, seasonYear bigint. Display hours divide each local day into 24 parts; durations remain physical seconds. Validate profiles and input values. Bound numeric fractions to [0,1).
- `nextLocalOccurrence(afterUs,world,minuteOfDay,atOrAfter=false): bigint` anchors local day, uses rational arithmetic and ceil when needed, strictly future unless inclusive explicitly requested.
- Export `LinkConfig` and `signalDelayUs(fromId,toId,timeUs,config): bigint`. Modes `fixed` and `orbital`; defaults Earth-Moon 1.3s, Earth-Mars 600s, Moon-Mars 600s. Symmetric pair keys, reject unknown worlds/invalid values. Circular coplanar orbit model uses AU 149597870700m, c299792458m/s, Earth radius1AU, Mars1.523679AU, Moon Earth-relative384400000m; periods365.256363004d,686.98d,27.321661d. Synthetic phases0,1.2,0.5rad. Round propagation upward to microseconds and require positive inter-world delay.

- [x] Add failing assertions for exact Mars sol, 24 local hours, east longitude, negative day, lunar civil/solar separation and year wrapping.
- [x] Add recurrence tests at exact and fractional boundaries, inclusive/exclusive calls, many-sol direct recurrence without iterative drift, invalid minute/profile values.
- [x] Add propagation tests for fixed pairs, symmetry, positive orbital ranges, changing geometry and unsupported worlds/modes/invalid delays.
- [x] Implement and run scoped tests and typecheck; commit and report the actual API for Task 3.

### Task 3: Settlement life, causal knowledge and deterministic replay

**Files:** src/simulation-types.ts, src/scenario.ts, src/simulation.ts, src/snapshot.ts, src/replay.ts; focused tests; src/index.ts. Split validation into a dedicated helper if required for maintainability.

**Interfaces:**
- Consume Task 1 kernel and Task 2 clocks/recurrence/links.
- `createScenario(preset = 'daily-life')` returns independent validated Scenario. Presets: daily-life, round-trip, blackout, sol-drift. Scenario has schema/model `educational-v1`, epoch `2026-12-12T00:00:00.000Z`, world profiles, agents, links and initial commands/events. Default three roles per world: operator, engineer, researcher, shift09:00-17:00 local. Initialize on-duty state from current local time.
- Export `Simulation` with constructor(scenario), nowUs, `advanceTo(targetUs,options?)`, `nextEvent()`, `execute(command)`, `view(perspective?)`, `snapshot()`, `exportReplay()`, static `fromSnapshot(input)` and replay helper. Exact command shape may be chosen in this task and must be documented in report for UI/docs.
- Commands send a message/request, set link availability, set propagation mode. Invalid command validation must finish before any mutation or journal append.
- Distinct world facts, agent state, pending/inflight/completed messages and per-world remote knowledge. Receipt updates knowledge with observedAtUs/receivedAtUs. Observer sees reality; a world perspective sees own facts and remote reports with age. Hide remote log entries and unconfirmed remote message transitions from world views. A sender cannot see actual remote delivery or processing before a return signal. Snapshot is an omniscient administrative export.
- Request requires2 physical minutes on duty. Off-duty arrival waits. If completion crosses end of duty, schedule full2-minute work next shift. One response per request, delivered through link. Status broadcasts at shift changes convey historical sender state, not current state at receipt.
- Outage only gates launches; restore flushes pending in deterministic order. Inflight arrivals still happen. Logs/counters bounded as spec.
- Snapshot envelope `ite.snapshot.v1`: JSON compatible times as decimal strings, complete queue/counters/state/commands. Validate all types, refs, limits, IDs, monotonicity, model/version before state construction. Live references must resolve; replyId may refer to evicted completed history. Reject dangerous keys in generic objects, nonfinite numbers, duplicate IDs, unknown event kinds and invalid references.
- Replay envelope `ite.replay.v1`: initial scenario, ordered external command journal with simulation times as decimal strings and final simulation time. Each journal record also stores the monotonic processed-event ordinal before its command; the endpoint stores the final ordinal. Preserve this counter in snapshots. Replay consumes exactly that many events at each boundary, preserving partial execution of equal-time events, then applies the command. Reject impossible/nonmonotonic ordinals. Default replay safety budget is 100,000 events; accept an explicit safe-integer maxEvents override, and reject an endpoint above the budget before execution. Internal command records may use bigint. Replay, chunked execution and restored continuation must produce equivalent canonical snapshots. Keep epoch handling explicit; no Date arithmetic for simulation.

- [x] Write failing integration tests showing no remote knowledge before arrival, shift-boundary request deferral, delayed response, out-of-order historical status handling, outage/flush/inflight semantics and deterministic simultaneous events.
- [x] Add checkpoint/replay tests: JSON roundtrip, mid-flight/outage restore, chunked vs one-shot equality, full simulated Earth year, malformed/oversized/reference-invalid inputs, command rejection atomicity and retention counters. Also replay immediately after one of several equal-time events, with a command inserted at that boundary; reject invalid event ordinals and a replay above its safety budget before executing. Out-of-order reports must not overwrite newer knowledge. Verify sender perspective hides unconfirmed remote delivery and remote activity logs.
- [x] Implement focused modules and validate boundaries. Run related suites and strict build; commit.
- [x] Write full report with exported command/view/snapshot interfaces and realistic example for Task 4.

### Task 4: Browser simulation sandbox

**Files:** demo/index.html, demo/styles.css, demo/app.ts, demo/render.ts, demo/controller.ts, demo/i18n.ts, scripts/serve.mjs, scripts/browser-smoke.mjs, tests/controller.test.ts; package scripts.

**Interfaces:**
- Consume Task 3 public Simulation API. UI must not mutate underlying state directly.
- `npm run demo` builds and serves at localhost:4173, no CDN or runtime libraries. Serve dist and demo safely; prevent traversal.
- Dark observatory layout with teal/amber accents, responsive three settlements, visible synthetic-model label, keyboard-accessible controls and readable typography. English/Russian language toggle.
- Initially paused; play/pause, speeds1/60/3600, next event, +Earth day, +Earth year, restart, preset selection, fixed/orbital delay mode, Earth-Mars link toggle, observer/Earth/Moon/Mars perspective, request composer, export/import JSON. Show local day/time, seasonal year/phase, lunar solar cycle, role duty, in-flight signals, stale knowledge age and bounded event history.
- Controller advances in bounded chunks and yields through scheduled callbacks. Reset/import/preset invalidate an operation generation. Fractional wall-time contributions accumulate; pause/resume does not include paused wall time. Errors are visible and don't corrupt state.
- DOM textContent/createElement for user strings. Import size cap enforced before text parse; errors preserve prior simulation. Export works through Blob download. Measure actual compact UTF-8 exports against the same import cap; refuse an oversized snapshot with a useful message, and offer a separate replay export when it fits both byte and default replay-event limits. Import supports both known schemas, using direct snapshot restore or budgeted replay, and never silently changes format. A local perspective renders remote reports from the selected world's knowledge, with observation age and unknown states where no report exists.

- [x] Write controller tests with controlled scheduling for cancellation during year jump, fractional elapsed time and error-safe import; implement.
- [x] Build UI using engine's typed view. Add meaningful explanatory labels including physical seconds vs local hours.
- [x] Run a real Playwright smoke test against local server: initial pause, next/day/year, preset, link toggle, request, perspective, invalid import, export/restore, language and390px viewport. Assert no console/page errors and no horizontal overflow. Use installed Playwright runtime if needed; keep browser test opt-in if dependency absent.
- [x] Commit and report screenshots/checks, actual controls and known limitations.

### Task 5: Open-source documentation and release archive

**Files:** README.md, README.ru.md, LICENSE, CHANGELOG.md, CONTRIBUTING.md, SECURITY.md, docs/quickstart.md, docs/api.md, docs/architecture.md, docs/model.md, docs/checkpoints.md, docs/publishing.md, examples/round-trip.ts, .github/workflows/ci.yml, .github/ISSUE_TEMPLATE/bug_report.md; package release metadata.

**Interfaces:**
- Package name interplanetary-time-engine, version0.1.0, MIT, ESM + declarations, no runtime dependencies. Document actual APIs and supported Node version.
- README includes install from source/archive, demo, test, example, model boundaries and links to detailed docs. Russian README stands alone. Publishing guide tells owner to create a public repository and upload the extracted folder contents including .github and .gitignore; explains Git CLI route without claiming repo exists.
- Scientific sources are primary links in model doc. Explain synthetic epochs, mean cycles, no UTC leap-second conversion, fixed orbital approximation, no relativistic proper time, no physical synchronization protocol. No novelty claims.
- GitHub CI uses official actions verified at implementation time, read-only contents, concurrency cancellation, Node24, npm ci --ignore-scripts, npm run check; runs PRs and pushes to main.
- Package files whitelist ships built src, docs and license; exclude tests/demo build from npm package if not needed. Source archive separately includes all tracked source, docs, tests, lockfile, workflows and a prebuilt browser demo if useful. No .git,node_modules,.superpowers,private data.

- [x] Add runnable example with observable request/response timing and knowledge; run after build.
- [x] Write documentation against actual exports, license and CI. Run `npm pack --dry-run`, install packed tarball into fresh temporary consumer and import public API; run focused example.
- [x] Run final `npm run check`, scan tracked content for secrets/private paths, confirm no em dashes in authored prose, commit.
- [x] Controller performs independent whole-branch review and real clean-extract install/build/check/demo smoke, then creates and saves final zip plus checksum.

## Release verification

Verified implementation commit `21cca4009289e0fb48cd45e9df937639258d16df` on 2026-12-12. The final grouped fixes passed independent scoped review with no remaining findings. A fresh source archive installed with `npm ci --ignore-scripts`, passed `npm run check` with 103 tests, ran the round-trip example, and passed real Chromium checks at desktop and 390-pixel widths. The archive includes source, tests, documentation, license, lockfile and GitHub workflow. It excludes installed dependencies, generated build output, Git metadata and private review workspaces. GitHub Actions is configured but has not been run on a hosted repository.

The final documentation-only completion record does not change executable code. The source archive is the delivery artifact; the owner will create and upload the public repository.
