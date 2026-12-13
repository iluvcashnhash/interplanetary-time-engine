import { validateLaunches } from './launch-validation.js';
import { nextLocalOccurrence } from './recurrence.js';
import {
  WORK_US, checkCommand, checkScenario, checkWorld, nextShift, onDuty, workStart,
} from './scenario.js';
import type {
  Checkpoint, Facts, Journal, Report, Settlement, SettlementState, StoredMessage,
} from './simulation-types.js';
import { HISTORY, MAX_COMMANDS, MAX_LIVE, array, check, count, readData, record } from './validation.js';
import type { WorldId } from './worlds.js';

const JOURNAL = 'schema scenario nowUs commands ordinal';
const STATE = 'queue settlements links mode live completed logs counters';

function time(value: unknown, max?: bigint): asserts value is bigint {
  check(typeof value === 'bigint' && value >= 0n && (max === undefined || value <= max), 'simulation time');
}

export function readJournal(input: unknown, schema: 'ite.replay.v1' | 'ite.snapshot.v1'): Journal {
  record(input, schema === 'ite.replay.v1' ? JOURNAL : JOURNAL + ' ' + STATE);
  check(input.schema === schema, 'schema');
  count(input.ordinal);
  time(input.nowUs);
  checkScenario(input.scenario);
  array(input.commands, MAX_COMMANDS);
  let previousUs = 0n;
  let previousOrdinal = 0;
  for (const entry of input.commands) {
    record(entry, 'ordinal timeUs command');
    count(entry.ordinal);
    time(entry.timeUs, input.nowUs);
    check(entry.ordinal >= previousOrdinal && entry.ordinal <= input.ordinal &&
      entry.timeUs >= previousUs, 'journal ordering');
    checkCommand(entry.command, input.scenario.worlds);
    previousOrdinal = entry.ordinal;
    previousUs = entry.timeUs;
  }
  return input as unknown as Journal;
}

// A checkpoint may sit between simultaneous shifts, or just after work ended
// but before a shift event on the same tick. Use the fact's own revision.
function shiftsAt(world: Settlement, instant: bigint): bigint {
  if (instant < 0n) return 0n;
  let total = 0n;
  for (const minute of [540, 1020]) {
    const first = nextLocalOccurrence(0n, world, minute);
    if (first <= instant) total += 1n + (instant - first) / world.dayLengthUs;
  }
  return total;
}

function checkFacts(facts: Facts, world: Settlement, at: bigint, latest: Facts): void {
  record(facts, 'onDuty completedRequests revision');
  count(facts.completedRequests);
  count(facts.revision);
  check(facts.revision <= latest.revision && facts.completedRequests <= latest.completedRequests,
    'future facts');
  const shifts = BigInt(facts.revision - facts.completedRequests);
  const current = shiftsAt(world, at) === shifts && facts.onDuty === onDuty(at, world);
  check(current || (at > 0n && shiftsAt(world, at - 1n) === shifts &&
    facts.onDuty === onDuty(at - 1n, world)), 'duty or revision');
}

function validateSettlements(state: Checkpoint) {
  const { scenario, settlements, nowUs } = state;
  array(settlements, scenario.worlds.length);
  check(settlements.length === scenario.worlds.length, 'settlement count');
  const latest = new Map<WorldId, SettlementState>();
  let shifts = 0;
  let answers = 0;
  for (const [index, settlement] of settlements.entries()) {
    record(settlement, 'id facts knowledge');
    const world = scenario.worlds[index]!;
    check(settlement.id === world.id, 'settlement reference');
    checkFacts(settlement.facts, world, nowUs, settlement.facts);
    shifts += settlement.facts.revision - settlement.facts.completedRequests;
    answers += settlement.facts.completedRequests;
    latest.set(world.id, settlement);
  }
  for (const { id, knowledge } of settlements) {
    array(knowledge, settlements.length - 1);
    const known = new Set<string>();
    for (const report of knowledge) {
      record(report, 'from facts observedAtUs receivedAtUs');
      checkWorld(report.from, scenario.worlds);
      check(id !== report.from && !known.has(report.from), 'knowledge source');
      known.add(report.from);
      time(report.observedAtUs, nowUs);
      time(report.receivedAtUs, nowUs);
      check(report.observedAtUs < report.receivedAtUs, 'report timing');
      const world = scenario.worlds.find(w => w.id === report.from)!;
      checkFacts(report.facts, world, report.observedAtUs, latest.get(world.id)!.facts);
    }
  }
  return { shifts, answers, latest };
}

