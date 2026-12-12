import { isPlainRecord } from './json.js';
import { validateLinkConfig } from './links.js';
import type { LinkConfig } from './links.js';
import { nextLocalOccurrence } from './recurrence.js';
import { SECOND } from './time.js';
import { DEFAULT_WORLDS, localTime, validateWorldProfile } from './worlds.js';
import type { WorldId } from './worlds.js';
import { MAX_COMMANDS, array, check, record } from './validation.js';
import type { Command, Link, Preset, Route, Scenario, Settlement } from './simulation-types.js';

const PRESETS = ['daily-life', 'round-trip', 'blackout', 'sol-drift'];
const ROLES = ['operator', 'engineer', 'researcher'] as const;
const EPOCH = '2026-12-12T00:00:00.000Z';
export const WORK_US = 120n * SECOND;

export function onDuty(timeUs: bigint, profile: Settlement): boolean {
  const { hour } = localTime(timeUs, profile);
  return hour >= 9 && hour < 17;
}

export function nextShift(timeUs: bigint, world: Settlement, currentDuty: boolean): bigint {
  return nextLocalOccurrence(timeUs, world, (currentDuty ? 17 : 9) * 60);
}

export function workStart(receivedUs: bigint, world: Settlement): bigint {
  if (onDuty(receivedUs, world) && receivedUs + WORK_US <= nextShift(receivedUs, world, true)) {
    return receivedUs;
  }
  return nextShift(receivedUs, world, false);
}

export function initialLinks(worlds: Settlement[]): Link[] {
  return worlds.flatMap(({ id: from }, index) =>
    worlds.slice(index + 1).map(({ id: to }) => ({ from, to, available: true })));
}

export function samePair(a: Route, b: Route): boolean {
  return (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from);
}

export function propagation(scenario: Scenario, mode: LinkConfig['mode']): LinkConfig {
  return mode === scenario.links.mode ? scenario.links : { mode };
}

export function checkWorld(value: unknown, worlds: Settlement[]): asserts value is WorldId {
  check(worlds.some(world => world.id === value), 'world reference');
}

export function checkCommand(value: unknown, worlds: Settlement[]): asserts value is Command {
  check(isPlainRecord(value), 'command');
  if (value.type === 'mode') {
    record(value, 'type mode');
    check(value.mode === 'fixed' || value.mode === 'orbital', 'mode');
    return;
  }
  if (value.type === 'send') {
    record(value, 'type from to kind text');
    check(value.kind === 'message' || value.kind === 'request', 'send kind');
    check(typeof value.text === 'string' && value.text.trim().length > 0, 'message text');
  } else {
    record(value, 'type from to available');
    check(value.type === 'link' && typeof value.available === 'boolean', 'link command');
  }
  checkWorld(value.from, worlds);
  checkWorld(value.to, worlds);
  check(value.from !== value.to, 'inter-world route');
}

export function checkScenario(value: unknown): asserts value is Scenario {
  record(value, 'model epoch preset worlds agents links initialCommands');
  check(value.model === 'educational-v1' && value.epoch === EPOCH &&
    typeof value.preset === 'string' && PRESETS.includes(value.preset), 'scenario metadata');
  array(value.worlds, 100);
  check(value.worlds.length > 0, 'empty world list');
  const worlds: Settlement[] = [];
  for (const world of value.worlds) {
    record(world, 'id name dayLengthUs solarDayLengthUs seasonalYearUs longitudeDeg clockMode civilOffsetUs');
    validateWorldProfile(world);
    check(Object.hasOwn(DEFAULT_WORLDS, world.id) && !worlds.some(w => w.id === world.id), 'world ID');
    const start = nextLocalOccurrence(0n, world, 540);
    check(nextLocalOccurrence(start, world, 1020) - start >= WORK_US &&
      world.dayLengthUs >= WORK_US, 'shift duration');
    worlds.push(world as Settlement);
  }
  array(value.agents, 3 * worlds.length);
  const ids = new Set<string>();
  const roles = new Set<string>();
  for (const agent of value.agents) {
    record(agent, 'id role world');
    checkWorld(agent.world, worlds);
    check(typeof agent.id === 'string' && agent.id.trim() && !ids.has(agent.id), 'agent ID');
    check(ROLES.some(role => role === agent.role), 'role');
    ids.add(agent.id);
    roles.add(`${agent.world}:${agent.role}`);
  }
  check(roles.size === 3 * worlds.length, 'settlement roles');
  validateLinkConfig(value.links);
  record(value.links, Object.hasOwn(value.links, 'fixedDelaysUs') ? 'mode fixedDelaysUs' : 'mode');
  array(value.initialCommands, MAX_COMMANDS);
  for (const command of value.initialCommands) checkCommand(command, worlds);
}

export function createScenario(preset: Preset = 'daily-life'): Scenario {
  const worlds = (Object.keys(DEFAULT_WORLDS) as WorldId[]).map(id => ({ ...DEFAULT_WORLDS[id], id }));
  const initialCommands: Command[] = [];
  if (preset === 'blackout') initialCommands.push({ type: 'link', from: 'earth', to: 'mars', available: false });
  if (preset === 'round-trip' || preset === 'blackout') {
    initialCommands.push({ type: 'send', kind: 'request', from: 'earth', to: 'mars', text: 'Report station status' });
  }
  const scenario: Scenario = {
    model: 'educational-v1', epoch: EPOCH, preset, worlds,
    agents: worlds.flatMap(({ id: world }) => ROLES.map(role => ({ id: `${world}-${role}`, world, role }))),
    links: { mode: preset === 'sol-drift' ? 'orbital' : 'fixed' },
    initialCommands,
  };
  checkScenario(scenario);
  return scenario;
}
