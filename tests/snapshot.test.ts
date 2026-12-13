import assert from 'node:assert/strict';
import test from 'node:test';
import { EARTH_DAY, SECOND, Simulation, createScenario, replay, replayChunks } from '../src/index.js';

const request = { type: 'send', from: 'earth', to: 'mars', kind: 'request', text: 'Hello' } as const;
const outage = { type: 'link', from: 'mars', to: 'earth', available: false } as const;

test('an outage checkpoint retains in-flight messages, work and the reply backlog', () => {
  const original = new Simulation(createScenario());
  original.execute(request);
  original.execute(outage);
  for (const t of [1n, 600n, 720n]) {
    original.advanceTo(t * SECOND);
    const copy = Simulation.fromSnapshot(JSON.stringify(original.snapshot()));
    assert.deepEqual(copy.snapshot(), original.snapshot());
    copy.execute({ ...outage, available: true });
    copy.advanceTo(EARTH_DAY);
    assert.deepEqual(replay(JSON.stringify(copy.exportReplay())).snapshot(), copy.snapshot());
  }
});

test('preserve an ordinal fence and a command between tied events', () => {
  const sim = new Simulation(createScenario());
  sim.execute(request);
  sim.execute(request);
  sim.nextEvent();
  sim.execute(outage);
  assert.equal(sim.exportReplay().commands.at(-1)!.ordinal, 1);
  assert.equal(sim.exportReplay().ordinal, 1);
  assert.deepEqual(replay(sim.exportReplay()).snapshot(), sim.snapshot());
  const restored = Simulation.fromSnapshot(sim.snapshot());
  restored.nextEvent();
  sim.nextEvent();
  assert.deepEqual(restored.snapshot(), sim.snapshot());
  assert.deepEqual(replay(sim.exportReplay()).snapshot(), sim.snapshot());
});

test('chunked replay preserves commands between tied events and validates the global budget', () => {
  const sim = new Simulation();
  sim.execute(request);
  sim.execute(request);
  sim.nextEvent();
  sim.execute(outage);
  sim.advanceTo(EARTH_DAY);
  const journal = sim.exportReplay();
  const chunks = replayChunks(journal, { maxEvents: journal.ordinal, chunkSize: 1 });
  let steps = 1;
  let result = chunks.next();
  while (!result.done) {
    steps++;
    result = chunks.next();
  }
  assert.ok(steps >= journal.ordinal + journal.commands.length);
  assert.deepEqual(result.value.snapshot(), sim.snapshot());
  assert.throws(() => replayChunks(journal, { maxEvents: journal.ordinal - 1, chunkSize: 1 }).next(), /budget/);
  assert.throws(() => replayChunks(journal, { chunkSize: 0 }).next(), /chunk size/);
});

test('initial commands claim replay chunks and keep their original provenance', () => {
  const scenario = createScenario('blackout');
  scenario.initialCommands.push({ ...outage, available: true });
  while (scenario.initialCommands.length < 9_999) {
    scenario.initialCommands.push({ type: 'mode', mode: 'orbital' });
  }
  scenario.initialCommands.push(request);
  const source = new Simulation(scenario);
  source.execute({ ...request, text: 'External request' });
  const journal = source.exportReplay();
  assert.equal(journal.ordinal, 0);
  assert.equal(journal.commands.length, 1);

  const reconstruction = replayChunks(journal, { maxEvents: 0, chunkSize: 1 });
  let result = reconstruction.next();
  assert.equal(result.done, false);
  let yielded = 0;
  while (!result.done) {
    yielded++;
    result = reconstruction.next();
  }
  assert.ok(yielded >= 10_000);
  const snapshot = source.snapshot();
  assert.deepEqual(snapshot.live.map(message => message.origin), [
    { commandIndex: 1 }, { commandIndex: 9_999 }, { commandIndex: 10_000 },
  ]);
  assert.deepEqual(result.value.snapshot(), snapshot);
  assert.deepEqual(replay(journal).snapshot(), snapshot);
});