function checkMessage(m: StoredMessage, state: Checkpoint, latest: Map<WorldId, SettlementState>, done: boolean) {
  const { scenario, nowUs } = state;
  record(m, 'id origin from to kind replyId text facts observedAtUs sentAtUs arrivalUs receivedAtUs workStartUs completedAtUs');
  count(m.id);
  check(m.id > 0 && m.id <= state.counters.created, 'message ID');
  checkWorld(m.from, scenario.worlds);
  checkWorld(m.to, scenario.worlds);
  check(m.from !== m.to && ['message', 'request', 'response', 'status'].includes(m.kind) &&
    typeof m.text === 'string' && m.text.trim(), 'message');
  time(m.observedAtUs, nowUs);
  checkFacts(m.facts, scenario.worlds.find(w => w.id === m.from)!, m.observedAtUs, latest.get(m.from)!.facts);
  if (m.kind === 'response') {
    count(m.replyId);
    check(m.replyId > 0 && m.replyId < m.id, 'reply reference');
  } else check(m.replyId === null, 'unexpected reply reference');

  if (m.sentAtUs === null) {
    check(m.arrivalUs === null, 'queued message');
  } else {
    time(m.sentAtUs, nowUs);
    time(m.arrivalUs);
  }
  if (m.receivedAtUs === null) {
    check(!done && m.workStartUs === null && m.completedAtUs === null &&
      (m.arrivalUs === null || m.arrivalUs >= nowUs), 'undelivered message');
    return;
  }
  time(m.receivedAtUs, nowUs);
  check(m.receivedAtUs === m.arrivalUs, 'receipt time');
  if (m.kind === 'request') {
    const start = workStart(m.receivedAtUs, scenario.worlds.find(w => w.id === m.to)!);
    check(m.workStartUs === start, 'request start');
    check(done ? m.completedAtUs === start + WORK_US && m.completedAtUs <= nowUs :
      m.completedAtUs === null && start + WORK_US >= nowUs, 'request completion');
  } else check(done && m.workStartUs === null && m.completedAtUs === m.receivedAtUs, 'delivery completion');
}

function validateMessages(state: Checkpoint, latest: Map<WorldId, SettlementState>) {
  const { live, completed, counters } = state;
  array(live, MAX_LIVE);
  array(completed, HISTORY);
  check(completed.length === Math.min(HISTORY, counters.completed) &&
    counters.completed + live.length === counters.created, 'message counters');
  const messages = new Map<number, StoredMessage>();
  const supported = new Set<Report>();
  let lastCompleted = 0n;
  let lastId = 0;
  let processing = 0;
  for (const list of [live, completed]) {
    for (const m of list) {
      checkMessage(m, state, latest, list === completed);
      check(!messages.has(m.id), 'duplicate message');
      messages.set(m.id, m);
      if (list === live) {
        check(m.id > lastId, 'pending message order');
        lastId = m.id;
        if (m.receivedAtUs !== null) processing++;
      } else {
        check(m.completedAtUs! >= lastCompleted, 'completion order');
        lastCompleted = m.completedAtUs!;
      }
      if (m.receivedAtUs !== null) {
        const report = latest.get(m.to)!.knowledge.find(k => k.from === m.from);
        check(report && report.observedAtUs >= m.observedAtUs && report.facts.revision >= m.facts.revision,
          'missing or stale knowledge');
        if (report.observedAtUs === m.observedAtUs && report.facts.revision === m.facts.revision &&
          report.facts.completedRequests === m.facts.completedRequests &&
          report.facts.onDuty === m.facts.onDuty && report.receivedAtUs === m.receivedAtUs) supported.add(report);
      }
    }
  }
  check(counters.delivered === counters.completed + processing, 'receipt count');
  // An evicted carrier must have been received no later than the oldest
  // retained completion. Requests may have completed after their receipt.
  const cutoff = counters.completed > HISTORY ? completed[0]!.completedAtUs! : -1n;
  for (const { knowledge } of latest.values()) {
    for (const report of knowledge) {
      check(supported.has(report) || report.receivedAtUs <= cutoff, 'unsupported knowledge');
    }
  }
  validateWork(state, messages, cutoff);
  const creationOrder = [...messages.values()].sort((a, b) => a.id - b.id);
  validateObservedWork(state, creationOrder, cutoff);
  return { messages, creationOrder };
}

