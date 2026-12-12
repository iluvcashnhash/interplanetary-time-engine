import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WORLDS, nextLocalOccurrence } from '../src/index.js';

test('an exact occurrence can be included explicitly or skipped by default', () => {
  const earth = DEFAULT_WORLDS.earth;
  const nineAm = 32_400_000_000n;
  assert.equal(nextLocalOccurrence(nineAm - 1n, earth, 540), nineAm);
  assert.equal(nextLocalOccurrence(nineAm, earth, 540, true), nineAm);
  assert.equal(nextLocalOccurrence(nineAm, earth, 540), 118_800_000_000n);
  assert.equal(nextLocalOccurrence(-1n, earth, 540), nineAm);
  assert.equal(nextLocalOccurrence(-54_000_000_000n, earth, 540, true), -54_000_000_000n);
});

test('a fractional minute boundary rounds up and qualifies as inclusive', () => {
  const world = { ...DEFAULT_WORLDS.earth, dayLengthUs: 2_000n };
  assert.equal(nextLocalOccurrence(0n, world, 1), 2n);
  assert.equal(nextLocalOccurrence(1n, world, 1), 2n);
  assert.equal(nextLocalOccurrence(2n, world, 1, true), 2n);
  assert.equal(nextLocalOccurrence(2n, world, 1), 2_002n);
  assert.equal(nextLocalOccurrence(-1_999n, world, 1), -1_998n);
});

test('rounding a late boundary to midnight keeps that tick inclusive', () => {
  const world = { ...DEFAULT_WORLDS.earth, dayLengthUs: 100n };
  assert.equal(nextLocalOccurrence(99n, world, 1439), 100n);
  assert.equal(nextLocalOccurrence(100n, world, 1439, true), 100n);
  assert.equal(nextLocalOccurrence(100n, world, 1439), 200n);
});

test('many-sol recurrence stays anchored to the clock phase and civil offsets', () => {
  const sol = 88_775_244_000n;
  const mars = DEFAULT_WORLDS.mars;
  const crossing = 20_000n * sol - 591_834_960n;
  assert.equal(nextLocalOccurrence(crossing - 1n, mars, 540), crossing);
  assert.equal(nextLocalOccurrence(crossing, mars, 540), crossing + sol);

  const fractionalSol = { ...mars, dayLengthUs: sol + 1n, longitudeDeg: 0 };
  const fractionalCrossing = 20_000n * (sol + 1n) + 33_290_716_501n;
  assert.equal(nextLocalOccurrence(fractionalCrossing - 1n, fractionalSol, 540), fractionalCrossing);
  assert.equal(nextLocalOccurrence(fractionalCrossing, fractionalSol, 540), fractionalCrossing + sol + 1n);

  const offset = { ...DEFAULT_WORLDS.earth, civilOffsetUs: -3_600_000_000n };
  assert.equal(nextLocalOccurrence(0n, offset, 540), 36_000_000_000n);
});

test('recurrence rejects invalid minutes, profiles and arguments', () => {
  const earth = DEFAULT_WORLDS.earth;
  for (const minute of [-1, 1440, 0.5, NaN, Infinity, '540' as unknown as number]) {
    assert.throws(() => nextLocalOccurrence(0n, earth, minute), RangeError);
  }
  assert.throws(() => nextLocalOccurrence(0n, { ...earth, dayLengthUs: 0n }, 540), RangeError);
  assert.throws(() => nextLocalOccurrence(0 as unknown as bigint, earth, 540), TypeError);
  assert.throws(() => nextLocalOccurrence(0n, earth, 540, 1 as unknown as boolean), TypeError);
});

test('mean-solar recurrences apply small east longitudes with microsecond resolution', () => {
  const world = {
    ...DEFAULT_WORLDS.mars,
    dayLengthUs: 3_600_000_000_000n,
    longitudeDeg: 1e-10,
  };
  assert.equal(nextLocalOccurrence(-2n, world, 0), -1n);
});
