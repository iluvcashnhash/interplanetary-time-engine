# Quickstart

Use Node.js 24.12.0 or newer. Open a terminal in the source checkout or extract the source archive and enter the folder containing `package.json`.

```sh
npm ci --ignore-scripts
npm run demo
```

Open [http://localhost:4173/](http://localhost:4173/). The sandbox starts paused and is served locally.

1. Choose **Round trip** to create a request from Earth to Mars.
2. Select **Observer** and press **Next event** twice. At 600 s, Mars receives the request. At 720 s, Mars finishes the work and sends its response.
3. Switch to **Earth**. The request is still unconfirmed and Earth has no report from Mars.
4. Press **Next event** again. At 1,320 s, Earth receives the response and shows the Mars report. The report was observed at 720 s and is already 600 s old when Earth sees it.

Switch to **Earth–Mars blackout** and reconnect the link to see a queued request launch.

## Run the TypeScript example

```sh
npm run build
node dist/examples/round-trip.js
```

The source example is `examples/round-trip.ts`. Its assertions cover delivery, work, knowledge, snapshot restore and replay.

## Install a local package

From the source folder, build and pack the library.

```sh
npm run build
npm pack --ignore-scripts --pack-destination ..
```

The pack command places `interplanetary-time-engine-0.1.0.tgz` one directory above the source folder. The tarball includes the built ESM entry point, declarations, documentation and license. Use the source archive to build the browser sandbox and run the full test suite.

In a different folder, initialize a package if needed and install the tarball. Replace the example path with the actual path to your file.

```sh
npm init -y
npm install --ignore-scripts /path/to/interplanetary-time-engine-0.1.0.tgz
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
