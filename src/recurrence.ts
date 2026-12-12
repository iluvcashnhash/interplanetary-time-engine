import { mod, validateSimTime } from './time.js';
import type { SimTime } from './time.js';
import { localClockOffsetUs, validateWorldProfile } from './worlds.js';
import type { WorldProfile } from './worlds.js';

const MINUTES_PER_DAY = 1_440n;

export function nextLocalOccurrence(
  afterUs: SimTime,
  world: WorldProfile,
  minuteOfDay: number,
  atOrAfter = false,
): SimTime {
  validateSimTime(afterUs, 'After time');
  validateWorldProfile(world);
  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay >= Number(MINUTES_PER_DAY)) {
    throw new RangeError('Minute of day must be an integer from 0 to 1439');
  }
  if (typeof atOrAfter !== 'boolean') {
    throw new TypeError('atOrAfter must be a boolean');
  }

  const numerator = BigInt(minuteOfDay) * world.dayLengthUs;
  const minuteOffsetUs = (numerator + MINUTES_PER_DAY - 1n) / MINUTES_PER_DAY;
  const firstUs = atOrAfter ? afterUs : afterUs + 1n;
  const anchorUs = minuteOffsetUs - localClockOffsetUs(world);
  // Each occurrence differs from the rounded day-zero anchor by a whole number of days.
  return firstUs + mod(anchorUs - firstUs, world.dayLengthUs);
}