// A response is created immediately after incrementing its source's counter.
// Evicted responses arrived by the cutoff, so their creation strictly predates
// it. Older observations bound earlier counts even across gaps in retention.
function validateObservedWork(state: Checkpoint, creationOrder: StoredMessage[], cutoff: bigint): void {
  const counts = new Map(state.settlements.map(s => [s.id, s.facts.completedRequests]));
  for (let i = creationOrder.length - 1; i >= 0; i--) {
    const m = creationOrder[i]!;
    const expected = counts.get(m.from)!;
    const observed = m.facts.completedRequests;
    const before = observed - (m.kind === 'response' ? 1 : 0);
    check(before >= 0 && (observed === expected || (m.observedAtUs < cutoff && observed < expected)),
      'observed work completion count');
    counts.set(m.from, before);
  }
}

function validateWork(state: Checkpoint, messages: Map<number, StoredMessage>, cutoff: bigint): void {
  const replies = new Map<number, StoredMessage>();
  for (const m of messages.values()) {
    if (m.replyId === null) continue;
    const request = messages.get(m.replyId);
    check(!replies.has(m.replyId) && (request ? request.kind === 'request' &&
      request.from === m.to && request.to === m.from && request.completedAtUs === m.observedAtUs :
      m.observedAtUs <= cutoff), 'response target');
    replies.set(m.replyId, m);
  }

  // Traverse backwards so each response must include the work just finished,
  // even when multiple requests complete on the very same tick.
  const counts = new Map(state.settlements.map(s => [s.id, s.facts.completedRequests]));
  for (let i = state.completed.length - 1; i >= 0; i--) {
    const request = state.completed[i]!;
    if (request.kind !== 'request') continue;
    const count = counts.get(request.to)!;
    const reply = replies.get(request.id);
    check(count > 0 && reply?.facts.completedRequests === count, 'work completion count');
    counts.set(request.to, count - 1);
    replies.delete(request.id);
  }
  let unretained = 0;
  for (const count of counts.values()) unretained += count;
  check(unretained <= state.counters.completed - state.completed.length, 'unretained completion count');
  for (const reply of replies.values()) {
    check(reply.facts.completedRequests <= counts.get(reply.from)!, 'evicted completion count');
  }
}

// Check ordinal ranges against retained arrival/work history without replaying
// prior simulation years. An evicted event may lie on either side of a fence.
function validateFences(state: Checkpoint, messages: Map<number, StoredMessage>, shifts: number): void {
  const fences: { timeUs: bigint; ordinal: number; message?: StoredMessage }[] = [...state.commands];
  const workAt = new Map<bigint, number>();
  const workPosition = new Map<number, number>();
  for (const request of state.completed) {
    if (request.kind !== 'request') continue;
    const at = request.completedAtUs!;
    const position = (workAt.get(at) ?? 0) + 1;
    workAt.set(at, position);
    workPosition.set(request.id, position);
  }
  const times: bigint[] = [];
  for (const message of messages.values()) {
    if ('eventOrdinal' in message.origin) {
      fences.push({ timeUs: message.observedAtUs, ordinal: message.origin.eventOrdinal, message });
    }
    if (message.receivedAtUs !== null) times.push(message.receivedAtUs);
    if (message.kind === 'request' && message.completedAtUs !== null) times.push(message.completedAtUs);
  }
  fences.sort((a, b) => a.timeUs < b.timeUs ? -1 : a.timeUs > b.timeUs ? 1 : 0);
  times.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const missing = state.ordinal - shifts - times.length;
  check(missing >= 0, 'retained event count');
  const cutoff = state.completed[0]?.completedAtUs ?? -1n;
  let before = 0;
  let through = 0;
  for (const { timeUs, ordinal, message } of fences) {
    while (before < times.length && times[before]! < timeUs) before++;
    while (through < times.length && times[through]! <= timeUs) through++;
    let shiftsBefore = 0;
    let shiftsThrough = 0;
    for (const world of state.scenario.worlds) {
      shiftsBefore += Number(shiftsAt(world, timeUs - 1n));
      shiftsThrough += Number(shiftsAt(world, timeUs));
    }
    const earliest = before + shiftsBefore + (timeUs > cutoff ? missing : 0);
    if (message?.kind === 'response') {
      // Completions come first. All evicted events precede each retained
      // completion, including when retention cut through a tied group.
      const position = workPosition.get(message.replyId!);
      const base = before + shiftsBefore + missing;
      check(position === undefined ? ordinal > earliest && ordinal <= base : ordinal === base + position,
        'completion ordinal');
    } else if (message?.kind === 'status') {
      // Shift changes follow work and precede deliveries.
      const work = workAt.get(timeUs) ?? 0;
      check(ordinal > earliest + work && ordinal <= before + missing + work + shiftsThrough,
        'shift ordinal');
    } else {
      const latest = through + shiftsThrough + (timeUs > 0n ? missing : 0);
      check(ordinal >= earliest && ordinal <= latest, 'command ordinal at time');
    }
  }
}