test('partial shifts restore before simultaneous broadcasts', () => {
  const sim = new Simulation(createScenario());
  sim.advanceTo(9n * 3600n * SECOND - 1n);
  sim.nextEvent();
  const restored = Simulation.fromSnapshot(sim.snapshot());
  assert.deepEqual(restored.snapshot(), sim.snapshot());
  assert.deepEqual(replay(sim.exportReplay()).snapshot(), sim.snapshot());
  restored.execute(outage);
  restored.advanceTo(EARTH_DAY);
  assert.deepEqual(replay(restored.exportReplay()).snapshot(), restored.snapshot());
});

test('partial simultaneous shifts must follow the scenario world order', () => {
  const scenario = createScenario();
  scenario.worlds = scenario.worlds.slice(0, 2);
  scenario.agents = scenario.agents.filter(agent => agent.world !== 'mars');
  const sim = new Simulation(scenario);
  sim.nextEvent();
  const snapshot = sim.snapshot();
  snapshot.scenario.worlds.reverse();
  snapshot.settlements.reverse();
  snapshot.links = [{ from: 'moon', to: 'earth', available: true }];
  // Preserve the pending initial shift's new canonical sequence. The remaining
  // forgery is that Earth has already shifted while the earlier Moon has not.
  const moon = snapshot.queue.events.find(e => e.payload === 'moon')!;
  moon.sequence = 0;
  moon.id = 'event-0';
  assert.throws(() => Simulation.fromSnapshot(snapshot), /partial shift.*order/);
});

test('reject reordered simultaneous shift events in initial and later snapshots', () => {
  for (const at of [0n, 17n * 3600n * SECOND, 3n * EARTH_DAY]) {
    const sim = new Simulation();
    sim.advanceTo(at);
    const snapshot = sim.snapshot();
    const earth = snapshot.queue.events.find(e => e.type === 'shift' && e.payload === 'earth')!;
    const moon = snapshot.queue.events.find(e => e.type === 'shift' && e.payload === 'moon')!;
    assert.equal(earth.timeUs, moon.timeUs);
    [earth.payload, moon.payload] = [moon.payload, earth.payload];
    assert.throws(() => Simulation.fromSnapshot(snapshot), /shift.*order/, `at ${at}`);
  }
});

test('reordered world subsets define the initial shift order', () => {
  const scenario = createScenario();
  scenario.worlds = [scenario.worlds[1]!, scenario.worlds[0]!];
  scenario.agents = scenario.agents.filter(a => a.world !== 'mars');
  const sim = new Simulation(scenario);
  const snapshot = sim.snapshot();
  assert.deepEqual(snapshot.queue.events.map(e => e.payload), ['moon', 'earth']);
  assert.deepEqual(Simulation.fromSnapshot(snapshot).snapshot(), snapshot);
  [snapshot.queue.events[0]!.payload, snapshot.queue.events[1]!.payload] =
    [snapshot.queue.events[1]!.payload, snapshot.queue.events[0]!.payload];
  assert.throws(() => Simulation.fromSnapshot(snapshot), /shift.*order/);
  for (let i = 0; i < 2; i++) {
    sim.nextEvent();
    assert.deepEqual(Simulation.fromSnapshot(sim.snapshot()).snapshot(), replay(sim.exportReplay()).snapshot());
  }
});

test('initial shift events keep their reserved insertion sequences', () => {
  const snapshot = new Simulation(createScenario('round-trip')).snapshot();
  const mars = snapshot.queue.events.find(e => e.type === 'shift' && e.payload === 'mars')!;
  const delivery = snapshot.queue.events.find(e => e.type === 'deliver')!;
  [mars.sequence, delivery.sequence] = [delivery.sequence, mars.sequence];
  [mars.id, delivery.id] = [delivery.id, mars.id];
  assert.throws(() => Simulation.fromSnapshot(snapshot), /shift.*order/);
});

