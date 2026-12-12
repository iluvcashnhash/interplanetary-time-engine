import { cloneJson, isPlainRecord } from './json.js';
import type { JsonValue } from './json.js';
import { validateSimTime } from './time.js';
import type { SimTime } from './time.js';

export interface ScheduledEvent {
  id: string;
  timeUs: SimTime;
  priority: number;
  sequence: number;
  type: string;
  payload: JsonValue;
}

export interface EventQueueSnapshot {
  nextSequence: number;
  events: ScheduledEvent[];
}

function compareEvents(a: ScheduledEvent, b: ScheduledEvent): number {
  if (a.timeUs !== b.timeUs) {
    return a.timeUs < b.timeUs ? -1 : 1;
  }
  return a.priority - b.priority || a.sequence - b.sequence;
}

function copyEvent(event: ScheduledEvent): ScheduledEvent {
  return { ...event, payload: cloneJson(event.payload) };
}

function isSequence(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPriority(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isEventType(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function eventId(sequence: number): string {
  return `event-${sequence}`;
}

export class EventQueue {
  #heap: ScheduledEvent[] = [];
  #nextSequence = 0;

  get size(): number {
    return this.#heap.length;
  }

  schedule(timeUs: SimTime, type: string, payload: JsonValue, priority = 0): ScheduledEvent {
    validateSimTime(timeUs, 'Event time');
    if (!isEventType(type)) {
      throw new TypeError('Event type must be a nonempty string');
    }
    if (!isPriority(priority)) {
      throw new RangeError('Event priority must be a safe integer');
    }
    const copiedPayload = cloneJson(payload);
    if (this.#nextSequence === Number.MAX_SAFE_INTEGER) {
      throw new RangeError('Event sequence exhausted');
    }

    const sequence = this.#nextSequence++;
    const event = { id: eventId(sequence), timeUs, priority, sequence, type, payload: copiedPayload };
    this.#insert(event);
    return copyEvent(event);
  }

  peek(): ScheduledEvent | undefined {
    const event = this.#heap[0];
    return event && copyEvent(event);
  }

  pop(): ScheduledEvent | undefined {
    const event = this.#heap[0];
    if (event === undefined) {
      return undefined;
    }

    const tail = this.#heap.pop()!;
    if (this.#heap.length > 0) {
      this.#heap[0] = tail;
      this.#siftDown();
    }
    return event;
  }

  snapshot(): EventQueueSnapshot {
    return {
      nextSequence: this.#nextSequence,
      events: this.#heap.map(copyEvent).sort(compareEvents),
    };
  }

  static restore(value: unknown): EventQueue {
    if (!isPlainRecord(value)) {
      throw new TypeError('Expected an event queue snapshot');
    }
    const { nextSequence, events } = value;
    if (!isSequence(nextSequence) || !Array.isArray(events)) {
      throw new TypeError('Invalid event queue snapshot sequence or events');
    }

    const queue = new EventQueue();
    queue.#nextSequence = nextSequence;
    const sequences = new Set<number>();
    let previous: ScheduledEvent | undefined;
    for (const raw of events as unknown[]) {
      if (!isPlainRecord(raw)) {
        throw new TypeError('Expected a scheduled event record');
      }

      const { id, timeUs, priority, sequence, type, payload } = raw;
      validateSimTime(timeUs, 'Event time');
      if (!isEventType(type) || !isPriority(priority)) {
        throw new TypeError('Invalid restored event type or priority');
      }
      if (!isSequence(sequence) || sequence >= nextSequence) {
        throw new RangeError('Event sequence must precede the next sequence');
      }
      if (id !== eventId(sequence)) {
        throw new RangeError('Event ID must match its sequence');
      }
      if (sequences.has(sequence)) {
        throw new RangeError('Restored event sequences must be unique');
      }

      const event = { id, timeUs, priority, sequence, type, payload: cloneJson(payload) };
      if (previous !== undefined && compareEvents(previous, event) >= 0) {
        throw new RangeError('Restored events must be in dispatch order');
      }
      sequences.add(sequence);
      queue.#heap.push(event);
      previous = event;
    }
    return queue;
  }

  #insert(event: ScheduledEvent): void {
    let index = this.#heap.length;
    this.#heap.push(event);
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      const parent = this.#heap[parentIndex]!;
      if (compareEvents(parent, event) <= 0) {
        break;
      }
      this.#heap[index] = parent;
      index = parentIndex;
    }
    this.#heap[index] = event;
  }

  #siftDown(): void {
    let index = 0;
    const event = this.#heap[index]!;
    while (true) {
      const left = 2 * index + 1;
      if (left >= this.#heap.length) {
        break;
      }
      const right = left + 1;
      let childIndex = left;
      if (right < this.#heap.length && compareEvents(this.#heap[right]!, this.#heap[left]!) < 0) {
        childIndex = right;
      }
      const child = this.#heap[childIndex]!;
      if (compareEvents(event, child) <= 0) {
        break;
      }
      this.#heap[index] = child;
      index = childIndex;
    }
    this.#heap[index] = event;
  }
}
