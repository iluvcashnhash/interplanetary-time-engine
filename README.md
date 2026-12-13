# Interplanetary Time Engine

**A sandbox for life at light-speed delay.** · [Русская версия](README.ru.md)

`TypeScript` · `Offline browser demo` · `MIT` · `v0.2.0`

A deterministic TypeScript engine for simulating settlement clocks, work shifts and delayed messages on **Earth, the Moon and Mars**. What happens on Mars is not necessarily what Earth knows. Change the observer to see that difference.

[Download v0.2.0](https://github.com/iluvcashnhash/interplanetary-time-engine/releases/tag/v0.2.0) · [Quickstart](docs/quickstart.md) · [API](docs/api.md) · [Model and limits](docs/model.md) · [Examples](https://github.com/iluvcashnhash/interplanetary-time-engine/tree/v0.2.0/examples)

![Mission control with an interactive communication map, elapsed time and Earth, Moon and Mars settlement clocks](docs/images/sandbox.png)

## Download and open

Download `interplanetary-time-engine-0.2.0-demo.zip` from [the v0.2.0 release](https://github.com/iluvcashnhash/interplanetary-time-engine/releases/tag/v0.2.0), extract it and open `index.html` inside the demo folder. It runs offline in a modern browser on Windows, macOS or Linux. No Node.js, npm install or local server is needed.

The same release includes a compiled library `.tgz`, a source ZIP, `SHA256SUMS` and a manifest recording the source commit. The library and source tools require Node.js 24.12.0 or newer.

## Mission control

The browser demo pairs a schematic communication map with local clocks and an event history. Select a planet to inspect its perspective, or return to **Observer** for the complete simulation view. Flight markers and progress bars appear only when the selected perspective knows the relevant timing. A remote request stays unconfirmed until its reply arrives.

Choose one of four experiment cards to get a short explanation and a suggested next action. The **?** field guide walks through a round trip. With focus on the page, **Space** plays or pauses and **N** steps to the next event; shortcuts leave text fields and other controls alone. Opening the guide pauses playback.

The interface supports English and Russian, remembers your language locally, and adapts from phone to desktop. The map is schematic, not a representation of real planetary positions. No external fonts, assets or runtime dependencies are required.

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
| **Sol drift** | Longer Martian days gradually shift the local clock relative to Earth's. |
| **Save, restore and replay** | Share a JSON snapshot and reconstruct the same state from its event log. |

## Tests and example

```sh
npm run check
node dist/examples/round-trip.js
```

The example starts at the synthetic epoch. A request arrives at Mars after **600 s**, work finishes at **720 s**, and Earth learns the result when the reply arrives at **1,320 s**. It also checks that a restored snapshot and a reconstructed replay agree. The source is in `examples/round-trip.ts`.

## Library

The package is named `interplanetary-time-engine`. It exposes ESM and TypeScript declarations with zero runtime dependencies. Download `interplanetary-time-engine-0.2.0.tgz` from [the release](https://github.com/iluvcashnhash/interplanetary-time-engine/releases/tag/v0.2.0), then install it in your project:

```sh
npm install --ignore-scripts /path/to/interplanetary-time-engine-0.2.0.tgz
```

Replace `/path/to` with the download location. The [quickstart](docs/quickstart.md) also covers packing from source and the first API call. Releases are distributed on GitHub; the release workflow does not publish to the npm registry.

Time is stored in integer microseconds. The model uses mean cycles for local clocks and fixed or circular-orbit propagation delays. Its synthetic epoch and lunar civil clock are scenario choices. The engine omits real ephemerides, UTC leap-second conversion, relativistic proper time and physical clock synchronization.

- [Quickstart](docs/quickstart.md)
- [API reference](docs/api.md)
- [Architecture](docs/architecture.md)
- [Time and propagation model](docs/model.md)
- [Snapshots and replays](docs/checkpoints.md)
- [Building and publishing releases](docs/publishing.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
