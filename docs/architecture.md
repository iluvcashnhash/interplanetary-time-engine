# Architecture

The engine separates its event timeline, world state and the information shown to a viewer.

| Layer | Responsibility |
| --- | --- |
| `time.ts`, `worlds.ts`, `recurrence.ts`, `links.ts` | Units, clock projections, local minute recurrence and signal propagation |
| `events.ts`, `kernel.ts` | Stable heap, monotonic clock and budgeted event dispatch |
| `scenario.ts`, `simulation.ts` | Scenarios, commands, duty, messages and settlement state transitions |
| `projection.ts` | Observer and settlement views |
| `validation.ts`, `snapshot.ts`, `launch-validation.ts`, `replay.ts` | Bounded file decoding, checkpoint consistency and deterministic reconstruction |
| `demo/controller.ts`, browser UI | Wall-time playback and user input outside the engine, incremental advances and rendering |

## Timeline

Events dispatch by ascending absolute time, priority and insertion sequence. At equal times, work completions run before shift changes, and shift changes run before arrivals. Two events of the same kind at the same time run in the order scheduled. The sequence counter survives checkpoint restore.

External commands run at the current time, between dispatched events. Because several events can share a timestamp, the command journal stores the number of events already processed as well as the time. This allows a replay to put a command between the same two tied events.

## Requests and knowledge

The default settlement shift is 09:00 inclusive through 17:00 exclusive by its local clock. A request needs 120 physical seconds of work in one shift. Work may finish at 17:00. A request waits for the next opening when it arrives off duty or too late for the full duration. Jobs can run concurrently within one settlement. Each completed request produces one response, which travels over the link.

A link outage holds new launches and leaves messages already in flight on their schedules. Reopening the route flushes its queued messages in creation order. Propagation mode at launch sets the delay.

A message records the sender's facts at creation. The receiver learns those facts at delivery, with separate observation and receipt timestamps. It retains the latest report from each source, ordered by observation time and then by revision. Shift changes also send status reports. A settlement view reveals its own facts and received reports, while the observer sees all current facts and all visible stages of delivery. The browser renders a selected settlement's remote data from its knowledge records.

## Browser scheduling

The simulation runs without a clock supplied by the host. The browser converts elapsed wall time into target times at the selected speed. While playing, it advances in bounded chunks, yielding between them and retaining any target it has not yet reached. Pause, reset, scenario changes and imports invalidate scheduled advances.

Pause accounts for elapsed wall time in one bounded batch of at most 128 events, then cancels any remaining wall-time catch-up. The displayed simulation time becomes the next playback starting point. Pending engine events remain queued; resuming does not secretly jump toward a target left over from a suspended tab. A day or year jump keeps its fixed target until completion or explicit cancellation.

During replay import, the browser also yields between reconstruction chunks. It installs a completed import only if the import is still current. The previous simulation remains available if file reading or validation fails.

[Snapshots and replays](checkpoints.md) describes the two file formats and their limits.
