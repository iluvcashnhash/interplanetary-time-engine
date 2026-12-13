import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EARTH_DAY, Simulation, createScenario } from '../src/index.js';
import { DemoController, IMPORT_MAX_BYTES } from '../demo/controller.js';
import type { Scheduler } from '../demo/controller.js';

function controlled() {
  let timestamp = 0;
  const pending: (() => void)[] = [];
  const scheduler: Scheduler = {
    now: () => timestamp,
    // A callback that has already entered the host's queue can survive cancellation.
    schedule(callback) {
      pending.push(callback);
      return () => {};
    },
  };
  const controller = new DemoController(scheduler, () => {});
  function at(ms: number) { timestamp = ms; }
  function tick(ms: number) {
    at(ms);
    assert.ok(pending.length > 0, 'a callback should be scheduled');
    pending.shift()!();
  }
  async function restoreReplay(text: string): Promise<boolean> {
    const result = controller.importFile(file(text));
    await Promise.resolve();
    let chunks = 0;
    while (pending.length > 0 && chunks < 500) tick(++chunks);
    assert.equal(pending.length, 0);
    return result;
  }
  return { controller, at, tick, pending, restoreReplay };
}

function file(text: string): Pick<Blob, 'size' | 'text'> {
  return { size: new Blob([text]).size, text: async () => text };
}

test('year jump yields and cannot advance a replacement preset', () => {
  const { controller, tick, pending } = controlled();
  const year = EARTH_DAY * 3_652_425n / 10_000n;
  controller.jump(year);
  tick(0);
  assert.equal(controller.status.activity, 'advancing');
  assert.ok(controller.view().nowUs > 0n);
  assert.ok(controller.view().nowUs < year);
  assert.equal(pending.length, 1);
  controller.reset('blackout');
  tick(1);
  assert.equal(controller.status.activity, 'paused');
  assert.equal(controller.view().nowUs, 0n);
  assert.equal(controller.view().messages[0]?.status, 'queued');
});

test('a long year jump reaches its original absolute target', () => {
  const { controller, tick, pending } = controlled();
  const year = EARTH_DAY * 3_652_425n / 10_000n;
  controller.jump(year);
  let chunks = 0;
  while (pending.length > 0 && chunks < 500) tick(++chunks);
  assert.ok(chunks > 1);
  assert.equal(controller.status.activity, 'paused');
  assert.equal(controller.view().nowUs, year);
  const reference = new Simulation();
  reference.advanceTo(year);
  assert.deepEqual(controller.view(), reference.view());
});

test('fractional elapsed time survives multiple ticks and a pause', () => {
  const { controller, tick } = controlled();
  controller.play();
  tick(0.00075);
  assert.equal(controller.view().nowUs, 0n);
  controller.pause();
  tick(100);
  controller.play();
  tick(100.0005);
  assert.equal(controller.view().nowUs, 1n);
  tick(100.0015);
  assert.equal(controller.view().nowUs, 2n);
});

test('speed changes account for elapsed time at the prior rate', () => {
  const { controller, at, tick } = controlled();
  controller.play();
  tick(5);
  at(7);
  controller.setSpeed(60);
  tick(10);
  assert.equal(controller.view().nowUs, 187_000n);
});

test('import validates before swapping and guards file reads with a size cap', async () => {
  const { controller } = controlled();
  controller.nextEvent();
  const before = controller.view();
  assert.equal(await controller.importFile(file('{invalid')), false);
  assert.deepEqual(controller.view(), before);
  assert.equal(controller.status.issue?.code, 'importFailed');
  let read = false;
  assert.equal(await controller.importFile({
    size: IMPORT_MAX_BYTES + 1,
    text: async () => { read = true; return '{}'; },
  }), false);
  assert.equal(read, false);
  assert.equal(controller.status.issue?.code, 'importTooLarge');
  assert.deepEqual(controller.view(), before);
  assert.equal(await controller.importFile(file('{"schema":"ite.unknown"}')), false);
  assert.equal(controller.status.issue?.code, 'unsupportedSchema');
  assert.deepEqual(controller.view(), before);
});