function shiftAncestors(world: Settlement, processed: bigint): bigint[] {
  const first = [540, 1020].map(minute => nextLocalOccurrence(0n, world, minute))
    .sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return [0n, 1n, 2n].map(offset => {
    const n = processed - offset;
    return n <= 0n ? 0n : first[Number((n - 1n) % 2n)]! + (n - 1n) / 2n * world.dayLengthUs;
  });
}

function compareShiftOrder(a: { index: number; ancestors: bigint[] }, b: { index: number; ancestors: bigint[] }): number {
  for (let i = 0; i < 3; i++) {
    if (a.ancestors[i] !== b.ancestors[i]) return a.ancestors[i]! < b.ancestors[i]! ? -1 : 1;
  }
  return a.index - b.index;
}

function validateShiftOrder(state: Checkpoint, sequences: Map<string | number, number>): void {
  const boundary: { index: number; ancestors: bigint[]; processed: boolean }[] = [];
  const shifts = state.settlements.map(({ id, facts }, index) => {
    const world = state.scenario.worlds[index]!;
    const processed = BigInt(facts.revision - facts.completedRequests);
    const sequence = sequences.get(id)!;
    if (processed === 0n) check(sequence === index, 'initial shift insertion order');
    const before = shiftsAt(world, state.nowUs - 1n);
    const through = shiftsAt(world, state.nowUs);
    if (before !== through) {
      boundary.push({ index, ancestors: shiftAncestors(world, before), processed: processed === through });
    }
    return { index, sequence, ancestors: shiftAncestors(world, processed) };
  });

  // A pending shift was inserted by its previous shift, or at initialization.
  // Tied predecessors inherit their own insertion order. Three predecessor
  // times suffice: T(n) - T(n - 2) is the period. Equal triples therefore
  // identify the same alternating stream (or initialization), where world
  // order breaks the tie. This never walks the elapsed simulation history.
  shifts.sort(compareShiftOrder);
  for (let i = 1; i < shifts.length; i++) {
    check(shifts[i - 1]!.sequence < shifts[i]!.sequence, 'pending shift insertion order');
  }
  // Individually valid duty facts must also describe a prefix of the tied
  // dispatch order when a checkpoint stops between simultaneous shifts.
  let waiting = false;
  for (const shift of boundary.sort(compareShiftOrder)) {
    check(!waiting || !shift.processed, 'partial shift dispatch order');
    waiting ||= !shift.processed;
  }
}

