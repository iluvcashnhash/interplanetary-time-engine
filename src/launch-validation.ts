import { signalDelayUs } from './links.js';
import { initialLinks, onDuty, propagation, samePair } from './scenario.js';
import type { Checkpoint, Link, StoredMessage } from './simulation-types.js';
import { array, check, count, record } from './validation.js';
import type { WorldId } from './worlds.js';

/** Merge retained origins with commands. A command at ordinal N follows event N,
 * so a broadcast from that event still uses the previous propagation mode. */
export function validateLaunches(state: Checkpoint, creationOrder: StoredMessage[]) {
  const issued = [
    ...state.scenario.initialCommands.map(command => ({ timeUs: 0n, ordinal: 0, command })),
    ...state.commands,
  ];
  const links = initialLinks(state.scenario.worlds);
  const pending = new Map<Link, StoredMessage[]>(links.map(link => [link, []]));
  let mode = state.scenario.links.mode;
  let cursor = 0;
  let matched = 0;
  let previous = 0n;
  let previousEvent = 0;
  const launched: StoredMessage[] = [];
  const broadcasts = new Map<WorldId, { at: bigint; ordinal: number; targets: Set<WorldId> }>();

  function launch(m: StoredMessage, at: bigint) {
    launched.push(m);
    const delay = signalDelayUs(m.from, m.to, at, propagation(state.scenario, mode));
    check(m.sentAtUs === at && m.arrivalUs === at + delay, 'launch time or propagation delay');
  }

  function applyNext() {
    const { command, timeUs } = issued[cursor++]!;
    if (command.type === 'mode') mode = command.mode;
    if (command.type !== 'link') return;
    const link = links.find(l => samePair(l, command))!;
    link.available = command.available;
    if (link.available) {
      for (const message of pending.get(link)!) launch(message, timeUs);
      pending.set(link, []);
    }
  }

  for (const m of creationOrder) {
    check(m.observedAtUs >= previous, 'message creation order');
    previous = m.observedAtUs;
    const origin: unknown = m.origin;
    if (m.kind === 'request' || m.kind === 'message') {
      record(origin, 'commandIndex');
      const { commandIndex } = origin;
      count(commandIndex);
      check(commandIndex >= cursor && commandIndex < issued.length, 'launch command index');
      while (cursor < commandIndex) applyNext();
      const { command, ordinal, timeUs } = issued[cursor++]!;
      check(ordinal >= previousEvent && command.type === 'send' && timeUs === m.observedAtUs &&
        command.kind === m.kind && command.from === m.from && command.to === m.to &&
        command.text === m.text, 'launch source command');
      matched++;
    } else {
      record(origin, 'eventOrdinal');
      const { eventOrdinal } = origin;
      count(eventOrdinal);
      const shift = broadcasts.get(m.from);
      if (m.kind === 'status' && shift?.at === m.observedAtUs) {
        check(eventOrdinal === previousEvent && eventOrdinal === shift.ordinal && !shift.targets.has(m.to),
          'shared shift ordinal');
        shift.targets.add(m.to);
      } else {
        check(eventOrdinal > previousEvent && eventOrdinal <= state.ordinal, 'launch event ordinal');
        if (m.kind === 'status') {
          broadcasts.set(m.from, { at: m.observedAtUs, ordinal: eventOrdinal, targets: new Set([m.to]) });
        }
      }
      previousEvent = eventOrdinal;
      while (cursor < issued.length && issued[cursor]!.ordinal < eventOrdinal) applyNext();
      check((cursor === 0 || (issued[cursor - 1]!.ordinal < eventOrdinal &&
        issued[cursor - 1]!.timeUs <= m.observedAtUs)) &&
        (cursor === issued.length || issued[cursor]!.timeUs >= m.observedAtUs), 'launch event order');
      if (m.kind === 'status') {
        const world = state.scenario.worlds.find(w => w.id === m.from)!;
        check(previous > 0n && onDuty(previous, world) === m.facts.onDuty &&
          onDuty(previous - 1n, world) !== m.facts.onDuty, 'broadcast outside shift change');
      }
    }
    const link = links.find(l => samePair(l, m))!;
    if (link.available) launch(m, m.observedAtUs);
    else pending.get(link)!.push(m);
  }
  while (cursor < issued.length) applyNext();
  for (const waiting of pending.values()) {
    for (const m of waiting) check(m.sentAtUs === null, 'launch during outage');
  }
  check(state.mode === mode, 'propagation mode');
  array(state.links, links.length);
  check(state.links.length === links.length, 'link count');
  for (const [i, link] of state.links.entries()) {
    record(link, 'from to available');
    const target = links[i]!;
    check(link.from === target.from && link.to === target.to && link.available === target.available,
      'link state');
  }
  const sends = issued.filter(entry => entry.command.type === 'send').length;
  check(sends - matched <= state.counters.completed - state.completed.length, 'missing send');
  return { sends, launched };
}
