import assert from 'node:assert/strict';
import test from 'node:test';
import { EventQueue, SimulationKernel } from '../src/index.js';
import type { ScheduledEvent } from '../src/index.js';

test('starts and dispatches at a signed bigint timestamp', () => {
  const kernel = new SimulationKernel(-20n);
  assert.equal(kernel.nowUs, -20n);
  assert.throws(() => kernel.schedule(-21n, 'past', null), /past/i);
  kernel.schedule(-10n, 'current era', null);
  assert.deepEqual(kernel.advanceTo(-5n, ({ timeUs }) => {
    assert.equal(timeUs, -10n);
    assert.equal(kernel.nowUs, -10n);
  }), { reachedTarget: true, processed: 1 });
  assert.equal(kernel.nowUs, -5n);
  assert.throws(() => new SimulationKernel(NaN as unknown as bigint), /time/i);
});

test('rejects past or invalid kernel times without losing pending events', () => {
  const kernel = new SimulationKernel();
  assert.equal(kernel.nowUs, 0n);
  const handler = () => assert.fail('The queued event is in the future');
  kernel.schedule(10n, 'future', null);
  assert.deepEqual(kernel.advanceTo(5n, handler), { reachedTarget: true, processed: 0 });

  const snapshot = kernel.queue.snapshot();
  for (const invalidTime of [4n, -1n, NaN, Infinity, 9_007_199_254_740_992]) {
    assert.throws(() => kernel.advanceTo(invalidTime as bigint, handler), /time/i);
    assert.throws(() => kernel.schedule(invalidTime as bigint, 'bad', null), /time/i);
  }
  assert.equal(kernel.nowUs, 5n);
  assert.deepEqual(kernel.queue.snapshot(), snapshot);
});

test('preserves exact bigint timestamps beyond the safe numeric range', () => {
  const kernel = new SimulationKernel();
  const timestamp = 9_007_199_254_740_993n;
  kernel.schedule(timestamp, 'future', null);
  assert.deepEqual(kernel.advanceTo(timestamp - 1n, () => assert.fail()), {
    reachedTarget: true, processed: 0,
  });
  assert.equal(kernel.nextEvent(({ timeUs }) => assert.equal(timeUs, timestamp)), true);
  assert.equal(kernel.nowUs, timestamp);
});

test('orders same-time events created by a running handler among the pending events', () => {
  const kernel = new SimulationKernel();
  const seen: string[] = [];
  kernel.schedule(10n, 'parent', null);
  kernel.schedule(10n, 'peer', null);
  const result = kernel.advanceTo(20n, (event) => {
    seen.push(event.type);
    assert.equal(kernel.nowUs, 10n);
    if (event.type === 'parent') {
      kernel.schedule(kernel.nowUs, 'child tie', null);
      kernel.schedule(kernel.nowUs, 'child higher priority', null, -1);
    }
  });
  assert.deepEqual(seen, ['parent', 'child higher priority', 'peer', 'child tie']);
  assert.deepEqual(result, { reachedTarget: true, processed: 4 });
  assert.equal(kernel.nowUs, 20n);
});

test('resumes an exhausted event budget at the last dispatched event', () => {
  const kernel = new SimulationKernel();
  const seen: string[] = [];
  const handler = (event: ScheduledEvent) => { seen.push(event.type); };
  kernel.schedule(10n, 'one', null);
  kernel.schedule(10n, 'two', null);
  kernel.schedule(20n, 'three', null);

  assert.deepEqual(kernel.advanceTo(20n, handler, { maxEvents: 0 }), {
    reachedTarget: false, processed: 0,
  });
  assert.equal(kernel.nowUs, 0n);
  assert.deepEqual(kernel.advanceTo(20n, handler, { maxEvents: 1 }), {
    reachedTarget: false, processed: 1,
  });
  assert.equal(kernel.nowUs, 10n);
  assert.equal(kernel.queue.size, 2);
  assert.deepEqual(kernel.advanceTo(20n, handler, { maxEvents: 2 }), {
    reachedTarget: true, processed: 2,
  });
  assert.equal(kernel.nowUs, 20n);
  assert.deepEqual(seen, ['one', 'two', 'three']);
});

test('the default event budget bounds a same-time event chain', () => {
  const kernel = new SimulationKernel();
  kernel.schedule(10n, 'chain', null);
  let count = 0;
  const result = kernel.advanceTo(20n, () => {
    if (++count <= 100_000) {
      kernel.schedule(10n, 'chain', null);
    }
  });
  assert.deepEqual(result, { reachedTarget: false, processed: 100_000 });
  assert.equal(kernel.nowUs, 10n);
  assert.equal(kernel.queue.size, 1);
});

test('rejects invalid event budgets before changing the clock or queue', () => {
  const kernel = new SimulationKernel();
  kernel.schedule(10n, 'pending', null);
  for (const maxEvents of [-1, 1.5, NaN, Infinity, 9_007_199_254_740_992]) {
    assert.throws(() => kernel.advanceTo(20n, () => assert.fail(), { maxEvents }), RangeError);
  }
  assert.equal(kernel.nowUs, 0n);
  assert.equal(kernel.queue.peek()?.type, 'pending');
});