function validateQueue(state: Checkpoint, launched: StoredMessage[]): void {
  const { queue, nowUs, ordinal } = state;
  record(queue, 'nextSequence events');
  array(queue.events, 100_000);
  check(queue.nextSequence === ordinal + queue.events.length &&
    queue.nextSequence < Number.MAX_SAFE_INTEGER - 100_000, 'event counter');

  const expected = new Map<string | number, [string, number, bigint]>();
  for (const [i, { id, facts }] of state.settlements.entries()) {
    const world = state.scenario.worlds[i]!;
    const at = onDuty(nowUs, world) === facts.onDuty ? nextShift(nowUs, world, facts.onDuty) : nowUs;
    expected.set(id, ['shift', 0, at]);
  }
  for (const m of state.live) {
    if (m.workStartUs !== null) expected.set(m.id, ['complete', -1, m.workStartUs + WORK_US]);
    else if (m.arrivalUs !== null) expected.set(m.id, ['deliver', 1, m.arrivalUs]);
  }
  const sequences = new Map<string | number, number>();
  for (const event of queue.events) {
    record(event, 'id timeUs priority sequence type payload');
    const key = event.payload;
    check(typeof key === 'string' || typeof key === 'number', 'event reference');
    const match = expected.get(key);
    check(match && match[0] === event.type && match[1] === event.priority && match[2] === event.timeUs,
      'event kind, reference or schedule');
    count(event.sequence);
    sequences.set(key, event.sequence);
    expected.delete(key);
  }
  check(expected.size === 0, 'missing event');
  validateShiftOrder(state, sequences);

  // Deliveries are scheduled at launch, including batches released on reconnect.
  // Work is scheduled at receipt. A stable sort keeps launch order for tied receipts.
  const deliveries = launched.filter(m => m.receivedAtUs === null);
  const work = launched.filter(m => m.receivedAtUs !== null && m.completedAtUs === null)
    .sort((a, b) => a.receivedAtUs! < b.receivedAtUs! ? -1 : a.receivedAtUs! > b.receivedAtUs! ? 1 : 0);
  for (const pending of [deliveries, work]) {
    let previous = -1;
    for (const m of pending) {
      const sequence = sequences.get(m.id)!;
      check(sequence > previous, 'pending event insertion order');
      previous = sequence;
    }
  }
  // SimulationKernel.restore also checks canonical event IDs, order and sequence bounds.
}

function validateLogs(state: Checkpoint, messages: Map<number, StoredMessage>): void {
  array(state.logs, HISTORY);
  check(state.logs.length === Math.min(state.counters.logs, HISTORY), 'log count');
  let previousUs = 0n;
  for (const log of state.logs) {
    record(log, 'timeUs world event messageId');
    time(log.timeUs, state.nowUs);
    check(log.timeUs >= previousUs, 'log order');
    previousUs = log.timeUs;
    checkWorld(log.world, state.scenario.worlds);
    if (['shift-start', 'shift-end', 'status-dropped'].includes(log.event)) {
      check(log.messageId === null, 'unexpected log reference');
      continue;
    }
    count(log.messageId);
    check(['queued', 'sent', 'received', 'answered'].includes(log.event) &&
      log.messageId > 0 && log.messageId <= state.counters.created, 'log event');
    const m = messages.get(log.messageId);
    if (!m) {
      check(state.counters.completed > HISTORY, 'log reference');
      continue;
    }
    const source = log.event === 'queued' || log.event === 'sent';
    const at = log.event === 'queued' ? m.observedAtUs : log.event === 'sent' ? m.sentAtUs :
      log.event === 'received' ? m.receivedAtUs : m.completedAtUs;
    check(at === log.timeUs && (source ? m.from : m.to) === log.world &&
      (log.event !== 'answered' || m.kind === 'request'), 'log routing');
  }
}

export function readCheckpoint(input: unknown): Checkpoint {
  const data = readData(input, true);
  readJournal(data, 'ite.snapshot.v1');
  // The helpers below check each wire field before it becomes live simulation state.
  const { schema: _, ...state } = data as Checkpoint & { schema: string };
  record(state.counters, 'created completed delivered logs dropped');
  for (const value of Object.values(state.counters)) count(value);
  const { shifts, answers, latest } = validateSettlements(state);
  const { messages, creationOrder } = validateMessages(state, latest);
  const { sends, launched } = validateLaunches(state, creationOrder);
  const { delivered, created, dropped, logs } = state.counters;
  check(state.ordinal === shifts + answers + delivered &&
    created + dropped === sends + answers + shifts * (state.settlements.length - 1) &&
    logs >= state.ordinal + created + dropped && logs <= state.ordinal + 2 * created + dropped,
  'lifetime counters');
  validateFences(state, messages, shifts);
  validateQueue(state, launched);
  validateLogs(state, messages);
  return state;
}