test('valid imports supersede scheduled advances and stale asynchronous reads', async () => {
  const { controller, tick, restoreReplay } = controlled();
  const source = new Simulation(createScenario('round-trip'));
  source.advanceTo(60_000_000n);
  controller.jump(EARTH_DAY * 365n);
  tick(0);
  let finishRead!: (text: string) => void;
  const old = controller.importFile({
    size: 1,
    text: () => new Promise(resolve => { finishRead = resolve; }),
  });
  assert.equal(await restoreReplay(JSON.stringify(source.exportReplay())), true);
  finishRead(JSON.stringify(new Simulation().snapshot()));
  assert.equal(await old, false);
  assert.deepEqual(controller.view(), source.view());
  assert.equal(controller.status.preset, 'round-trip');
  controller.reset();
  assert.deepEqual(controller.view(), new Simulation(createScenario('round-trip')).view());
});

test('exports preserve their selected schema and apply the UTF-8 import budget', async () => {
  const { controller, restoreReplay } = controlled();
  // The user command and its live message each contain 3 MB in UTF-8.
  controller.execute({
    type: 'send', kind: 'request', from: 'earth', to: 'mars',
    text: '界'.repeat(1_000_000),
  });
  assert.equal(controller.exportFile('snapshot'), null);
  assert.equal(controller.status.issue?.code, 'snapshotTooLarge');
  const replayFile = controller.exportFile('replay');
  assert.ok(replayFile);
  assert.equal(JSON.parse(replayFile.text).schema, 'ite.replay.v1');
  assert.ok(file(replayFile.text).size <= IMPORT_MAX_BYTES);
  const before = controller.view();
  assert.equal(await restoreReplay(replayFile.text), true);
  assert.deepEqual(controller.view(), before);
});

test('replay exports also enforce the default event budget', async () => {
  const { controller } = controlled();
  const source = new Simulation();
  for (let i = 1; i <= 20; ++i) {
    source.advanceTo(365n * BigInt(i) * EARTH_DAY);
  }
  assert.ok(source.exportReplay().ordinal > 100_000);
  assert.equal(await controller.importFile(file(JSON.stringify(source.snapshot()))), true);
  assert.equal(controller.exportFile('replay'), null);
  assert.equal(controller.status.issue?.code, 'replayBudget');
  assert.ok(controller.exportFile('snapshot'));
});

test('pause applies the elapsed time before the next scheduled update', () => {
  const { controller, at, tick } = controlled();
  controller.play();
  tick(2);
  at(9);
  controller.pause();
  assert.equal(controller.view().nowUs, 9_000n);
  tick(20);
  assert.equal(controller.view().nowUs, 9_000n);
});

test('pause discards hidden wall-time catch-up after exhausting its event budget', () => {
  const { controller, at } = controlled();
  controller.setSpeed(3600);
  controller.play();
  at(600_000);
  controller.pause();
  const pausedUs = controller.view().nowUs;
  assert.ok(pausedUs > 0n && pausedUs < 25n * EARTH_DAY, 'Pause remains bounded');
  assert.equal(controller.status.activity, 'paused');
  controller.setSpeed(1);
  controller.play();
  controller.pause();
  assert.equal(controller.view().nowUs, pausedUs, 'Zero elapsed time must not resume days of catch-up');
});

test('paused original and restored controllers resume the same pending events', async () => {
  const original = controlled();
  original.controller.setSpeed(3600);
  original.controller.play();
  original.at(600_000);
  original.controller.pause();
  const pausedUs = original.controller.view().nowUs;
  const saved = original.controller.exportFile('snapshot')!;
  const reference = Simulation.fromSnapshot(saved.text);
  const restored = controlled();
  restored.at(600_000);
  assert.equal(await restored.controller.importFile(file(saved.text)), true);
  assert.deepEqual(restored.controller.view(), original.controller.view());

  for (const { controller } of [original, restored]) {
    controller.setSpeed(1);
    controller.play();
    controller.pause();
  }
  assert.deepEqual(original.controller.view(), restored.controller.view());

  for (const { controller, at } of [original, restored]) {
    controller.play();
    at(600_050);
    controller.pause();
    assert.equal(controller.view().nowUs, pausedUs + 50_000n);
  }
  reference.advanceTo(pausedUs + 50_000n);
  assert.deepEqual(original.controller.view(), reference.view());
  assert.deepEqual(restored.controller.view(), reference.view());
});

