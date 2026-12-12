# Interplanetary Time Engine

**A sandbox for life at light-speed delay.** · [Русская версия](README.ru.md)

`TypeScript` · `Node.js 24+` · `MIT` · `v0.1.0`

A deterministic TypeScript engine for simulating settlement clocks, work shifts and delayed messages on **Earth, the Moon and Mars**. What happens on Mars is not necessarily what Earth knows. Change the observer to see that difference.

[Quickstart](docs/quickstart.md) · [API](docs/api.md) · [Model and limits](docs/model.md) · [Examples](examples)

![Browser sandbox showing the Earth, Moon and Mars settlement clocks, signal links and controls](docs/images/sandbox.png)

## Run from source

Use Node.js 24.12.0 or newer.

```sh
git clone https://github.com/iluvcashnhash/interplanetary-time-engine.git
cd interplanetary-time-engine
npm ci --ignore-scripts
npm run demo
```

Open [http://localhost:4173/](http://localhost:4173/). The sandbox starts paused. Choose **Round trip** and use **Next event** twice in the **Observer** view to see the request arrive and the response launch. Switch to **Earth** to see the outgoing request still unconfirmed, then advance one more event to receive the reply. Use **Earth–Mars blackout** to see how a disconnected link holds a request until it reconnects. The sandbox supports English and Russian and can import and export JSON simulation files.

## What to try

| Scenario | What it demonstrates |
| --- | --- |
| **Round trip** | Requests, work and replies unfold as separate events. |
| **Earth–Mars blackout** | Messages wait for the link to reconnect. |
| **Save, restore and replay** | Share a JSON snapshot and reconstruct the same state from its event log. |

## Tests and example

```sh
npm run check
node dist/examples/round-trip.js
```

The example starts at the synthetic epoch. A request arrives at Mars after **600 s**, work finishes at **720 s**, and Earth learns the result when the reply arrives at **1,320 s**. It also checks that a restored snapshot and a reconstructed replay agree. The source is in `examples/round-trip.ts`.

## Library

The package is named `interplanetary-time-engine`. It exposes ESM and TypeScript declarations with zero runtime dependencies. Build and pack it from source to install it in a separate project. The [quickstart](docs/quickstart.md) walks through that setup and the first API call.

Time is stored in integer microseconds. The model uses mean cycles for local clocks and fixed or circular-orbit propagation delays. Its synthetic epoch and lunar civil clock are scenario choices. The engine omits real ephemerides, UTC leap-second conversion, relativistic proper time and physical clock synchronization.

- [Quickstart](docs/quickstart.md)
- [API reference](docs/api.md)
- [Architecture](docs/architecture.md)
- [Time and propagation model](docs/model.md)
- [Snapshots and replays](docs/checkpoints.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
