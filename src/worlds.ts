import { EARTH_DAY, floorDiv, mod, validateSimTime } from './time.js';
import type { Duration, SimTime } from './time.js';

export const MARS_SOL = 88_775_244_000n;

const MOON_SOLAR_DAY = EARTH_DAY * 2_953_059n / 100_000n;
const EARTH_SEASONAL_YEAR = EARTH_DAY * 3_652_425n / 10_000n;
const MARS_SEASONAL_YEAR = EARTH_DAY * 6_869_725n / 10_000n;
const FRACTION_SCALE = 2n ** 53n;
const MAX_FRACTION = 1 - 1 / Number(FRACTION_SCALE);

export interface WorldProfile {
  readonly id: string;
  readonly name: string;
  readonly dayLengthUs: Duration;
  readonly solarDayLengthUs: Duration;
  readonly seasonalYearUs: Duration;
  readonly longitudeDeg: number;
  readonly clockMode: 'civil' | 'mean-solar';
  readonly civilOffsetUs: Duration;
}

export interface LocalTime {
  readonly dayIndex: bigint;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly dayFraction: number;
  readonly solarPhase: number;
  readonly seasonFraction: number;
  readonly seasonYear: bigint;
}

export const DEFAULT_WORLDS = Object.freeze({
  earth: Object.freeze({
    id: 'earth',
    name: 'Earth',
    dayLengthUs: EARTH_DAY,
    solarDayLengthUs: EARTH_DAY,
    seasonalYearUs: EARTH_SEASONAL_YEAR,
    longitudeDeg: 0,
    clockMode: 'civil',
    civilOffsetUs: 0n,
  } satisfies WorldProfile),
  moon: Object.freeze({
    id: 'moon',
    name: 'Moon',
    dayLengthUs: EARTH_DAY,
    solarDayLengthUs: MOON_SOLAR_DAY,
    seasonalYearUs: EARTH_SEASONAL_YEAR,
    longitudeDeg: 0,
    clockMode: 'civil',
    civilOffsetUs: 0n,
  } satisfies WorldProfile),
  mars: Object.freeze({
    id: 'mars',
    name: 'Mars',
    dayLengthUs: MARS_SOL,
    solarDayLengthUs: MARS_SOL,
    seasonalYearUs: MARS_SEASONAL_YEAR,
    longitudeDeg: 137.4,
    clockMode: 'mean-solar',
    civilOffsetUs: 0n,
  } satisfies WorldProfile),
});

export type WorldId = keyof typeof DEFAULT_WORLDS;

export function validateWorldProfile(world: unknown): asserts world is WorldProfile {
  if (world === null || typeof world !== 'object' || Array.isArray(world)) {
    throw new TypeError('World profile must be an object');
  }
  const profile = world as Partial<WorldProfile>;
  for (const field of ['id', 'name'] as const) {
    if (typeof profile[field] !== 'string' || profile[field].trim().length === 0) {
      throw new TypeError(`World ${field} must be a nonempty string`);
    }
  }
  for (const field of ['dayLengthUs', 'solarDayLengthUs', 'seasonalYearUs'] as const) {
    const length = profile[field];
    validateSimTime(length, `World ${field}`);
    if (length <= 0n) {
      throw new RangeError(`World ${field} must be positive`);
    }
  }
  if (typeof profile.longitudeDeg !== 'number' || !Number.isFinite(profile.longitudeDeg)
      || Math.abs(profile.longitudeDeg) > 180) {
    throw new RangeError('World longitudeDeg must be a finite number from -180 to 180');
  }
  if (profile.clockMode !== 'civil' && profile.clockMode !== 'mean-solar') {
    throw new RangeError('World clockMode must be civil or mean-solar');
  }
  validateSimTime(profile.civilOffsetUs, 'World civilOffsetUs');
}

/** Reads the numeric longitude as a decimal and rounds its offset to the nearest microsecond, ties east. */
function longitudeOffsetUs(longitudeDeg: number, cycleUs: Duration): Duration {
  const [mantissa = '0', exponent = '0'] = longitudeDeg.toString().split('e');
  const fractionalPlaces = mantissa.split('.')[1]?.length ?? 0;
  const unitsPerTurn = 360n * 10n ** BigInt(fractionalPlaces - Number(exponent));
  const numerator = BigInt(mantissa.replace('.', '')) * cycleUs;
  return floorDiv(numerator + unitsPerTurn / 2n, unitsPerTurn);
}

export function localClockOffsetUs(world: WorldProfile): Duration {
  return world.clockMode === 'civil' ? world.civilOffsetUs : longitudeOffsetUs(world.longitudeDeg, world.dayLengthUs);
}

function phaseFraction(elapsedUs: Duration, cycleUs: Duration): number {
  const cycle = Number(cycleUs);
  const fraction = Number.isFinite(cycle)
    ? Number(elapsedUs) / cycle
    : Number(elapsedUs * FRACTION_SCALE / cycleUs) / Number(FRACTION_SCALE);
  return Math.min(fraction, MAX_FRACTION);
}

export function localTime(timeUs: SimTime, world: WorldProfile): LocalTime {
  validateSimTime(timeUs, 'Time');
  validateWorldProfile(world);

  const localUs = timeUs + localClockOffsetUs(world);
  const elapsedUs = mod(localUs, world.dayLengthUs);
  const clockSeconds = Number(elapsedUs * 86_400n / world.dayLengthUs);
  const solarUs = timeUs + longitudeOffsetUs(world.longitudeDeg, world.solarDayLengthUs);

  return {
    dayIndex: floorDiv(localUs, world.dayLengthUs),
    hour: Math.floor(clockSeconds / 3_600),
    minute: Math.floor(clockSeconds / 60) % 60,
    second: clockSeconds % 60,
    dayFraction: phaseFraction(elapsedUs, world.dayLengthUs),
    solarPhase: phaseFraction(mod(solarUs, world.solarDayLengthUs), world.solarDayLengthUs),
    seasonFraction: phaseFraction(mod(timeUs, world.seasonalYearUs), world.seasonalYearUs),
    seasonYear: floorDiv(timeUs, world.seasonalYearUs),
  };
}
