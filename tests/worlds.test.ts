import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WORLDS, EARTH_DAY, MARS_SOL, localTime } from '../src/index.js';
import type { WorldProfile } from '../src/index.js';

test('one Mars sol divides into 24 local clock hours and wraps at midnight', () => {
  assert.equal(MARS_SOL, 88_775_244_000n);
  const mars = { ...DEFAULT_WORLDS.mars, longitudeDeg: 0 };
  const lastTick = localTime(88_775_243_999n, mars);
  assert.deepEqual([lastTick.dayIndex, lastTick.hour, lastTick.minute, lastTick.second], [0n, 23, 59, 59]);
  assert.equal(localTime(44_387_622_000n, mars).hour, 12);
  const nextDay = localTime(88_775_244_000n, mars);
  assert.deepEqual([nextDay.dayIndex, nextDay.hour, nextDay.dayFraction], [1n, 0, 0]);
});

test('positive east longitude advances a mean-solar clock', () => {
  const mars = localTime(0n, DEFAULT_WORLDS.mars);
  assert.deepEqual([mars.hour, mars.minute, mars.second], [9, 9, 36]);
  assert.equal(mars.solarPhase, mars.dayFraction);
  const west = localTime(0n, { ...DEFAULT_WORLDS.mars, longitudeDeg: -137.4 });
  assert.deepEqual([west.dayIndex, west.hour, west.minute, west.second], [-1n, 14, 50, 24]);
});

test('negative timestamps stay in the preceding local day', () => {
  const earth = localTime(-1n, DEFAULT_WORLDS.earth);
  assert.deepEqual([earth.dayIndex, earth.hour, earth.minute, earth.second], [-1n, 23, 59, 59]);
  assert.ok(earth.dayFraction > 0.999999);
  assert.ok(earth.dayFraction < 1);
  assert.equal(localTime(-EARTH_DAY, DEFAULT_WORLDS.earth).dayIndex, -1n);
});

test('the Moon civil clock and solar phase advance on independent cycles', () => {
  const moon = DEFAULT_WORLDS.moon;
  assert.equal(moon.dayLengthUs, 86_400_000_000n);
  assert.equal(moon.solarDayLengthUs, 2_551_442_976_000n);
  const afterCivilDay = localTime(EARTH_DAY, moon);
  assert.deepEqual([afterCivilDay.dayIndex, afterCivilDay.dayFraction], [1n, 0]);
  assert.ok(afterCivilDay.solarPhase > 0.03);
  assert.ok(afterCivilDay.solarPhase < 0.04);
  const afterSolarDay = localTime(2_551_442_976_000n, moon);
  assert.equal(afterSolarDay.solarPhase, 0);
  assert.equal(afterSolarDay.dayIndex, 29n);
  assert.ok(afterSolarDay.dayFraction > 0.5);
});

test('civil offset moves display time and longitude moves solar phase', () => {
  const earth = localTime(0n, {
    ...DEFAULT_WORLDS.earth,
    civilOffsetUs: 3_600_000_000n,
    longitudeDeg: 90,
  });
  assert.equal(earth.hour, 1);
  assert.equal(earth.solarPhase, 0.25);

  const mars = localTime(0n, { ...DEFAULT_WORLDS.mars, civilOffsetUs: 3_600_000_000n });
  assert.equal(mars.hour, 9);
  assert.equal(mars.minute, 9);
});

test('seasons wrap at exact positive and negative year boundaries', () => {
  for (const [world, year] of [
    [DEFAULT_WORLDS.earth, 31_556_952_000_000n],
    [DEFAULT_WORLDS.mars, 59_354_424_000_000n],
  ] as const) {
    assert.equal(world.seasonalYearUs, year);
    assert.equal(localTime(year / 2n, world).seasonFraction, 0.5);
    assert.equal(localTime(year - 1n, world).seasonYear, 0n);
    assert.deepEqual(
      [localTime(year, world).seasonYear, localTime(year, world).seasonFraction],
      [1n, 0],
    );
    assert.equal(localTime(-1n, world).seasonYear, -1n);
    assert.equal(localTime(-year, world).seasonFraction, 0);
  }
});

test('phase fractions remain below one even with arbitrarily large cycles', () => {
  const cycle = 10n ** 400n;
  const world = {
    ...DEFAULT_WORLDS.earth,
    dayLengthUs: cycle,
    solarDayLengthUs: cycle,
    seasonalYearUs: cycle,
  };
  const lastTick = localTime(cycle - 1n, world);
  for (const phase of [lastTick.dayFraction, lastTick.solarPhase, lastTick.seasonFraction]) {
    assert.ok(phase > 0.999999 && phase < 1);
  }
  assert.equal(lastTick.second, 59);
  assert.equal(localTime(cycle / 2n, world).dayFraction, 0.5);
});

test('default profiles are immutable and invalid profiles or timestamps are rejected', () => {
  assert.ok(Object.isFrozen(DEFAULT_WORLDS));
  assert.ok(Object.isFrozen(DEFAULT_WORLDS.earth));
  const earth = DEFAULT_WORLDS.earth;
  for (const overrides of [
    { id: '' },
    { name: '  ' },
    { dayLengthUs: 0n },
    { solarDayLengthUs: -1n },
    { seasonalYearUs: 86_400_000_000 },
    { longitudeDeg: NaN },
    { longitudeDeg: 181 },
    { longitudeDeg: -181 },
    { clockMode: 'unknown' },
    { civilOffsetUs: 0 },
  ]) {
    assert.throws(() => localTime(0n, { ...earth, ...overrides } as WorldProfile), /world/i);
  }
  assert.throws(() => localTime(0n, null as unknown as WorldProfile), TypeError);
  assert.throws(() => localTime(0 as unknown as bigint, earth), TypeError);
});
