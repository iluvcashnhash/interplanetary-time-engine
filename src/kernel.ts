import { EventQueue } from './events.js';
import type { ScheduledEvent } from './events.js';
import { cloneJson } from './json.js';
import type { JsonValue } from './json.js';
import { validateSimTime } from './time.js';
import type { SimTime } from './time.js';

const DEFAULT_EVENT_BUDGET = 100_000;

export type EventHandler = (event: ScheduledEvent) => void;
export type EventQueueView = Readonly<Pick<EventQueue, 'peek' | 'size' | 'snapshot'>>;

export interface AdvanceResult {
  reachedTarget: boolean;
  processed: number;
}

export class SimulationKernel {
  #queue = new EventQueue();
  #nowUs: SimTime;
  #advancing = false;
  readonly #queueView: EventQueueView;

  constructor(nowUs: SimTime = 0n) {
    validateSimTime(nowUs, 'Initial time');
    this.#nowUs = nowUs;
    const kernel = this;
    this.#queueView = Object.freeze({
      get size() { return kernel.#queue.size; },
      peek: () => kernel.#queue.peek(),
      snapshot: () => kernel.#queue.snapshot(),
    });
  }

  get nowUs(): SimTime {
    return this.#nowUs;
  }

  get queue(): EventQueueView {
    return this.#queueView;
  }

  schedule(timeUs: SimTime, type: string, payload: JsonValue, priority = 0): ScheduledEvent {
    validateSimTime(timeUs, 'Event time');
    // Copy before reading the current clock because object inspection can run caller code.
    const copiedPayload = cloneJson(payload);
    if (timeUs < this.#nowUs) {
      throw new RangeError('Cannot schedule an event at a past time');
    }
    return this.#queue.schedule(timeUs, type, copiedPayload, priority);
  }

  /**
   * Dispatches events due at or before the target using a synchronous handler.
   * A thrown handler error stops the advance at that event and leaves later events queued.
   */
  advanceTo(
    targetUs: SimTime,
    handler: EventHandler,
    { maxEvents = DEFAULT_EVENT_BUDGET }: { maxEvents?: number } = {},
  ): AdvanceResult {
    this.#validateHandler(handler);
    validateSimTime(targetUs, 'Target time');
    if (targetUs < this.#nowUs) {
      throw new RangeError('Cannot advance to a past time');
    }
    if (!Number.isSafeInteger(maxEvents) || maxEvents < 0) {
      throw new RangeError('Event budget must be a nonnegative safe integer');
    }

    this.#advancing = true;
    try {
      let processed = 0;
      while (true) {
        const pending = this.#queue.peek();
        if (pending === undefined || pending.timeUs > targetUs) {
          this.#nowUs = targetUs;
          return { reachedTarget: true, processed };
        }
        if (processed === maxEvents) {
          return { reachedTarget: false, processed };
        }
        const event = this.#queue.pop()!;
        this.#nowUs = event.timeUs;
        handler(event);
        processed++;
      }
    } finally {
      this.#advancing = false;
    }
  }

  nextEvent(handler: EventHandler): boolean {
    this.#validateHandler(handler);
    const pending = this.#queue.peek();
    if (pending === undefined) {
      return false;
    }
    this.advanceTo(pending.timeUs, handler, { maxEvents: 1 });
    return true;
  }

  static restore(nowUs: SimTime, snapshot: unknown): SimulationKernel {
    const kernel = new SimulationKernel(nowUs);
    const queue = EventQueue.restore(snapshot);
    const first = queue.peek();
    if (first !== undefined && first.timeUs < nowUs) {
      throw new RangeError('Cannot restore an event at a past time');
    }
    kernel.#queue = queue;
    return kernel;
  }

  #validateHandler(handler: EventHandler): void {
    if (this.#advancing) {
      throw new Error('The simulation is already advancing');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('Event handler must be a function');
    }
  }
}
