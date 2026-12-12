import assert from 'node:assert/strict';
import test from 'node:test';
import { EARTH_DAY, SECOND, Simulation, createScenario } from '../src/index.js';
import { missionTime, networkSummary, signalProgress } from '../demo/telemetry.js';

test('mission time keeps whole-second boundaries and carries into days', () => {
  const cases = [
    [0n, '000:00:00:00'],
    [999_999n, '000:00:00:00'],
    [SECOND, '000:00:00:01'],
    [60n * SECOND, '000:00:01:00'],
    [3_600n * SECOND, '000:01:00:00'],
    [EARTH_DAY - 1n, '000:23:59:59'],
    [EARTH_DAY, '001:00:00:00'],
    [1_234n * EARTH_DAY + 45_296n * SECOND, '1234:12:34:56'],
  ] as const;
  for (const [time, expected] of cases) assert.equal(missionTime(time), expected);
});

test('mission time preserves days beyond numeric precision and finite number range', () => {
  assert.equal(
    missionTime(9_007_199_254_740_993n * EARTH_DAY + 3_723n * SECOND + 999_999n),
    '9007199254740993:01:02:03',
  );
  const days = 10n ** 400n;
  assert.equal(missionTime(days * EARTH_DAY + SECOND), `1${'0'.repeat(400)}:00:00:01`);
});

test('signal progress clamps the visible flight window including exact endpoints', () => {
  const signal = new Simulation(createScenario('round-trip')).view().messages[0]!;
  for (const [nowUs, expected] of [
    [-1n, 0], [0n, 0], [150n * SECOND, 0.25], [300n * SECOND, 0.5],
    [600n * SECOND, 1], [601n * SECOND, 1],
  ] as const) assert.equal(signalProgress(signal, nowUs), expected);
});

test('signal progress divides bigint durations without overflowing or losing the launch offset', () => {
  const original = new Simulation(createScenario('round-trip')).view().messages[0]!;
  const launch = 10n ** 400n;
  const duration = 10n ** 350n;
  const signal = { ...original, sentAtUs: launch, arrivalUs: launch + duration };
  assert.equal(signalProgress(signal, launch + duration / 4n), 0.25);
  assert.equal(signalProgress(signal, launch + duration), 1);
});

test('only an inflight signal with both visible timestamps gets progress', () => {
  const signal = new Simulation(createScenario('round-trip')).view().messages[0]!;
  for (const status of ['queued', 'waiting', 'processing', 'delivered', 'answered', 'sent'] as const) {
    assert.equal(signalProgress({ ...signal, status }, 300n * SECOND), null, status);
  }
  assert.equal(signalProgress({ ...signal, sentAtUs: null }, 300n * SECOND), null);
  assert.equal(signalProgress({ ...signal, arrivalUs: null }, 300n * SECOND), null);
});

test('Earth telemetry stays unconfirmed through remote arrival and completion', () => {
  const simulation = new Simulation(createScenario('round-trip'));
  for (const seconds of [0n, 300n, 600n, 720n, 1_319n]) {
    simulation.advanceTo(seconds * SECOND);
    const earth = simulation.view('earth');
    assert.deepEqual(networkSummary(earth), { connectedLinks: 2, visibleLinks: 2, pendingSignals: 1 });
    assert.equal(signalProgress(earth.messages[0]!, earth.nowUs), null);
    assert.equal(earth.messages.length, 1);
  }
  simulation.advanceTo(1_320n * SECOND);
  const earth = simulation.view('earth');
  assert.deepEqual(networkSummary(earth), { connectedLinks: 2, visibleLinks: 2, pendingSignals: 0 });
  assert.deepEqual(earth.messages.map(signal => signalProgress(signal, earth.nowUs)), [null, null]);
});

test('observer summaries count requests during work and the returning signal after completion', () => {
  const simulation = new Simulation(createScenario('round-trip'));
  for (const seconds of [0n, 600n, 720n]) {
    simulation.advanceTo(seconds * SECOND);
    assert.deepEqual(networkSummary(simulation.view()), {
      connectedLinks: 3, visibleLinks: 3, pendingSignals: 1,
    });
  }
  simulation.advanceTo(1_320n * SECOND);
  assert.equal(networkSummary(simulation.view()).pendingSignals, 0);
});

