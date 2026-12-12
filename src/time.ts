export type SimTime = bigint;
export type Duration = bigint;

export const SECOND = 1_000_000n;
export const EARTH_DAY = 86_400_000_000n;

const MAX_SAFE_MICROSECONDS = BigInt(Number.MAX_SAFE_INTEGER);

export function seconds(value: number): Duration {
  if (!Number.isFinite(value)) {
    throw new RangeError('Seconds must be finite');
  }
  const microseconds = Math.round(value * Number(SECOND));
  if (!Number.isSafeInteger(microseconds)) {
    throw new RangeError('Seconds must round to a safe integer number of microseconds');
  }
  return BigInt(microseconds);
}

/** Converts to floating-point seconds when the microseconds survive a round trip. */
export function toSeconds(value: Duration): number {
  if (typeof value !== 'bigint') {
    throw new TypeError('Microseconds must be a bigint');
  }
  if (value < -MAX_SAFE_MICROSECONDS || value > MAX_SAFE_MICROSECONDS) {
    throw new RangeError('Microseconds must be within the safe integer range');
  }
  const result = Number(value) / Number(SECOND);
  if (seconds(result) !== value) {
    throw new RangeError('Microseconds cannot round-trip through numeric seconds');
  }
  return result;
}

export function floorDiv(value: bigint, divisor: bigint): bigint {
  return (value - mod(value, divisor)) / divisor;
}

/** Returns the remainder for floor division, with the sign of the divisor. */
export function mod(value: bigint, divisor: bigint): bigint {
  const remainder = value % divisor;
  if (remainder !== 0n && (remainder < 0n) !== (divisor < 0n)) {
    return remainder + divisor;
  }
  return remainder;
}

export function validateSimTime(value: unknown, name: string): asserts value is SimTime {
  if (typeof value !== 'bigint') {
    throw new TypeError(`${name} must be a bigint in microseconds`);
  }
}
