# API reference

Import the library from the ESM package entry point, `interplanetary-time-engine`. Node.js 24.12.0 or newer is supported. TypeScript declarations are included. The source entry point is `src/index.ts`.

## Scenarios and simulation

`createScenario(preset = 'daily-life'): Scenario` returns independent scenario data. A scenario contains `model`, `epoch`, `preset`, `worlds`, `agents`, `links` and `initialCommands`. The supported model and epoch labels are `educational-v1` and `2026-12-12T00:00:00.000Z`. A scenario can select a subset of the three world IDs, `earth`, `moon` and `mars`, with one operator, engineer and researcher per included world. Each world starts with its links available. Initial commands run in order at time zero and can change those links.

| Preset | Initial setup |
| --- | --- |
| `daily-life` | Fixed delays and no initial messages |
| `round-trip` | Fixed delays and a request from Earth to Mars |
| `blackout` | Earth and Mars start disconnected with a queued request from Earth |
| `sol-drift` | Orbital propagation and no initial messages |

| Method or property | Behavior |
| --- | --- |
| `new Simulation(scenario = createScenario())` | Validates and detaches the scenario, then applies its initial commands. |
| `Simulation.initializeSteps(scenario)` | Returns a `Generator<void, Simulation, void>` for incremental initialization. The first step validates and detaches the scenario. Each initial command takes one yielded step. The final return value is the complete simulation. |
| `sim.nowUs` | Read-only absolute simulation time in microseconds, initially `0n`. |
| `sim.advanceTo(targetUs, { maxEvents }?)` | Advances toward the absolute target and returns `{ processed, reachedTarget }`. The default limit is 100,000 events per call. If `reachedTarget` is false, call again with the same target. A zero budget advances only when no events are due through the target. |
| `sim.nextEvent()` | Processes one event. Returns false if the queue is empty. |
| `sim.execute(command)` | Applies an external command at the current time and appends it to the journal. Input is validated and detached before application. |
| `sim.view(perspective = 'observer')` | Returns a detached projection for the observer or a world in the scenario. |
| `sim.snapshot()` | Returns the JSON-compatible `Snapshot` with schema `ite.snapshot.v1`. |
| `Simulation.fromSnapshot(input)` | Validates and directly restores snapshot text or a snapshot object. |
| `sim.exportReplay()` | Returns the JSON-compatible `Replay` with schema `ite.replay.v1`. |
| `replay(input, { maxEvents }?)` | Validates and synchronously reconstructs replay text or a replay object. |
| `replayChunks(input, { maxEvents, chunkSize }?)` | Returns a `Generator<void, Simulation, void>` that validates on the first step and yields between batches. Each batch runs at most `chunkSize` combined initial commands, external commands and event dispatches. The default is 1,024. A positive safe integer sets the chunk size. Only completion returns a simulation. |

The default total replay budget is `DEFAULT_REPLAY_EVENT_BUDGET` (100,000 processed events). A caller can supply a nonnegative safe integer to override it in either replay function. The generator leaves scheduling to the caller. Its first step includes synchronous parsing and validation.

### Commands

```ts
sim.execute({ type: 'send', from: 'earth', to: 'mars', kind: 'request', text: 'Report station status' });
sim.execute({ type: 'link', from: 'earth', to: 'mars', available: false });
sim.execute({ type: 'mode', mode: 'orbital' });
```

- `send` accepts `kind: 'message' | 'request'`, nonblank text and two distinct worlds included in the scenario.
- `link` sets the availability of a route in both directions. Reconnection launches queued messages on that route in creation order.
- `mode` accepts `fixed` or `orbital` and applies to future launches. Returning to fixed mode restores any fixed delays configured by the initial scenario.

### Views

`SimulationView` contains `nowUs`, `perspective`, `mode`, `worlds`, `links`, `messages`, `logs` and `counters`. Each world contains its profile, local time, facts, agents and latest knowledge. Facts contain duty, completed request count and revision. A report carries the source world, observed facts, observation time, receipt time and age since observation.

For a settlement view, use its own world's `knowledge` to look up remote facts. Remote world rows expose the local clocks with `facts: null` and empty agent and knowledge arrays. The observer sees all facts, routes and counters. Settlements see their incident routes, own logs and visible traffic. Their outgoing traffic stays unconfirmed until an applicable response is received, and their `counters` value is null. Links in the view report a delay sampled at the current time. In-flight messages retain the arrival schedule computed when they launched.

## Time, clocks and propagation

| Export | Behavior |
| --- | --- |
| `SimTime`, `Duration` | Signed `bigint` microseconds on the simulation axis. The settlement simulation starts at zero and advances monotonically. Lower-level clock and kernel APIs also accept negative times. |
| `SECOND`, `EARTH_DAY`, `MARS_SOL` | `1_000_000n`, `86_400_000_000n` and `88_775_244_000n` respectively. |
| `seconds(value)` | Converts finite numeric seconds with one rounding step. Rejects an unsafe integer microsecond result. |
| `toSeconds(value)` | Converts to number seconds if the microseconds fit the safe integer range and survive a round trip through `seconds`. |
| `floorDiv(value, divisor)`, `mod(value, divisor)` | Floor division and its corresponding signed remainder for a nonzero divisor. |
| `DEFAULT_WORLDS`, `validateWorldProfile(input)` | Frozen default profiles and the validator for a `WorldProfile`. |
| `localTime(timeUs, world)` | Returns bigint `dayIndex` and `seasonYear`, numbers `hour`, `minute` and `second`, and `dayFraction`, `solarPhase` and `seasonFraction` in [0, 1). |
| `nextLocalOccurrence(afterUs, world, minuteOfDay, atOrAfter = false)` | Finds a local minute boundary on the absolute axis. `minuteOfDay` is an integer from 0 to 1,439. The result is strictly after `afterUs` unless inclusion is requested and `afterUs` is the boundary tick. |
| `signalDelayUs(fromId, toId, timeUs, config)`, `validateLinkConfig(input)` | Computes a one-way delay and validates a `LinkConfig`. Same-world delays are zero for known IDs. Fixed overrides use positive bigint microseconds and sorted keys `earth:mars`, `earth:moon` or `mars:moon`. |

See the [model](model.md) for the default cycles and conventions.

## Event primitives

`EventQueue` schedules detached JSON payloads with `schedule(timeUs, type, payload, priority = 0)`. It exposes `size`, `peek()`, `pop()`, `snapshot()` and `EventQueue.restore(snapshot)`. Events carry `id`, `timeUs`, `priority`, `sequence`, `type` and `payload`. Events at the same time dispatch in ascending priority and then in insertion order. Queue snapshots store events in dispatch order and the next sequence counter. Their in-memory timestamps are bigint.

`new SimulationKernel(nowUs = 0n)` adds monotonic time, rejects scheduling in the past, and exposes `nowUs` and a read-only `queue` view. Use `schedule(timeUs, type, payload, priority?)`, `advanceTo(targetUs, handler, options?)`, `nextEvent(handler)` and `SimulationKernel.restore(nowUs, snapshot)`. A handler runs synchronously. If it throws, its event has already been consumed and time remains at that event. Subsequent events stay queued. A handler may schedule new events at the current time or later. Nested dispatch is rejected.

`cloneJson(input)` validates and detaches a `JsonValue`. It accepts finite JSON primitives, dense arrays and plain records, including records with a null prototype. It rejects cycles, accessors, sparse arrays and excessive nesting.
