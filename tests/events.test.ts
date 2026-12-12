import assert from 'node:assert/strict';
import test from 'node:test';
import { EventQueue, cloneJson } from '../src/index.js';
import type { JsonValue } from '../src/index.js';

test('orders queued events by signed timestamp, then priority, then insertion', () => {
  const queue = new EventQueue();
  queue.schedule(30n, 'last', null, -10);
  queue.schedule(20n, 'tied first', null);
  queue.schedule(20n, 'low priority', null, 1);
  queue.schedule(-10n, 'first', null, 20);
  queue.schedule(20n, 'tied second', null);
  queue.schedule(20n, 'high priority', null, -2);

  assert.equal(queue.size, 6);
  assert.equal(queue.peek()?.type, 'first');
  assert.equal(queue.size, 6);
  assert.deepEqual(Array.from({ length: 6 }, () => queue.pop()?.type), [
    'first', 'high priority', 'tied first', 'tied second', 'low priority', 'last',
  ]);
  assert.equal(queue.pop(), undefined);
});

test('isolates queue state from input, returned events, and snapshots', () => {
  const queue = new EventQueue();
  const input = { entries: [{ name: 'original' }] };
  const scheduled = queue.schedule(1n, 'work', input);
  const peeked = queue.peek();
  assert.ok(peeked);
  const snapshot = queue.snapshot();
  assert.ok(snapshot.events[0]);
  const payloads = [
    input, scheduled.payload, peeked.payload, snapshot.events[0].payload,
  ] as (typeof input)[];

  for (const payload of payloads) {
    payload.entries[0]!.name = 'changed';
  }
  scheduled.timeUs = 4n;
  peeked.type = 'changed';
  snapshot.events.length = 0;

  assert.deepEqual(queue.pop(), {
    id: 'event-0',
    timeUs: 1n,
    priority: 0,
    sequence: 0,
    type: 'work',
    payload: { entries: [{ name: 'original' }] },
  });
});

test('rejects data outside the finite JSON value domain without queuing anything', () => {
  const cycle: { self?: unknown } = {};
  cycle.self = cycle;
  const accessor = Object.defineProperty({}, 'value', {
    enumerable: true,
    get() { throw new Error('The accessor should not be read'); },
  });
  const queue = new EventQueue();
  for (const invalid of [
    undefined, NaN, Infinity, 1n, Symbol('invalid'), () => undefined,
    new Date(), [undefined], Array(1), { bad: undefined }, cycle, accessor,
  ]) {
    assert.throws(() => queue.schedule(1n, 'bad', invalid as JsonValue), TypeError);
  }
  assert.equal(queue.size, 0);
  assert.equal(queue.schedule(1n, 'valid', null).sequence, 0);
});

test('clones JSON records with a literal __proto__ property', () => {
  const original: unknown = JSON.parse('{"__proto__":{"marker":true},"nested":[null,1,"value"]}');
  const cloned = cloneJson(original);
  assert.deepEqual(cloned, original);
  assert.notEqual(cloned, original);
  assert.equal(Object.getPrototypeOf(cloned), Object.prototype);
});

test('validates event metadata before changing the queue', () => {
  const queue = new EventQueue();
  for (const timeUs of [NaN, Infinity, 1]) {
    assert.throws(() => queue.schedule(timeUs as unknown as bigint, 'work', null), /time/i);
  }
  for (const type of ['', '   ', null]) {
    assert.throws(() => queue.schedule(1n, type as string, null), /type/i);
  }
  for (const priority of [0.1, NaN, Infinity, 9_007_199_254_740_992]) {
    assert.throws(() => queue.schedule(1n, 'work', null, priority), /priority/i);
  }
  assert.deepEqual(queue.snapshot(), { nextSequence: 0, events: [] });
});

test('restores event order and sequence while isolating the input snapshot', () => {
  const queue = new EventQueue();
  queue.schedule(10n, 'older', { entries: [1] }, 5);
  queue.schedule(-8n, 'earlier', null);
  const snapshot = queue.snapshot();

  assert.deepEqual(snapshot.events.map(({ type }) => type), ['earlier', 'older']);
  const restored = EventQueue.restore(snapshot);
  snapshot.events[1]!.timeUs = 1n;
  (snapshot.events[1]!.payload as { entries: number[] }).entries[0] = 4;
  const next = restored.schedule(10n, 'new', null, 5);

  assert.equal(next.sequence, 2);
  assert.equal(next.id, 'event-2');
  assert.equal(restored.pop()?.type, 'earlier');
  assert.deepEqual(restored.pop()?.payload, { entries: [1] });
  assert.equal(restored.pop()?.id, next.id);
});

test('rejects malformed, unordered, or duplicate restored events', () => {
  const first = { id: 'event-0', sequence: 0, timeUs: 1n, type: 'first', priority: 0, payload: null };
  const second = { id: 'event-1', sequence: 1, timeUs: 2n, type: 'second', priority: 0, payload: null };
  const events = [first, second];
  const nextSequence = 2;
  for (const invalid of [
    null,
    { events, nextSequence: NaN },
    { events, nextSequence: 1 },
    { events: [first, { ...second, id: first.id }], nextSequence },
    { events: [first, { ...second, sequence: first.sequence }], nextSequence },
    { events: [first, { ...second, id: 'forged' }], nextSequence },
    { events: [second, first], nextSequence },
    { events: [first, { ...second, timeUs: 3 }], nextSequence },
    { events: [first, { ...second, payload: Infinity }], nextSequence },
  ]) {
    assert.throws(() => EventQueue.restore(invalid));
  }
});

test('refuses to schedule when the sequence counter cannot advance safely', () => {
  const queue = EventQueue.restore({ nextSequence: Number.MAX_SAFE_INTEGER, events: [] });
  assert.throws(() => queue.schedule(1n, 'work', null), /sequence/i);
  assert.deepEqual(queue.snapshot(), { nextSequence: Number.MAX_SAFE_INTEGER, events: [] });
});

test('keeps event sequences unique if payload inspection queues another event', () => {
  const queue = new EventQueue();
  const payload = new Proxy({}, {
    ownKeys(target) {
      queue.schedule(10n, 'inner', null);
      return Reflect.ownKeys(target);
    },
  });
  queue.schedule(10n, 'outer', payload);

  assert.deepEqual(queue.snapshot().events.map(({ type, sequence }) => [type, sequence]), [
    ['inner', 0],
    ['outer', 1],
  ]);
});