test('custom shift order follows scheduling ancestry across different periods', () => {
  const scenario = createScenario();
  scenario.worlds = scenario.worlds.slice(0, 2).map((world, i) => ({
    ...world, clockMode: 'civil', dayLengthUs: BigInt(i + 1) * 600n * SECOND,
    civilOffsetUs: BigInt(i + 1) * 25n * SECOND,
  }));
  scenario.agents = scenario.agents.filter(a => a.world !== 'mars');
  const sim = new Simulation(scenario);
  sim.advanceTo(2000n * SECOND - 1n);
  assert.deepEqual(sim.snapshot().queue.events.slice(0, 2).map(e => e.payload), ['moon', 'earth']);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(Simulation.fromSnapshot(sim.snapshot()).snapshot(), replay(sim.exportReplay()).snapshot());
    if (i < 2) sim.nextEvent();
  }
  const snapshot = sim.snapshot();
  const earth = snapshot.queue.events.find(e => e.type === 'shift' && e.payload === 'earth')!;
  const moon = snapshot.queue.events.find(e => e.type === 'shift' && e.payload === 'moon')!;
  // Both last shifts were at 2000 s and both predecessors at 1600 s.
  // The earlier ancestors were 1400 s (Earth) and 800 s (Moon).
  assert.ok(moon.sequence < earth.sequence);
  const restored = Simulation.fromSnapshot(snapshot);
  restored.advanceTo(5000n * SECOND);
  assert.deepEqual(restored.snapshot(), replay(restored.exportReplay()).snapshot());
  [earth.sequence, moon.sequence] = [moon.sequence, earth.sequence];
  [earth.id, moon.id] = [moon.id, earth.id];
  assert.throws(() => Simulation.fromSnapshot(snapshot), /shift.*order/);
});

test('an initial shift may follow rescheduled shifts in time while retaining its insertion order', () => {
  const scenario = createScenario();
  scenario.worlds[1] = { ...scenario.worlds[1]!, dayLengthUs: 2n * EARTH_DAY, civilOffsetUs: 3600n * SECOND };
  const sim = new Simulation(scenario);
  sim.advanceTo(17n * 3600n * SECOND - 1n);
  assert.deepEqual(sim.snapshot().queue.events.slice(0, 2).map(e => e.payload), ['moon', 'earth']);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(Simulation.fromSnapshot(sim.snapshot()).snapshot(), replay(sim.exportReplay()).snapshot());
    if (i < 2) sim.nextEvent();
  }
});

test('reject impossible replay ordinals and check budgets before processing', () => {
  const sim = new Simulation(createScenario());
  sim.execute(request);
  sim.nextEvent();
  sim.execute(outage);
  const original = sim.exportReplay();
  for (const ordinal of [-1, 0, 2, 3.5, NaN]) assert.throws(() => replay({ ...original, ordinal }));
  assert.throws(() => replay({ ...original, ordinal: 100_001 }), /budget/i);
  assert.throws(() => replay(original, { maxEvents: 0 }), /budget/i);
  assert.throws(() => replay(original, { maxEvents: 1.5 }));
  assert.deepEqual(replay(original, { maxEvents: 1 }).snapshot(), sim.snapshot());
  original.commands[0]!.ordinal = 1;
  assert.throws(() => replay(original));
});

test('retention and deterministic continuation across a full Earth year', () => {
  const target = 31_556_952n * SECOND;
  const sim = new Simulation(createScenario('round-trip'));
  sim.advanceTo(target);
  const chunked = new Simulation(createScenario('round-trip'));
  while (!chunked.advanceTo(target, { maxEvents: 31 }).reachedTarget) { /* resume */ }
  const snapshot = sim.snapshot();
  assert.deepEqual(snapshot, chunked.snapshot());
  assert.equal(snapshot.logs.length, 2000);
  assert.equal(snapshot.completed.length, 2000);
  assert.ok(snapshot.counters.completed > 2000);
  assert.ok(snapshot.counters.logs > 2000);
  assert.deepEqual(replay(sim.exportReplay()).snapshot(), snapshot);
  assert.deepEqual(Simulation.fromSnapshot(JSON.stringify(snapshot)).snapshot(), snapshot);
});

