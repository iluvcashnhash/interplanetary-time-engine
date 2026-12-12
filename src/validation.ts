import { isPlainRecord } from './json.js';

export const MAX_LIVE = 10_000;
export const MAX_COMMANDS = 10_000;
export const HISTORY = 2_000;
const MAX_TIME_CHARS = 256;
const MAX_BYTES = 5 * 1024 * 1024;
const encoder = new TextEncoder();

export function check(value: unknown, description: string): asserts value {
  if (!value) throw new RangeError(`Invalid ${description}`);
}

export function count(value: unknown): asserts value is number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, 'counter');
}

export function record(value: unknown, fields: string): asserts value is Record<string, unknown> {
  const keys = fields.split(' ');
  check(isPlainRecord(value) && Object.keys(value).length === keys.length &&
    keys.every(k => Object.hasOwn(value, k)), `fields (expected ${fields})`);
}

export function array(value: unknown, limit: number): asserts value is unknown[] {
  check(Array.isArray(value) && value.length <= limit, `array or limit of ${limit}`);
}

/** Detach plain data without invoking getters or toJSON. Budget shared references by
 * expanded size too, so a small object graph cannot explode during decoding. */
export function readData(input: unknown, wire = false): unknown {
  let remaining = MAX_BYTES;
  function spend(bytes: number) {
    remaining -= bytes;
    check(remaining >= 0, 'size (5 MiB limit)');
  }
  function measure(value: string) {
    check(value.length <= remaining, 'size (5 MiB limit)');
    spend(encoder.encode(JSON.stringify(value)).byteLength);
  }
  if (wire && typeof input === 'string') {
    check(input.length <= MAX_BYTES && encoder.encode(input).length <= MAX_BYTES, 'size (5 MiB limit)');
    input = JSON.parse(input) as unknown;
  }
  function visit(value: unknown, key: string, depth: number): unknown {
    check(depth <= 16, 'nesting depth');
    if (typeof value === 'string') {
      measure(value);
      if (wire && ((key.endsWith('Us') && key !== 'fixedDelaysUs') || key.includes(':'))) {
        check(value.length <= MAX_TIME_CHARS && /^(?:0|-?[1-9][0-9]*)$/.test(value), 'decimal time');
        return BigInt(value);
      }
      return value;
    }
    if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
      spend(JSON.stringify(value).length);
      return value;
    }
    if (!wire && typeof value === 'bigint') {
      measure(String(value));
      return value;
    }
    const list = Array.isArray(value);
    check(list || isPlainRecord(value), 'plain JSON value');
    const keys = Reflect.ownKeys(value);
    const size = list ? value.length : keys.length;
    spend(2 + Math.max(0, size - 1));
    if (list) check(keys.length === size + 1, 'dense array');
    const result: Record<string, unknown> = {};
    const items: unknown[] = [];
    for (let i = 0; i < size; i++) {
      const field = list ? String(i) : keys[i];
      check(typeof field === 'string' && !['constructor', 'prototype', '__proto__'].includes(field), 'key');
      const property = Object.getOwnPropertyDescriptor(value, field);
      check(property?.enumerable && 'value' in property, 'data property');
      if (!list) {
        measure(field);
        spend(1);
      }
      const child = visit(property.value, field, depth + 1);
      if (list) items.push(child);
      else result[field] = child;
    }
    return list ? items : result;
  }
  return visit(input, '', 0);
}

export function encode<T>(data: T): import('./simulation-types.js').Encoded<T> {
  return JSON.parse(JSON.stringify(data, (_, value: unknown) => {
    if (typeof value !== 'bigint') return value;
    const decimal = String(value);
    check(decimal.length <= MAX_TIME_CHARS, `decimal time (${MAX_TIME_CHARS} character limit)`);
    return decimal;
  }));
}
