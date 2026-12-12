# Mission Control Frontend Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans with independent implementation and review for the isolated telemetry module. Track work with the checkboxes below.

**Goal:** Deliver a polished, accessible mission-control demo that explains local clocks and causal communication.

**Architecture:** Keep the existing TypeScript/DOM application and `DemoController`. New pure telemetry helpers consume projected `SimulationView` only; a separate SVG renderer draws the schematic. Static layout, style and orchestration remain in the demo.

**Tech stack:** TypeScript, DOM/SVG/CSS, Node.js 24.12+, existing Playwright smoke harness; zero new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-12-mission-control-frontend-design.md`

## Global constraints

- Preserve model behavior, schemas, default daily-life scenario, initial pause and EN/RU support.
- Never reconstruct hidden arrival/completion facts from global simulation state.
- Preserve CSP and safe textContent rendering, no external fonts or asset requests.
- Work on `feat/mission-control-frontend`; no merge or production publish.
- Verification follows the user's risk-scoped policy: focused checks during work, one final checkpoint.

## Review focus

- Local perspective at the exact remote completion boundary must not leak flight markers, counters or ETA.
- Imports with a subset of worlds and long custom names must not expose unavailable planet actions or break layout.
- Keyboard commands must not fire while composing text, using native controls, or viewing the help dialog.
- Rapid playback must not steal focus or overwhelm live announcements.
- Russian text, 320px screens, zoom and reduced motion must remain usable.

## Task 1: Projection-safe telemetry

**Files:** Create `demo/telemetry.ts`, `demo/telemetry-render.ts`, `tests/telemetry.test.ts`.

**Interfaces:** `missionTime(nowUs: bigint): string`; `signalProgress(signal: SimulationView['messages'][number], nowUs: bigint): number | null`; `renderTelemetry(view: SimulationView, language: Language): void`. Renderer targets `network-routes`, `network-signals`, `visible-pending`, `visible-links`, `observer-label`, `perspective-note`, and static buttons with `data-view-world`.

- [x] Write and run meaningful failing tests for projected local signals, progress boundaries, disconnected links, absent worlds, and large bigint elapsed time.
- [x] Implement pure helpers and SVG rendering using only the supplied view; bound displayed markers.
- [x] Run build and focused telemetry tests. Expected: all pass.

## Task 2: Mission control interface

**Files:** Modify `demo/index.html`, `demo/styles.css`, `demo/app.ts`, `demo/render.ts`, `demo/i18n.ts`; extend `scripts/browser-smoke.mjs`.

- [x] Extend browser assertions for scenario shortcuts, map perspective controls, keyboard/help, and 320px/Russian layout; run to confirm new behavior is missing.
- [x] Build the responsive workspace, schematic map, readable cards, scenario guidance, accessible dialog, and existing controls.
- [x] Integrate telemetry, day and signal progress, safe keyboard handling, language preference, and request feedback.
- [x] Run focused typecheck/controller tests and the browser smoke. Expected: no browser errors, no overflow, existing causality and file flows preserved.

## Task 3: Review and delivery

**Files:** Update README screenshots, README EN/RU, CHANGELOG and this plan with evidence.

- [x] Inspect desktop/mobile screenshots and fix concrete visual defects.
- [x] Run final `npm run check` and browser smoke; request independent review.
- [x] Address material findings with focused regression checks.
- Delivery: commit and push this checkpoint, create a reviewable PR, and observe CI status.
- Delivery: update the existing Google Drive concept with the actual branch/PR and verification results.

## Verified checkpoint

- `npm run check`: strict typecheck, build, and **115/115 Node tests passed** (103 existing + 12 telemetry tests).
- Expanded Chromium smoke: passed at 320, 390, 720, 768 and 1440px, including EN/RU, scenario controls, planet focus, causality, blackout, JSON files, literal user text, local language storage, reduced motion and the field guide.
- Independent review found two material UI defects. Both were reproduced before fixes, then their browser regressions passed: Space in a focused scroll list must scroll without starting playback; long imported map names must remain inside the map while retaining their complete accessible name.
- Desktop and Russian mobile screenshots are in `docs/images/`.
- The engine, schemas and dependency manifests are unchanged. Browser execution was verified in Chromium; other browser engines and actual assistive-technology output were not exercised.
- Rulings: keep the existing TS/DOM architecture; use schematic SVG rather than introducing 3D/GPU dependencies; retain the existing request-route selection when switching perspectives.
- Repository delivery is recorded in the PR and the existing Drive concept after this checkpoint receives its commit ID.