test('reject invalid limits, references, metadata, timing and unsafe keys', () => {
  const sim = new Simulation(createScenario());
  sim.execute(request);
  const original = sim.snapshot();
  type Snapshot = typeof original;
  const edits: ((s: Snapshot) => void)[] = [
    s => { s.live[0]!.to = 'earth'; },
    s => { s.live[0]!.kind = 'message'; },
    s => { s.live[0]!.text = 'edited'; },
    s => { s.live.push(s.live[0]!); },
    s => { s.live[0]!.arrivalUs = '1'; },
    s => { s.live[0]!.observedAtUs = '-1'; },
    s => { s.queue.events[0]!.payload = 'bad-id'; },
    s => { s.queue.events[0]!.type = 'unknown'; },
    s => { s.queue.events[0]!.timeUs = '-1'; },
    s => { s.queue.events.pop(); },
    s => { s.scenario.worlds[0]!.longitudeDeg = Infinity; },
    s => { s.scenario.worlds.push(s.scenario.worlds[0]!); },
    s => { s.ordinal++; },
    s => { s.commands[0]!.timeUs = '10'; },
    s => { s.nowUs = '1.0'; },
    s => { Object.assign(s.scenario, { model: 'other' }); },
    s => { Object.assign(s, { schema: 'ite.snapshot.v2' }); },
  ];
  for (const edit of edits) {
    const copy = structuredClone(original);
    edit(copy);
    assert.throws(() => Simulation.fromSnapshot(copy), String(edit));
  }
  assert.throws(() => Simulation.fromSnapshot(' '.repeat(5 * 1024 ** 2) + '{}'), /size|limit/i);
  assert.throws(() => Simulation.fromSnapshot({ ...original, junk: '€'.repeat(2_000_000) }), /size|limit/i);
  assert.throws(() => Simulation.fromSnapshot(JSON.stringify(original).replace('{"', '{"__proto__":{},"')));
  assert.deepEqual(sim.snapshot(), original);
});

test('journal capacity rejects additional commands without mutation', () => {
  const sim = new Simulation(createScenario());
  for (let i = 0; i < 10_000; i++) sim.execute({ type: 'mode', mode: 'fixed' });
  assert.throws(() => sim.execute(outage));
  assert.equal(sim.exportReplay().commands.length, 10_000);
  assert.equal(sim.view().links.every(link => link.available), true);
});

test('reject inconsistent ordinal fences, reports, replies, work and message routes', () => {
  const sim = new Simulation();
  sim.execute(request);
  sim.advanceTo(1320n * SECOND);
  const snap = sim.snapshot();
  const edits: ((s: typeof snap) => void)[] = [
    s => { s.commands[0]!.ordinal = 1; },
    s => { s.settlements[0]!.knowledge[0]!.receivedAtUs = '1'; },
    s => { s.settlements[2]!.knowledge.length = 0; },
    s => { s.settlements[2]!.facts.completedRequests = 0; },
    s => { s.completed[1]!.replyId = 2; },
    s => { s.completed[0]!.workStartUs = '0'; },
    s => { s.completed[0]!.to = 'moon'; },
    s => { s.completed[0]!.kind = 'message'; },
    s => { s.logs[0]!.world = 'moon'; },
    s => { s.counters.logs++; },
    s => { s.links[0]!.available = false; },
    s => { s.mode = 'orbital'; },
  ];
  for (const edit of edits) {
    const copy = structuredClone(snap);
    edit(copy);
    assert.throws(() => Simulation.fromSnapshot(copy), String(edit));
  }
});

test('a retained response may reference a request evicted from history', () => {
  const sim = new Simulation();
  sim.execute(request);
  sim.execute(outage);
  sim.advanceTo(400n * EARTH_DAY);
  const snap = sim.snapshot();
  assert.equal(snap.completed.some(m => m.id === 1), false);
  assert.equal(snap.live.some(m => m.replyId === 1), true);
  const copy = Simulation.fromSnapshot(snap);
  copy.execute({ ...outage, available: true });
  copy.advanceTo(copy.nowUs + 600n * SECOND);
  assert.equal(copy.view('earth').messages.some(m => m.replyId === 1), true);
});

