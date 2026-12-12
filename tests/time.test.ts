import assert from 'node:assert/strict';
import test from 'node:test';
import { EARTH_DAY, SECOND, floorDiv, mod, seconds, toSeconds } from '../src/index.js';

test('converts seconds to microseconds with one rounding step', () => {
  assert.equal(SECOND, 1_000_000n);
  assert.equal(EARTH_DAY, 86_400_000_000n);
  assert.equal(seconds(0.000001), 1n);
  assert.equal(seconds(0.00000149), 1n);
  assert.equal(seconds(0.0000015), 2n);
  assert.equal(seconds(-0.5), -500_000n);
  assert.equal(toSeconds(1_500_001n), 1.500001);
});

test('rejects numeric conversions outside the safe microsecond range', () => {
  for (const value of [NaN, Infinity, -Infinity, 10_000_000_000, -10_000_000_000]) {
    assert.throws(() => seconds(value), RangeError);
  }
  assert.throws(() => toSeconds(9_007_199_254_740_992n), RangeError);
  assert.throws(() => toSeconds(-9_007_199_254_740_992n), RangeError);
});

test('rejects in-range microseconds that would change when converted to seconds and back', () => {
  for (const value of [
    8_589_934_592_000_001n,
    -8_589_934_592_000_001n,
    9_007_199_254_740_991n,
    -9_007_199_254_740_991n,
  ]) {
    assert.throws(() => toSeconds(value), RangeError, String(value));
  }
});

test('round-trips large signed values that retain microsecond precision', () => {
  assert.equal(toSeconds(8_589_934_592_000_002n), 8_589_934_592.000002);
  assert.equal(toSeconds(-8_589_934_592_000_002n), -8_589_934_592.000002);
});

test('uses floor division and the corresponding remainder for signed offsets', () => {
  assert.equal(floorDiv(-1n, 10n), -1n);
  assert.equal(mod(-1n, 10n), 9n);
  assert.equal(floorDiv(1n, -10n), -1n);
  assert.equal(mod(1n, -10n), -9n);
  assert.equal(floorDiv(-20n, 10n), -2n);
  assert.equal(mod(-20n, 10n), 0n);
  assert.throws(() => floorDiv(1n, 0n), RangeError);
  assert.throws(() => mod(1n, 0n), RangeError);
});
