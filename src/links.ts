import { EARTH_DAY, SECOND, mod, validateSimTime } from './time.js';
import type { Duration, SimTime } from './time.js';
import { DEFAULT_WORLDS } from './worlds.js';
import type { WorldId } from './worlds.js';

const FIXED_DELAYS_US = Object.freeze({
  'earth:mars': 600_000_000n,
  'earth:moon': 1_300_000n,
  'mars:moon': 600_000_000n,
});

export type LinkPairKey = keyof typeof FIXED_DELAYS_US;

export type LinkConfig =
  | { readonly mode: 'fixed'; readonly fixedDelaysUs?: Readonly<Partial<Record<LinkPairKey, Duration>>> }
  | { readonly mode: 'orbital' };

const AU_METERS = 149_597_870_700;
const LIGHT_SPEED_METERS_PER_SECOND = 299_792_458;
const MARS_RADIUS_METERS = 1.523679 * AU_METERS;
const MOON_RADIUS_METERS = 384_400_000;

// Periods in tenths of a microsecond preserve the decimal Earth period exactly.
const EARTH_PERIOD_TENTHS_US = EARTH_DAY * 365_256_363_004n / 100_000_000n;
const MARS_PERIOD_TENTHS_US = EARTH_DAY * 68_698n / 10n;
const MOON_PERIOD_TENTHS_US = EARTH_DAY * 27_321_661n / 100_000n;

function requirePlainObject(value: unknown, label: string): asserts value is Record<PropertyKey, unknown> {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(`${label} must be a plain object`);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${label} must be a plain object`);
  }
}

export function validateLinkConfig(config: unknown): asserts config is LinkConfig {
  requirePlainObject(config, 'Link config');
  if (config.mode !== 'fixed' && config.mode !== 'orbital') {
    throw new RangeError('Link mode must be fixed or orbital');
  }
  if (config.mode === 'orbital') {
    if (Object.hasOwn(config, 'fixedDelaysUs')) {
      throw new TypeError('Link fixedDelaysUs is only valid in fixed mode');
    }
    return;
  }

  const delays = config.fixedDelaysUs;
  if (delays === undefined) {
    return;
  }
  requirePlainObject(delays, 'Link fixedDelaysUs');
  for (const pair of Reflect.ownKeys(delays)) {
    if (!Object.hasOwn(FIXED_DELAYS_US, pair)) {
      throw new RangeError(`Unknown link pair: ${String(pair)}`);
    }
    const delay = delays[pair];
    validateSimTime(delay, `Link delay for ${String(pair)}`);
    if (delay <= 0n) {
      throw new RangeError(`Link delay for ${String(pair)} must be positive`);
    }
  }
}

function validateWorldId(id: unknown): asserts id is WorldId {
  if (typeof id !== 'string' || !Object.hasOwn(DEFAULT_WORLDS, id)) {
    throw new RangeError('Link world must be earth, moon, or mars');
  }
}

function circularPosition(
  radiusMeters: number,
  periodTenthsUs: bigint,
  initialPhase: number,
  timeUs: SimTime,
): readonly [number, number] {
  const elapsed = mod(timeUs * 10n, periodTenthsUs);
  const angle = initialPhase + 2 * Math.PI * Number(elapsed) / Number(periodTenthsUs);
  return [radiusMeters * Math.cos(angle), radiusMeters * Math.sin(angle)];
}

function position(id: WorldId, timeUs: SimTime): readonly [number, number] {
  if (id === 'mars') {
    return circularPosition(MARS_RADIUS_METERS, MARS_PERIOD_TENTHS_US, 1.2, timeUs);
  }

  const earth = circularPosition(AU_METERS, EARTH_PERIOD_TENTHS_US, 0, timeUs);
  if (id === 'earth') {
    return earth;
  }

  const [x, y] = circularPosition(MOON_RADIUS_METERS, MOON_PERIOD_TENTHS_US, 0.5, timeUs);
  return [earth[0] + x, earth[1] + y];
}

export function signalDelayUs(
  fromId: string,
  toId: string,
  timeUs: SimTime,
  config: LinkConfig,
): Duration {
  validateWorldId(fromId);
  validateWorldId(toId);
  validateSimTime(timeUs, 'Link send time');
  validateLinkConfig(config);
  if (fromId === toId) {
    return 0n;
  }
  if (config.mode === 'fixed') {
    const pair = (fromId < toId ? `${fromId}:${toId}` : `${toId}:${fromId}`) as LinkPairKey;
    const delays = config.fixedDelaysUs;
    return delays && Object.hasOwn(delays, pair) ? delays[pair]! : FIXED_DELAYS_US[pair];
  }

  const [fromX, fromY] = position(fromId, timeUs);
  const [toX, toY] = position(toId, timeUs);
  const distance = Math.hypot(fromX - toX, fromY - toY);
  const delayUs = Math.ceil(distance / LIGHT_SPEED_METERS_PER_SECOND * Number(SECOND));
  if (delayUs <= 0) {
    throw new RangeError('Inter-world link delay must be positive');
  }
  return BigInt(delayUs);
}
