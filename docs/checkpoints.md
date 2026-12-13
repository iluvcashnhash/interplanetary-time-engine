# Snapshots and replays

Both formats are plain JSON. Encode an API export with `JSON.stringify` and pass the original text to the corresponding importer. Times and durations use canonical decimal strings in microseconds. Event ordinals, sequences and counters use JSON numbers.

| Format | Contains | Restore method |
| --- | --- | --- |
| `ite.snapshot.v1` | Scenario, external command journal, current time and event ordinal, settlement facts and knowledge, links, messages, retained logs and counters, and the pending event queue with its sequence counter | `Simulation.fromSnapshot(input)` validates the structure and causal consistency of the retained data and directly restores state. Cost depends on the checkpoint data. The replay event budget does not apply. |
| `ite.replay.v1` | Initial scenario, external command journal, final time and event ordinal | `replay(input, options?)` rebuilds state from time zero. `replayChunks(input, options?)` allows yielding between batches of reconstruction work. |

Both importers construct a new simulation. Replace the current instance only after a successful return. For cooperative replay, replace it only when the generator has finished and the requested import is still current.

```ts
const snapshotText = JSON.stringify(sim.snapshot());
const restored = Simulation.fromSnapshot(snapshotText);

const replayText = JSON.stringify(sim.exportReplay());
const reconstructed = replay(replayText);
```

### Journal boundaries

An external command stores `{ timeUs, ordinal, command }`. Its ordinal is the count of previously processed events. If a command ran after the first of three events at the same instant, replay processes the first event, executes the command and leaves the others pending at that boundary. The endpoint applies the same rule to reconstruct states captured during a partial advance. Initial commands run at time zero and are stored in the scenario.

Checkpoint message provenance uses `origin.commandIndex` or `origin.eventOrdinal`. A command index is zero-based across the initial commands followed by the external journal. An event ordinal is the one-based index of the automatic event that created the message. Validation uses provenance to check launch order even when a link or propagation mode changed midway through a set of simultaneous events.

Pending shift insertion order is checked against the world's processed shifts and calendar. Initial shifts retain their reserved sequence positions. Later shifts follow the order in which their predecessor shifts dispatched, including ties across different day lengths. This check uses a bounded number of recurrence calculations and does not replay elapsed history.

### Limits and retention

| Limit | Scope |
| --- | --- |
| 5 MiB | UTF-8 import text limit. Object imports are measured as expanded JSON. |
| 256 characters | Each encoded decimal time or duration, including any sign. `snapshot()` and `exportReplay()` throw a `RangeError` if any value they encode exceeds this limit. |
| 100 world records | Input validation ceiling. The current scenario model supports at most the three unique IDs `earth`, `moon` and `mars`. |
| 10,000 pending messages | Includes queued, in-flight and active requests. New external sends are rejected at capacity. An automatic status broadcast may be skipped, with a log entry and a drop counter. |
| 100,000 queued events | Limit on the pending queue in an imported snapshot. |
| 10,000 initial commands and 10,000 external commands | Separate ceilings. A new external command at the limit throws. |
| 2,000 completed messages and 2,000 log entries | Most recent entries retained in each history. Lifetime counters survive retention. A retained response may refer to an evicted request. |
| 100,000 processed events | Default total budget for replay. The API accepts an explicit `maxEvents` override. The sandbox uses the default. |

Snapshots are administrative exports with access to all retained state, regardless of the selected settlement perspective. Consistency checks cover retained state and references. An imported snapshot provides no authentication of earlier history.

The decimal limit applies only to the wire format. In-memory arithmetic remains exact. A computed arrival time can exceed the limit even when its launch time and delay both fit. In that case a replay can still succeed because it stores the inputs and recomputes arrival times.

The API returns export objects that can exceed the import size or replay budget. The sandbox checks the actual compact UTF-8 byte size before downloading either file and checks the event budget for replays. If a snapshot is too large, try a replay when its size and event count allow it. If a replay exceeds its event budget, try a snapshot. If both exceed their limits, use a smaller scenario or shorter run.