test('late checkpoints resume directly, independently of replay limits', () => {
  const sim = new Simulation();
  sim.advanceTo(6000n * EARTH_DAY, { maxEvents: 120_000 });
  const snap = sim.snapshot();
  assert.ok(snap.ordinal > 100_000);
  assert.throws(() => replay(sim.exportReplay()), /budget/i);
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  assert.deepEqual(replay(sim.exportReplay(), { maxEvents: snap.ordinal }).snapshot(), snap);
});

test('launch delay uses the mode at send, even across a same-time change', () => {
  const sim = new Simulation();
  sim.execute({ ...request, to: 'moon' });
  const invalid = () => {
    const snap = sim.snapshot();
    snap.live[0]!.arrivalUs = '1282221';
    snap.queue.events[0]!.timeUs = '1282221';
    return snap;
  };
  assert.throws(() => Simulation.fromSnapshot(invalid()), /launch/);
  sim.execute({ type: 'mode', mode: 'orbital' });
  assert.deepEqual(Simulation.fromSnapshot(sim.snapshot()).snapshot(), sim.snapshot());
  assert.throws(() => Simulation.fromSnapshot(invalid()), /launch/);
});

test('launch requires an available link, including the exact order of a tied reconnect', () => {
  const sim = new Simulation();
  sim.execute(request);
  sim.execute(outage);
  const impossible = sim.snapshot();
  impossible.commands.reverse();
  assert.throws(() => Simulation.fromSnapshot(impossible), /launch/);

  const gated = new Simulation(createScenario('blackout'));
  gated.advanceTo(SECOND);
  gated.execute({ type: 'mode', mode: 'orbital' });
  gated.execute({ ...outage, available: true });
  gated.execute({ type: 'mode', mode: 'fixed' });
  const snap = gated.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  snap.live[0]!.arrivalUs = String(601n * SECOND);
  snap.queue.events[0]!.timeUs = String(601n * SECOND);
  assert.throws(() => Simulation.fromSnapshot(snap), /launch/);
});

test('an intervening command separates the propagation modes of simultaneous shift broadcasts', () => {
  const sim = new Simulation();
  sim.advanceTo(9n * 3600n * SECOND - 1n);
  sim.nextEvent();
  sim.execute({ type: 'mode', mode: 'orbital' });
  sim.nextEvent();
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  snap.commands[0]!.ordinal++;
  assert.throws(() => Simulation.fromSnapshot(snap), /launch/);
});

test('old evictions cannot explain knowledge newer than retained deliveries', () => {
  const sim = new Simulation();
  sim.advanceTo(365n * EARTH_DAY);
  sim.execute({ ...request, to: 'moon' });
  sim.advanceTo(sim.nowUs + 1n);
  const snap = sim.snapshot();
  const signal = snap.live.find(m => m.kind === 'request')!;
  const report = snap.settlements[1]!.knowledge.find(k => k.from === 'earth')!;
  Object.assign(report, { facts: signal.facts, observedAtUs: signal.observedAtUs, receivedAtUs: snap.nowUs });
  assert.throws(() => Simulation.fromSnapshot(snap), /knowledge/);
});

test('work belongs to the destination and replies report the count at completion', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.advanceTo(1320n * SECOND);
  const snap = sim.snapshot();
  const mars = snap.settlements[2]!.facts;
  const report = snap.settlements[0]!.knowledge[0]!.facts;
  const reply = snap.completed[1]!.facts;
  for (const facts of [reply, report]) facts.revision = facts.completedRequests = 0;
  assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
  mars.revision = mars.completedRequests = 0;
  const earth = snap.settlements[0]!.facts;
  earth.revision = earth.completedRequests = 1;
  assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
});

test('two replies at one tick retain their individual work counts and launch modes', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.execute(request);
  sim.advanceTo(720n * SECOND - 1n);
  sim.nextEvent();
  sim.execute({ type: 'mode', mode: 'orbital' });
  sim.nextEvent();
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  snap.live[1]!.facts.completedRequests = snap.live[1]!.facts.revision = 1;
  assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
});