test('waiting requests and unconfirmed one-way messages stay pending in their visible view', () => {
  const waiting = new Simulation();
  waiting.execute({ type: 'send', from: 'earth', to: 'moon', kind: 'request', text: 'Check relay' });
  waiting.advanceTo(1_300_000n);
  assert.equal(waiting.view().messages[0]!.status, 'waiting');
  assert.equal(networkSummary(waiting.view()).pendingSignals, 1);

  const message = new Simulation();
  message.execute({ type: 'send', from: 'earth', to: 'mars', kind: 'message', text: 'Hello' });
  message.advanceTo(600n * SECOND);
  assert.equal(networkSummary(message.view()).pendingSignals, 0);
  assert.equal(networkSummary(message.view('earth')).pendingSignals, 1);
});

test('traffic outside a local projection cannot change its pending count', () => {
  const simulation = new Simulation(createScenario('round-trip'));
  simulation.execute({ type: 'send', from: 'mars', to: 'moon', kind: 'message', text: 'Remote traffic' });
  assert.deepEqual(networkSummary(simulation.view('earth')), {
    connectedLinks: 2, visibleLinks: 2, pendingSignals: 1,
  });
  assert.deepEqual(networkSummary(simulation.view('moon')), {
    connectedLinks: 2, visibleLinks: 2, pendingSignals: 0,
  });
  assert.equal(networkSummary(simulation.view()).pendingSignals, 2);
});

test('a disconnected route keeps existing flights moving while new launches queue', () => {
  const simulation = new Simulation(createScenario('round-trip'));
  simulation.execute({ type: 'link', from: 'earth', to: 'mars', available: false });
  simulation.execute({ type: 'send', from: 'earth', to: 'mars', kind: 'request', text: 'Next request' });
  simulation.advanceTo(300n * SECOND);
  const observer = simulation.view();
  assert.deepEqual(networkSummary(observer), { connectedLinks: 2, visibleLinks: 3, pendingSignals: 2 });
  assert.equal(signalProgress(observer.messages[0]!, observer.nowUs), 0.5);
  assert.equal(signalProgress(observer.messages[1]!, observer.nowUs), null);
  assert.deepEqual(networkSummary(simulation.view('earth')), {
    connectedLinks: 1, visibleLinks: 2, pendingSignals: 2,
  });
});

test('blackout telemetry uses the visible disconnected link and queued request', () => {
  const simulation = new Simulation(createScenario('blackout'));
  assert.deepEqual(networkSummary(simulation.view()), { connectedLinks: 2, visibleLinks: 3, pendingSignals: 1 });
  const earth = simulation.view('earth');
  assert.deepEqual(networkSummary(earth), { connectedLinks: 1, visibleLinks: 2, pendingSignals: 1 });
  assert.equal(signalProgress(earth.messages[0]!, earth.nowUs), null);
});

test('restored subset-world snapshots have no invented links or pending signals', () => {
  const pair = createScenario('round-trip');
  pair.worlds = pair.worlds.filter(world => world.id !== 'moon');
  pair.agents = pair.agents.filter(agent => agent.world !== 'moon');
  const restoredPair = Simulation.fromSnapshot(new Simulation(pair).snapshot());
  assert.deepEqual(networkSummary(restoredPair.view()), { connectedLinks: 1, visibleLinks: 1, pendingSignals: 1 });

  const single = createScenario();
  single.worlds = single.worlds.filter(world => world.id === 'moon');
  single.agents = single.agents.filter(agent => agent.world === 'moon');
  const restoredSingle = Simulation.fromSnapshot(new Simulation(single).snapshot());
  assert.deepEqual(networkSummary(restoredSingle.view('moon')), {
    connectedLinks: 0, visibleLinks: 0, pendingSignals: 0,
  });
});
