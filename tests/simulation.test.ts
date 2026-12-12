import assert from 'node:assert/strict';
import test from 'node:test';
import { EARTH_DAY, SECOND, Simulation, createScenario } from '../src/index.js';
import type { Command } from '../src/index.js';

const hour = 3_600n * SECOND;
const request = { type: 'send', from: 'earth', to: 'mars', kind: 'request', text: 'Status?' } as const;
const outage = { type: 'link', from: 'mars', to: 'earth', available: false } as const;

test('presets are independent, with local initial duty and valid shifts', () => {
  for (const name of ['daily-life', 'round-trip', 'blackout', 'sol-drift'] as const) {
    const scenario = createScenario(name);
    const view = new Simulation(scenario).view();
    assert.deepEqual(view.worlds.map(w => w.agents.length), [3, 3, 3]);
    assert.deepEqual(view.worlds.map(w => w.facts?.onDuty), [false, false, true]);
    scenario.worlds.pop();
    assert.equal(createScenario(name).worlds.length, 3);
  }
  const broken = createScenario();
  broken.worlds[0] = { ...broken.worlds[0]!, dayLengthUs: 359n * SECOND };
  assert.throws(() => new Simulation(broken), /shift/i);
});

test('observers see progress while senders wait for the response', () => {
  const sim = new Simulation(createScenario());
  sim.execute(request);
  const before = sim.view('earth');
  sim.advanceTo(600n * SECOND - 1n);
  assert.equal(sim.view('mars').messages.length, 0);
  assert.equal(sim.view('mars').worlds[2]!.knowledge.length, 0);
  sim.nextEvent();
  assert.equal(sim.view().messages[0]!.status, 'processing');
  assert.deepEqual(sim.view('mars').worlds[2]!.knowledge.map(k =>
    [k.from, k.observedAtUs, k.receivedAtUs, k.ageUs]), [['earth', 0n, 600n * SECOND, 600n * SECOND]]);
  sim.advanceTo(720n * SECOND);
  assert.equal(sim.view().worlds[2]!.facts!.completedRequests, 1);
  const earth = sim.view('earth');
  assert.deepEqual(earth.messages, before.messages);
  assert.deepEqual(earth.logs, before.logs);
  assert.equal(earth.worlds[2]!.facts, null);
  assert.deepEqual(earth.worlds[2]!.agents, []);
  assert.equal(earth.counters, null);
  sim.advanceTo(1320n * SECOND - 1n);
  assert.equal(sim.view('earth').worlds[0]!.knowledge.length, 0);
  sim.nextEvent();
  assert.equal(sim.view('earth').worlds[0]!.knowledge[0]!.facts.completedRequests, 1);
  assert.equal(sim.view('earth').messages.filter(m => m.kind === 'response').length, 1);
});

test('off-duty and boundary arrivals wait for two full physical minutes on duty', () => {
  for (const arrival of [0n + 2n * SECOND, 9n * hour, 17n * hour - 120n * SECOND,
    17n * hour - 120n * SECOND + 1n, 17n * hour]) {
    const sim = new Simulation(createScenario());
    sim.advanceTo(arrival - 1_300_000n);
    sim.execute({ ...request, to: 'moon' });
    sim.advanceTo(arrival);
    const start = arrival < 9n * hour ? 9n * hour :
      arrival > 17n * hour - 120n * SECOND ? EARTH_DAY + 9n * hour : arrival;
    assert.equal(sim.view().messages.find(m => m.kind === 'request')!.workStartUs, start);
    sim.advanceTo(start + 120n * SECOND - 1n);
    assert.equal(sim.view().messages.some(m => m.kind === 'response'), false);
    sim.advanceTo(3n * EARTH_DAY);
    const responses = sim.view().messages.filter(m => m.kind === 'response');
    assert.equal(responses.length, 1);
    assert.equal(responses[0]!.observedAtUs, start + 120n * SECOND);
  }
});

test('an outage gates launches, in-flight work continues and reconnect flushes FIFO', () => {
  const sim = new Simulation(createScenario());
  sim.execute(request);
  sim.execute(outage);
  sim.execute({ ...request, text: 'Second' });
  sim.advanceTo(800n * SECOND);
  const pending = sim.view().messages.filter(m => m.status === 'queued');
  assert.deepEqual(pending.map(m => m.kind), ['request', 'response']);
  sim.execute({ ...outage, available: true });
  sim.advanceTo(1400n * SECOND, { maxEvents: 1 });
  assert.equal(sim.view().messages.find(m => m.text === 'Second')!.status, 'processing');
  assert.equal(sim.view().messages.find(m => m.kind === 'response')!.status, 'inflight');
  sim.nextEvent();
  assert.equal(sim.view().messages.find(m => m.kind === 'response')!.status, 'delivered');
});

test('a stale shift broadcast received later cannot replace a newer report', () => {
  const scenario = createScenario();
  scenario.links = { mode: 'fixed', fixedDelaysUs: { 'earth:mars': 10n * hour } };
  const sim = new Simulation(scenario);
  sim.advanceTo(10n * hour);
  sim.execute({ type: 'mode', mode: 'orbital' });
  sim.advanceTo(18n * hour);
  const known = () => sim.view('mars').worlds[2]!.knowledge.find(k => k.from === 'earth')!;
  assert.equal(known().observedAtUs, 17n * hour);
  assert.equal(known().facts.onDuty, false);
  sim.advanceTo(19n * hour);
  assert.equal(known().observedAtUs, 17n * hour);
  assert.equal(sim.view().messages.find(m => m.from === 'earth' && m.to === 'mars')!.facts.onDuty, true);
});

test('invalid commands are atomic and all public views are detached', () => {
  const sim = new Simulation(createScenario());
  sim.execute(request);
  const original = sim.snapshot();
  for (const cmd of [null, { ...request, from: 'mars' }, { ...request, text: '' },
    { ...outage, available: 0 }, { type: 'mode', mode: 'unknown' }, { ...request, to: 'pluto' }]) {
    assert.throws(() => sim.execute(cmd as Command));
  }
  sim.view().messages[0]!.facts.onDuty = true;
  assert.deepEqual(sim.snapshot(), original);
});

test('saturation preserves requests and counts dropped automatic broadcasts', () => {
  const scenario = createScenario();
  scenario.initialCommands = [outage, { ...outage, to: 'moon' }, { ...outage, from: 'moon' }];
  const sim = new Simulation(scenario);
  sim.advanceTo(1000n * EARTH_DAY);
  const full = sim.snapshot();
  assert.equal(full.live.length, 10_000);
  assert.ok(full.counters.dropped > 0);
  assert.throws(() => sim.execute(request), /limit/);
  assert.equal(sim.exportReplay().commands.length, 0);
  const copy = Simulation.fromSnapshot(full);
  copy.execute({ ...outage, available: true });
  copy.advanceTo(copy.nowUs + 600n * SECOND);
  copy.execute(request);
  assert.equal(copy.exportReplay().commands.length, 2);
});

test('ordinary one-way messages remain unconfirmed after remote delivery', () => {
  const sim = new Simulation();
  sim.execute({ ...request, kind: 'message' });
  const sent = sim.view('earth');
  sim.nextEvent();
  assert.equal(sim.view().messages[0]!.status, 'delivered');
  assert.equal(sim.view('mars').messages[0]!.status, 'delivered');
  assert.deepEqual(sim.view('earth').messages, sent.messages);
  assert.deepEqual(sim.view('earth').logs, sent.logs);
});