test('internal message origins stay private and refer to their actual event boundary', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.advanceTo(720n * SECOND);
  assert.equal(sim.view().messages.some(m => 'origin' in m), false);
  assert.equal(sim.view('mars').messages.some(m => 'origin' in m), false);
  const snap = sim.snapshot();
  snap.live[0]!.origin = { eventOrdinal: 1 };
  assert.throws(() => Simulation.fromSnapshot(snap), /ordinal/);
});

test('a second response cannot reuse the prior completion to get its faster propagation mode', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.execute(request);
  sim.advanceTo(720n * SECOND - 1n);
  sim.nextEvent();
  sim.execute({ type: 'mode', mode: 'orbital' });
  sim.nextEvent();
  const snap = sim.snapshot();
  const second = snap.live[1]!;
  assert.deepEqual(second.origin, { eventOrdinal: 4 });
  assert.equal(second.arrivalUs, '1463026874');
  second.origin = { eventOrdinal: 3 };
  second.arrivalUs = '1320000000';
  snap.queue.events.find(e => e.payload === second.id)!.timeUs = second.arrivalUs;
  assert.throws(() => Simulation.fromSnapshot(snap), /ordinal/);
});

test('response counts still increase by source after request eviction', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.execute(request);
  sim.execute(outage);
  sim.advanceTo(400n * EARTH_DAY);
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  const replies = snap.live.filter(m => m.kind === 'response');
  assert.deepEqual(replies.map(m => m.facts.completedRequests), [1, 2]);
  const a = replies[0]!;
  const b = replies[1]!;
  [a.facts, b.facts] = [b.facts, a.facts];
  assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
});

test('only broadcasts from the same shift share an event ordinal', () => {
  const sim = new Simulation();
  sim.advanceTo(9n * 3600n * SECOND);
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  const [earth, moon] = [snap.live.find(m => m.from === 'earth')!, snap.live.find(m => m.from === 'moon')!];
  moon.origin = earth.origin;
  assert.throws(() => Simulation.fromSnapshot(snap), /ordinal/);
});

test('a work completion must precede other arrivals at the same instant', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.advanceTo(120n * SECOND);
  sim.execute({ ...request, kind: 'message' });
  sim.advanceTo(720n * SECOND);
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  const response = snap.live.find(m => m.kind === 'response')!;
  assert.deepEqual(response.origin, { eventOrdinal: 2 });
  response.origin = { eventOrdinal: 3 };
  assert.throws(() => Simulation.fromSnapshot(snap), /ordinal/);
});

test('a pending message cannot report work completed after its observation', () => {
  const scenario = createScenario('round-trip');
  scenario.links = { mode: 'fixed', fixedDelaysUs: { 'mars:moon': 1000n * SECOND } };
  const sim = new Simulation(scenario);
  sim.execute({ ...request, kind: 'message', from: 'mars', to: 'moon' });
  sim.advanceTo(720n * SECOND);
  const snap = sim.snapshot();
  const signal = snap.live.find(m => m.kind === 'message')!;
  assert.equal(signal.observedAtUs, '0');
  signal.facts.revision = signal.facts.completedRequests = 1;
  assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
});

test('messages between tied answers report exactly the work completed so far', () => {
  const sim = new Simulation(createScenario('round-trip'));
  sim.execute(request);
  sim.advanceTo(720n * SECOND - 1n);
  sim.nextEvent();
  sim.execute({ ...request, kind: 'message', from: 'mars', to: 'moon' });
  sim.nextEvent();
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  const signal = snap.live.find(m => m.kind === 'message')!;
  for (const n of [0, 2]) {
    signal.facts.revision = signal.facts.completedRequests = n;
    assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
  }
});

test('a queued message can predate evicted work but a new message must include it', () => {
  const sim = new Simulation(createScenario('round-trip'));
  const signal = { ...request, kind: 'message', from: 'mars', to: 'moon' } as const;
  sim.execute({ ...outage, to: 'moon' });
  sim.execute(signal);
  sim.advanceTo(400n * EARTH_DAY);
  sim.execute(signal);
  const snap = sim.snapshot();
  assert.equal(snap.completed.some(m => m.kind === 'response'), false);
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  const recent = snap.live.at(-1)!;
  recent.facts.revision--;
  recent.facts.completedRequests--;
  assert.throws(() => Simulation.fromSnapshot(snap), /completion/);
});