test('reaches the same state in one advance or subdivided advances', () => {
  function run(targets: bigint[]) {
    const kernel = new SimulationKernel();
    const seen: string[] = [];
    kernel.schedule(3n, 'a', null);
    kernel.schedule(3n, 'b', null);
    kernel.schedule(10n, 'c', null);
    kernel.schedule(25n, 'outside target', null);
    for (const target of targets) {
      assert.equal(kernel.advanceTo(target, (event) => {
        seen.push(event.type);
        if (event.type === 'a') {
          kernel.schedule(event.timeUs + 1n, 'child', null);
        }
      }).reachedTarget, true);
    }
    assert.deepEqual(seen, ['a', 'b', 'child', 'c']);
    return { seen, timeUs: kernel.nowUs, queue: kernel.queue.snapshot() };
  }

  assert.deepEqual(run([20n]), run([3n, 4n, 8n, 10n, 20n]));
});

test('dispatches one event per nextEvent call', () => {
  const kernel = new SimulationKernel();
  const seen: string[] = [];
  const handler = ({ type }: ScheduledEvent) => { seen.push(type); };
  kernel.schedule(10n, 'first', null);
  kernel.schedule(10n, 'second', null);

  assert.equal(kernel.nextEvent(handler), true);
  assert.equal(kernel.nowUs, 10n);
  assert.deepEqual(seen, ['first']);
  assert.equal(kernel.nextEvent(handler), true);
  assert.deepEqual(seen, ['first', 'second']);
  assert.equal(kernel.nextEvent(handler), false);
  assert.equal(kernel.nowUs, 10n);
});

test('surfaces a handler failure immediately and preserves unprocessed events', () => {
  const kernel = new SimulationKernel();
  const failure = new Error('handler failed');
  kernel.schedule(10n, 'fails', null);
  kernel.schedule(20n, 'pending', null);

  assert.throws(() => kernel.advanceTo(30n, (event) => {
    assert.equal(event.type, 'fails');
    throw failure;
  }), (error) => error === failure);
  assert.equal(kernel.nowUs, 10n);
  assert.deepEqual(kernel.queue.snapshot().events.map(({ type }) => type), ['pending']);
  assert.equal(kernel.nextEvent(({ type }) => assert.equal(type, 'pending')), true);
});

test('rejects nested advances from a handler before they can move the clock', () => {
  const kernel = new SimulationKernel();
  const handler = () => assert.fail('A nested advance must not run');
  kernel.schedule(10n, 'outer', null);
  kernel.schedule(30n, 'future', null);

  const result = kernel.advanceTo(20n, () => {
    assert.throws(() => kernel.advanceTo(40n, handler), /already advancing/i);
    assert.throws(() => kernel.nextEvent(handler), /already advancing/i);
    assert.equal(kernel.nowUs, 10n);
  });
  assert.deepEqual(result, { reachedTarget: true, processed: 1 });
  assert.equal(kernel.nowUs, 20n);
  assert.equal(kernel.queue.peek()?.type, 'future');
});

test('restores an independent queue that contains only current or future events', () => {
  const original = new EventQueue();
  original.schedule(-10n, 'pending', null);
  const snapshot = original.snapshot();
  const kernel = SimulationKernel.restore(-10n, snapshot);

  assert.equal(kernel.nowUs, -10n);
  assert.throws(() => SimulationKernel.restore(-9n, snapshot), /past/i);
  assert.throws(() => SimulationKernel.restore(1 as unknown as bigint, snapshot), /time/i);
  assert.equal(kernel.nextEvent((event) => assert.equal(event.type, 'pending')), true);
  assert.equal(original.size, 1);
  assert.equal('schedule' in kernel.queue, false);
  assert.equal('pop' in kernel.queue, false);
  assert.equal(Object.isFrozen(kernel.queue), true);
});

test('rejects a non-callable handler before dispatching an event', () => {
  const kernel = new SimulationKernel();
  kernel.schedule(10n, 'pending', null);
  const handler = null as unknown as (event: ScheduledEvent) => void;

  assert.throws(() => kernel.advanceTo(10n, handler), TypeError);
  assert.throws(() => kernel.nextEvent(handler), TypeError);
  assert.equal(kernel.nowUs, 0n);
  assert.equal(kernel.queue.peek()?.type, 'pending');
});

test('rechecks the current time if payload inspection advances the kernel', () => {
  const kernel = new SimulationKernel();
  const payload = new Proxy({}, {
    ownKeys(target) {
      kernel.advanceTo(20n, () => assert.fail());
      return Reflect.ownKeys(target);
    },
  });

  assert.throws(() => kernel.schedule(10n, 'late', payload), /past/i);
  assert.equal(kernel.nowUs, 20n);
  assert.equal(kernel.queue.size, 0);
});
