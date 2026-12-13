# Changelog

## Unreleased

## 0.2.1 - 2026-12-13

- Reject snapshots whose pending shift insertion order disagrees with the scenario's deterministic schedule, including custom periods and offsets.
- Reject partially processed simultaneous shifts that contradict the scenario's dispatch order, while retaining valid partial snapshots.
- Stop paused playback from retaining an invisible wall-time target while preserving queued simulation events and bounded event processing.
- Run Chromium smoke checks in a separate CI job for browser-relevant changes, with regression tests for change-scope selection.
- Publish automatically only when a push changes the release version; ordinary package-script changes still verify artifacts without attempting to republish an existing version.

## 0.2.0 - 2026-12-13

- Reworked the browser demo into a responsive mission-control workspace with an interactive schematic network and settlement day progress.
- Added projected flight markers and progress bars, visible-link and pending-signal summaries, and a bigint mission clock.
- Added scenario shortcuts, experiment guidance, contextual empty states and request confirmation.
- Added an accessible field-guide dialog, guarded keyboard shortcuts, and a locally remembered EN/RU preference.
- Extended browser checks for perspective boundaries, keyboard interaction, reduced motion, custom snapshot names and layouts down to 320px.
- Corrected request confirmation so queued requests are described as created rather than already transmitted.
- Added a standalone offline demo ZIP, a compiled npm tarball, a source ZIP, a release manifest and SHA-256 checksums.
- Added release packaging and verification, including an isolated library installation and offline browser checks, before GitHub publication.

## 0.1.0

- Added an event kernel with integer microseconds, stable event ordering and bounded advances.
- Added Earth, Moon and Mars clocks, local shift recurrence, and fixed and orbital signal delays.
- Added settlement requests, queued launches during outages and views of received reports.
- Added validated snapshot restoration and replay of commands between events, including events at the same timestamp.
- Added a browser sandbox with English and Russian controls and JSON import and export.
