import { Simulation } from './simulation.js';
import { readJournal } from './snapshot.js';
import { check, count, readData } from './validation.js';

export const DEFAULT_REPLAY_EVENT_BUDGET = 100_000;

interface ReplayOptions {
  maxEvents?: number;
}

/** Reconstruct a journal synchronously. */
export function replay(input: unknown, options?: ReplayOptions): Simulation {
  const reconstruction = replayChunks(input, options);
  let result = reconstruction.next();
  while (!result.done) result = reconstruction.next();
  return result.value;
}

/**
 * Yield between batches of at most chunkSize events and commands, including initial commands.
 * The journal and total event budget are checked on the first step.
 * Each boundary is checked during reconstruction. Only completion exposes the simulation.
 */
export function* replayChunks(input: unknown, {
  maxEvents = DEFAULT_REPLAY_EVENT_BUDGET,
  chunkSize = 1_024,
}: ReplayOptions & { chunkSize?: number } = {}): Generator<void, Simulation, void> {
  count(maxEvents);
  count(chunkSize);
  check(chunkSize > 0, 'replay chunk size');
  const data = readData(input, true);
  const journal = readJournal(data, 'ite.replay.v1');
  check(journal.ordinal <= maxEvents, 'replay budget');
  let remaining = chunkSize;
  const initialization = Simulation.initializeSteps(journal.scenario);
  let initial = initialization.next();
  while (!initial.done) {
    remaining--;
    if (remaining === 0) {
      yield;
      remaining = chunkSize;
    }
    initial = initialization.next();
  }
  const sim = initial.value;
  let processed = 0;

  // Time alone cannot distinguish two commands separated by a tied event.
  function* advance(timeUs: bigint, ordinal: number): Generator<void, void, void> {
    while (true) {
      if (remaining === 0) {
        yield;
        remaining = chunkSize;
      }
      const result = sim.advanceTo(timeUs, { maxEvents: Math.min(remaining, ordinal - processed) });
      processed += result.processed;
      remaining -= result.processed;
      if (processed === ordinal || result.reachedTarget) {
        check(processed === ordinal && sim.nowUs === timeUs, 'replay event ordinal or time');
        return;
      }
    }
  }

  for (const { timeUs, ordinal, command } of journal.commands) {
    yield* advance(timeUs, ordinal);
    if (remaining === 0) {
      yield;
      remaining = chunkSize;
    }
    sim.execute(command);
    remaining--;
  }
  yield* advance(journal.nowUs, journal.ordinal);
  return sim;
}
