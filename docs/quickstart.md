# Quickstart

## Open the standalone demo

Download `interplanetary-time-engine-0.2.0-demo.zip` from [the v0.2.0 release](https://github.com/iluvcashnhash/interplanetary-time-engine/releases/tag/v0.2.0). Extract it and open `index.html` inside the demo folder in a modern browser. The demo works offline without Node.js, npm or a local server. A bilingual `START-HERE.md` is included.

## Follow a round trip

The sandbox starts paused. These steps work in both the standalone demo and the source build.

1. Choose **Round trip** to create a request from Earth to Mars.
2. Select **Observer** and press **Next event** twice. At 600 s, Mars receives the request. At 720 s, Mars finishes the work and sends its response.
3. Switch to **Earth**. The request is still unconfirmed and Earth has no report from Mars.
4. Press **Next event** again. At 1,320 s, Earth receives the response and shows the Mars report. The report was observed at 720 s and is already 600 s old when Earth sees it.

Switch to **Earth–Mars blackout** and reconnect the link to see a queued request launch.

## Run from source

Use Node.js 24.12.0 or newer. Clone the repository or extract `interplanetary-time-engine-0.2.0-source.zip` from the release. Open a terminal in the folder containing `package.json`.

```sh
npm ci --ignore-scripts
npm run demo
```

Open [http://localhost:4173/](http://localhost:4173/). This command builds the project and starts the local development server.

## Run the TypeScript example

```sh
npm run build
node dist/examples/round-trip.js
```

The source example is `examples/round-trip.ts`. Its assertions cover delivery, work, knowledge, snapshot restore and replay.

## Install a local package

Use Node.js 24.12.0 or newer. Download `interplanetary-time-engine-0.2.0.tgz` from [the release](https://github.com/iluvcashnhash/interplanetary-time-engine/releases/tag/v0.2.0). It includes the built ESM entry point, TypeScript declarations, documentation and license. The library has no runtime dependencies.

In a different folder, initialize a package if needed and install the tarball. Replace the example path with the actual path to your file.

```sh
npm init -y
npm install --ignore-scripts /path/to/interplanetary-time-engine-0.2.0.tgz
```

Save this as `round-trip.mjs` and run `node round-trip.mjs`.

```js
import { SECOND, Simulation, createScenario } from 'interplanetary-time-engine';

const sim = new Simulation(createScenario('round-trip'));
sim.advanceTo(1_320n * SECOND);
const earth = sim.view('earth').worlds.find(world => world.profile.id === 'earth');
console.log(earth.knowledge[0].facts.completedRequests); // 1
```

Use `npm run check` from the source folder for type checking, build and tests. See the [API reference](api.md) for the simulation methods and lower-level clocks and event queue.

### Build your own library tarball

From the source folder, build before packing so the compiled entry point and declarations exist:

```sh
npm run build
npm pack --ignore-scripts --pack-destination ..
```

This writes `interplanetary-time-engine-0.2.0.tgz` one directory above the source folder. The source archive contains the browser demo and test suite; the library tarball contains the compiled library. See [Building and publishing releases](publishing.md) to build and verify all release assets.