test('restart keeps the validated configuration of an imported scenario', async () => {
  const { controller } = controlled();
  const scenario = createScenario();
  scenario.worlds = scenario.worlds.filter(world => world.id === 'moon');
  scenario.agents = scenario.agents.filter(agent => agent.world === 'moon');
  const source = new Simulation(scenario);
  source.advanceTo(EARTH_DAY);
  assert.equal(await controller.importFile(file(JSON.stringify(source.snapshot()))), true);
  assert.deepEqual(controller.view('moon'), source.view('moon'));
  assert.equal(controller.view('mars').perspective, 'observer');
  controller.reset();
  assert.deepEqual(controller.view(), new Simulation(scenario).view());
});

test('preset changes can cancel reconstruction after a replay chunk has run', async () => {
  const { controller, tick, pending } = controlled();
  controller.nextEvent();
  const before = controller.view();
  const source = new Simulation(createScenario('round-trip'));
  source.advanceTo(365n * EARTH_DAY);

  const restoring = controller.importFile(file(JSON.stringify(source.exportReplay())));
  await Promise.resolve();
  assert.equal(pending.length, 1, 'replay should schedule reconstruction');
  tick(1);
  assert.equal(controller.status.activity, 'importing');
  assert.deepEqual(controller.view(), before);
  assert.equal(pending.length, 1, 'reconstruction must yield with more work pending');

  controller.reset('blackout');
  assert.equal(await restoring, false);
  tick(2);
  assert.deepEqual(controller.view(), new Simulation(createScenario('blackout')).view());
  assert.equal(controller.status.issue, null);
});

test('a superseding snapshot wins even after a replay completes its last chunk', async () => {
  const { controller, tick } = controlled();
  const source = new Simulation(createScenario('round-trip'));
  source.advanceTo(EARTH_DAY);
  const restoring = controller.importFile(file(JSON.stringify(source.exportReplay())));
  await Promise.resolve();
  tick(1);
  const replacement = new Simulation(createScenario('blackout'));
  const imported = controller.importFile(file(JSON.stringify(replacement.snapshot())));
  assert.equal(await restoring, false);
  assert.equal(await imported, true);
  assert.deepEqual(controller.view(), replacement.view());
});

test('replay preflight and reconstruction errors preserve the existing simulation', async () => {
  const { controller, restoreReplay } = controlled();
  controller.nextEvent();
  const before = controller.view();
  const source = new Simulation(createScenario('round-trip'));
  source.advanceTo(365n * EARTH_DAY);
  const journal = source.exportReplay();

  assert.equal(await restoreReplay(JSON.stringify({ ...journal, ordinal: 100_001 })), false);
  assert.match(controller.status.issue?.detail ?? '', /replay budget/);
  assert.deepEqual(controller.view(), before);

  assert.equal(await restoreReplay(JSON.stringify({ ...journal, ordinal: journal.ordinal + 1 })), false);
  assert.match(controller.status.issue?.detail ?? '', /replay event ordinal or time/);
  assert.deepEqual(controller.view(), before);
});

test('reset cancels a replay still applying the initial commands', async () => {
  const { controller, tick, pending } = controlled();
  controller.nextEvent();
  const before = controller.view();
  const scenario = createScenario('round-trip');
  for (let index = 0; index < 1_024; index++) {
    scenario.initialCommands.push({ type: 'mode', mode: 'orbital' });
  }
  const journal = new Simulation(scenario).exportReplay();
  assert.equal(journal.ordinal, 0);
  assert.equal(journal.commands.length, 0);

  const restoring = controller.importFile(file(JSON.stringify(journal)));
  await Promise.resolve();
  tick(1);
  assert.equal(pending.length, 1, 'initial commands must leave work for another chunk');
  assert.deepEqual(controller.view(), before);

  controller.reset();
  assert.equal(await restoring, false);
  tick(2);
  assert.deepEqual(controller.view(), new Simulation().view());
});
