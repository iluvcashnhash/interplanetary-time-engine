# Interplanetary Time Engine v0.1

## Goal

Build an open-source time engine and interactive sandbox for simulated life on Earth, the Moon and Mars. Deliver a portable source archive that the owner can upload to GitHub. No account access or publication is required for this delivery.

## Binding requirements

- TypeScript ESM with strict types, Node.js >=24.12, zero runtime dependencies.
- Internal timestamps and durations are signed bigint microseconds on a synthetic simulation coordinate axis. Precision of storage is not a claim about physical accuracy.
- Stable deterministic event ordering by time, priority, insertion sequence; monotonic advancement; explicit processing budgets; snapshots retain counters and pending events.
- Scenario epoch label is 2026-12-12T00:00:00.000Z. It is a display anchor, not a real ephemeris or UTC/TAI conversion.
- Earth and lunar civil days are 86,400 physical seconds. Mean Mars sol is 88,775.244 physical seconds, divided into 24 local clock hours. Moon solar cycle is 29.53059 Earth days. Mars seasonal year is 686.9725 Earth days. Earth seasonal year is 365.2425 Earth days. These are constant educational mean cycles.
- Mars default longitude is 137.4 degrees east; Earth and Moon default longitude is zero. Mean-solar time respects longitude. Lunar civil time remains independent of solar phase.
- Physical duration and local-clock recurrence are different API concepts. Next 09:00 is computed against an absolute local-day index, with no repeated floating point drift.
- Communication takes positive time. Provide configurable fixed one-way delays and a clearly labeled circular coplanar orbit distance/c approximation sampled at send time. No real ephemerides, moving-receiver light-time solution or relativity is claimed.
- Facts in the simulated world and a settlement's knowledge of remote facts are separate. Remote knowledge changes only upon message delivery and retains source time and receipt time.
- Three roles per settlement (operator, engineer, researcher), local duty 09:00-17:00. Requests need two physical minutes of work; a request received off-duty waits until the next duty period. Crossing end of duty defers work to the next shift. Pending work never replies early.
- Link outages block launches; in-flight messages continue. Queued messages launch on reconnection. Explain this boundary.
- Deterministic checkpoint restore and command replay. JSON times are decimal strings. Validate imported data before constructing or replacing live state. Reject unknown schemas, invalid numbers, oversized or inconsistent data.
- Import limit 5 MiB; <=100 worlds, <=10,000 pending messages, <=100,000 queued events. Retain at most 2,000 completed messages and 2,000 log entries with lifetime counters. Commands are capped at 10,000 and rejected rather than silently truncated.
- Browser demo runs without a CDN. It starts paused and supports play/pause, speed, next event, day/year jumps, reset, JSON export/import, scenarios, perspectives, requests and link outages.
- Browser mutations use safe DOM text operations. Import errors preserve the existing simulation. Long advances yield and can be cancelled by reset/import/preset changes.
- Deliver MIT license, English and Russian READMEs, runnable example, API/model/checkpoint docs, CI and archive upload instructions. Do not include credentials, private workspace context, node_modules, .git or session review artifacts in the source archive.

## Scientific sources

- NASA Mars24 technical notes: https://www.giss.nasa.gov/tools/mars24/help/notes.html
- NASA Mars24 algorithms: https://www.giss.nasa.gov/tools/mars24/help/algorithm.html
- NASA Moon questions: https://science.nasa.gov/moon/top-moon-questions/
- NASA Mars Relay Network: https://science.nasa.gov/mars/mars-relay-network/
- BIPM time scale distinctions: https://www.bipm.org/documents/d/guest/faq-moon-time
- IETF RFC 9171 (transport context): https://datatracker.ietf.org/doc/html/rfc9171

## Acceptance

Replaying the same commands, advancing in chunks and restoring a checkpoint give equivalent states. A full simulated Earth year is practical. A remote observer never learns a fact before its signal arrives. Mars local schedules drift relative to Earth clocks. Tests cover invalid public inputs and checkpoints, and a real browser smoke test covers desktop and mobile workflows. A clean archive installs, builds and runs using its documented commands.
