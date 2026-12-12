export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

const MAX_JSON_DEPTH = 128;

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

export function cloneJson(value: unknown): JsonValue {
  return clone(value, new Set(), 0);
}

function clone(value: unknown, ancestors: Set<object>, depth: number): JsonValue {
  if (depth > MAX_JSON_DEPTH) {
    throw new RangeError(`JSON values may be at most ${MAX_JSON_DEPTH} levels deep`);
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  const isArray = Array.isArray(value);
  if (!isArray && !isPlainRecord(value)) {
    throw new TypeError('Expected a finite JSON value');
  }
  if (ancestors.has(value)) {
    throw new TypeError('JSON values cannot contain cycles');
  }

  ancestors.add(value);
  const keys = Reflect.ownKeys(value);
  let copy: JsonValue;
  if (isArray) {
    if (keys.length !== value.length + 1) {
      throw new TypeError('JSON arrays must contain only indexed values without gaps');
    }
    const items: JsonValue[] = [];
    for (let index = 0; index < value.length; index++) {
      const item = readJsonProperty(value, String(index));
      items.push(clone(item, ancestors, depth + 1));
    }
    copy = items;
  } else {
    const entries: [string, JsonValue][] = [];
    for (const key of keys) {
      if (typeof key !== 'string') {
        throw new TypeError('JSON object keys must be strings');
      }
      entries.push([key, clone(readJsonProperty(value, key), ancestors, depth + 1)]);
    }
    copy = Object.fromEntries(entries);
  }
  ancestors.delete(value);
  return copy;
}

function readJsonProperty(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor?.enumerable !== true || !('value' in descriptor)) {
    throw new TypeError('JSON properties must be enumerable data properties');
  }
  return descriptor.value as unknown;
}
