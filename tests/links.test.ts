import assert from 'node:assert/strict';
import test from 'node:test';
import { EARTH_DAY, signalDelayUs } from '../src/index.js';
import type { LinkConfig } from '../src/index.js';

test('fixed defaults and explicit overrides use symmetric pair keys', () => {
  const defaults = { mode: 'fixed' } as const;
  assert.equal(signalDelayUs('earth', 'moon', 0n, defaults), 1_300_000n);
  assert.equal(signalDelayUs('moon', 'earth', EARTH_DAY, defaults), 1_300_000n);
  assert.equal(signalDelayUs('earth', 'mars', 0n, defaults), 600_000_000n);
  assert.equal(signalDelayUs('mars', 'moon', -EARTH_DAY, defaults), 600_000_000n);
  const custom = { mode: 'fixed', fixedDelaysUs: { 'earth:moon': 9_876_543n } } as const;
  assert.equal(signalDelayUs('moon', 'earth', 0n, custom), 9_876_543n);
  assert.equal(signalDelayUs('earth', 'mars', 0n, custom), 600_000_000n);
  assert.equal(signalDelayUs('earth', 'moon', 0n, defaults), 1_300_000n);
});

test('orbital propagation rounds up at the configured synthetic epoch', () => {
  const orbital = { mode: 'orbital' } as const;
  assert.equal(signalDelayUs('earth', 'moon', 0n, orbital), 1_282_221n);
  assert.equal(signalDelayUs('earth', 'mars', 0n, orbital), 743_058_823n);
  assert.equal(signalDelayUs('moon', 'mars', 0n, orbital), 742_812_076n);
});

test('orbital propagation changes with geometry and stays symmetric at signed times', () => {
  const orbital = { mode: 'orbital' } as const;
  const after = signalDelayUs('earth', 'mars', 30n * EARTH_DAY, orbital);
  // Independent 60-decimal-digit reference for the configured circular model.
  assert.equal(after, 625_188_170n);
  assert.equal(signalDelayUs('mars', 'moon', 30n * EARTH_DAY, orbital), 624_573_659n);
  for (const time of [30n * EARTH_DAY, -30n * EARTH_DAY, 10n ** 400n]) {
    const delay = signalDelayUs('earth', 'mars', time, orbital);
    assert.ok(delay > 250_000_000n && delay < 1_300_000_000n);
    assert.equal(delay, signalDelayUs('mars', 'earth', time, orbital));
    assert.equal(signalDelayUs('earth', 'moon', time, orbital), 1_282_221n);
  }
});

test('same-world paths have zero propagation delay', () => {
  assert.equal(signalDelayUs('earth', 'earth', 0n, { mode: 'fixed' }), 0n);
  assert.equal(signalDelayUs('mars', 'mars', 0n, { mode: 'orbital' }), 0n);
});

test('propagation rejects unsupported worlds and malformed link inputs', () => {
  for (const mode of ['fixed', 'orbital'] as const) {
    assert.throws(() => signalDelayUs('venus', 'venus', 0n, { mode }), RangeError);
    assert.throws(() => signalDelayUs('earth', 'toString', 0n, { mode }), RangeError);
  }
  assert.throws(() => signalDelayUs('earth', 'moon', 0 as unknown as bigint, { mode: 'fixed' }), TypeError);

  for (const candidate of [
    { mode: 'linear' },
    { mode: 'orbital', fixedDelaysUs: { 'earth:moon': 1n } },
    { mode: 'fixed', fixedDelaysUs: null },
    { mode: 'fixed', fixedDelaysUs: [] },
    { mode: 'fixed', fixedDelaysUs: { 'earth:moon': 0n } },
    { mode: 'fixed', fixedDelaysUs: { 'earth:moon': -1n } },
    { mode: 'fixed', fixedDelaysUs: { 'earth:moon': 1.3 } },
    { mode: 'fixed', fixedDelaysUs: { 'earth:moon': NaN } },
    { mode: 'fixed', fixedDelaysUs: { 'earth:moon': undefined } },
    { mode: 'fixed', fixedDelaysUs: { 'earth:venus': 1n } },
    { mode: 'fixed', fixedDelaysUs: { 'moon:earth': 1n } },
  ]) {
    assert.throws(() => signalDelayUs('earth', 'mars', 0n, candidate as LinkConfig), /link/i);
  }
});