for (const type of ['deliver', 'complete']) {
  test(`a checkpoint cannot reverse tied ${type} events by swapping payloads`, () => {
    const sim = new Simulation(createScenario('round-trip'));
    sim.execute(request);
    if (type === 'complete') sim.advanceTo(600n * SECOND);
    const snap = sim.snapshot();
    const events = snap.queue.events.filter(e => e.type === type);
    assert.deepEqual(events.map(e => e.payload), [1, 2]);
    [events[0]!.payload, events[1]!.payload] = [2, 1];
    assert.throws(() => Simulation.fromSnapshot(snap), /order/);
  });
}

test('a reconnect can launch an older message last, including across tied event boundaries', () => {
  const sim = new Simulation(createScenario('blackout'));
  sim.execute({ ...request, from: 'moon' });
  sim.execute({ ...outage, available: true });
  for (const type of ['deliver', 'complete']) {
    const events = sim.snapshot().queue.events.filter(e => e.type === type);
    assert.deepEqual(events.map(e => e.payload), [2, 1]);
    for (let i = 0; i < 2; i++) {
      const copy = Simulation.fromSnapshot(sim.snapshot());
      copy.nextEvent();
      sim.nextEvent();
      assert.deepEqual(copy.snapshot(), replay(sim.exportReplay()).snapshot());
    }
  }
});

test('deferred work with tied completions follows receipt order even when launches differ', () => {
  const sim = new Simulation();
  sim.execute({ ...request, from: 'mars', to: 'earth' });
  sim.execute({ ...request, from: 'moon', to: 'earth' });
  sim.advanceTo(600n * SECOND);
  const snap = sim.snapshot();
  assert.deepEqual(Simulation.fromSnapshot(snap).snapshot(), snap);
  const work = snap.queue.events.filter(e => e.type === 'complete');
  assert.deepEqual(work.map(e => e.payload), [2, 1]);
  [work[0]!.payload, work[1]!.payload] = [1, 2];
  assert.throws(() => Simulation.fromSnapshot(snap), /order/);
});

test('snapshot and replay accept 256-character times including a sign', () => {
  const scenario = createScenario('round-trip');
  scenario.links = { mode: 'fixed', fixedDelaysUs: { 'earth:mars': 10n ** 256n - 1n } };
  scenario.worlds[0] = { ...scenario.worlds[0]!, civilOffsetUs: 1n - 10n ** 255n };
  const sim = new Simulation(scenario);
  assert.deepEqual(Simulation.fromSnapshot(sim.snapshot()).snapshot(), sim.snapshot());
  assert.deepEqual(replay(sim.exportReplay()).snapshot(), sim.snapshot());
});

for (const method of ['snapshot', 'exportReplay'] as const) {
  test(`${method} rejects oversized delay overrides and signed profile offsets`, () => {
    const scenario = createScenario();
    scenario.links = { mode: 'fixed', fixedDelaysUs: { 'earth:mars': 10n ** 256n } };
    assert.throws(() => new Simulation(scenario)[method](), /256/);
    scenario.links = { mode: 'fixed' };
    scenario.worlds[0] = { ...scenario.worlds[0]!, civilOffsetUs: -(10n ** 255n) };
    assert.throws(() => new Simulation(scenario)[method](), /256/);
  });
}

test('snapshot rejects an oversized computed arrival while the replay still fits', () => {
  const scenario = createScenario();
  const delay = 10n ** 256n - 1n;
  scenario.links = { mode: 'fixed', fixedDelaysUs: { 'earth:mars': delay } };
  const sim = new Simulation(scenario);
  sim.advanceTo(SECOND);
  sim.execute(request);
  assert.throws(() => sim.snapshot(), /256/);
  assert.equal(replay(sim.exportReplay()).view().messages[0]!.arrivalUs, SECOND + delay);
});
