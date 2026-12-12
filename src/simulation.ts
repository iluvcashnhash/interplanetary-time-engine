import type { ScheduledEvent } from './events.js';
import { SimulationKernel } from './kernel.js';
import type { AdvanceResult } from './kernel.js';
import { signalDelayUs } from './links.js';
import { project } from './projection.js';
import {
  WORK_US, checkCommand, checkScenario, createScenario, initialLinks,
  nextShift, onDuty, propagation, samePair, workStart,
} from './scenario.js';
import type {
  Checkpoint, Command, Journal, LogEntry, Message, Perspective, Replay, Route,
  Scenario, SettlementState, SimulationView, Snapshot, StoredMessage,
} from './simulation-types.js';
import { readCheckpoint } from './snapshot.js';
import { HISTORY, MAX_COMMANDS, MAX_LIVE, check, encode, readData } from './validation.js';
import type { WorldId } from './worlds.js';

function retain<T>(items: T[], item: T): void {
  if (items.length === HISTORY) items.shift();
  items.push(item);
}

export class Simulation {
  #kernel = new SimulationKernel();
  #live = new Map<number, StoredMessage>();
  #state: Omit<Checkpoint, 'nowUs' | 'queue' | 'live'>;

  constructor(input: Scenario = createScenario()) {
    const scenario = readData(input);
    checkScenario(scenario);
    this.#state = {
      scenario, mode: scenario.links.mode, links: initialLinks(scenario.worlds),
      commands: [], ordinal: 0, completed: [], logs: [],
      counters: { created: 0, completed: 0, delivered: 0, logs: 0, dropped: 0 },
      settlements: scenario.worlds.map(world => ({
        id: world.id, knowledge: [],
        facts: { onDuty: onDuty(0n, world), completedRequests: 0, revision: 0 },
      })),
    };
    for (const settlement of this.#state.settlements) this.#scheduleShift(settlement);
    const initial = this.#applyInitialCommands();
    while (!initial.next().done) { /* finish initialization synchronously */ }
  }

  /** Apply one initial command per step and expose the simulation only on completion. */
  static *initializeSteps(input: Scenario): Generator<void, Simulation, void> {
    const scenario = readData(input);
    checkScenario(scenario);
    const simulation = new Simulation({ ...scenario, initialCommands: [] });
    simulation.#state.scenario = scenario;
    yield* simulation.#applyInitialCommands();
    return simulation;
  }

  get nowUs(): bigint { return this.#kernel.nowUs; }

  advanceTo(targetUs: bigint, options?: { maxEvents?: number }): AdvanceResult {
    return this.#kernel.advanceTo(targetUs, this.#dispatch, options);
  }

  nextEvent(): boolean { return this.#kernel.nextEvent(this.#dispatch); }

  execute(input: Command): void {
    const command = readData(input);
    const state = this.#state;
    checkCommand(command, state.scenario.worlds);
    check(state.commands.length < MAX_COMMANDS, 'command limit');
    if (command.type === 'send') check(this.#live.size < MAX_LIVE, 'pending message limit');
    this.#apply(command, state.scenario.initialCommands.length + state.commands.length);
    state.commands.push({ timeUs: this.nowUs, ordinal: state.ordinal, command });
  }

  view(perspective: Perspective = 'observer'): SimulationView {
    return project({ ...this.#state, nowUs: this.nowUs, live: [...this.#live.values()] }, perspective);
  }

  snapshot(): Snapshot {
    return encode({
      schema: 'ite.snapshot.v1' as const, ...this.#state, nowUs: this.nowUs,
      live: [...this.#live.values()], queue: this.#kernel.queue.snapshot() as Checkpoint['queue'],
    });
  }

  static fromSnapshot(input: unknown): Simulation {
    const { nowUs, queue, live, ...state } = readCheckpoint(input);
    const kernel = SimulationKernel.restore(nowUs, queue);
    const simulation = new Simulation({ ...state.scenario, initialCommands: [] });
    simulation.#kernel = kernel;
    simulation.#state = state;
    simulation.#live = new Map(live.map(m => [m.id, m]));
    return simulation;
  }

  exportReplay(): Replay {
    const { scenario, commands, ordinal } = this.#state;
    const journal: Journal = { scenario, commands, ordinal, nowUs: this.nowUs };
    return encode({ schema: 'ite.replay.v1' as const, ...journal });
  }

  #settlement(id: WorldId): SettlementState {
    return this.#state.settlements.find(s => s.id === id)!;
  }

  #world(id: WorldId) {
    return this.#state.scenario.worlds.find(world => world.id === id)!;
  }

  #log(world: WorldId, event: LogEntry['event'], messageId: number | null = null): void {
    this.#state.counters.logs++;
    retain(this.#state.logs, { timeUs: this.nowUs, world, event, messageId });
  }

  *#applyInitialCommands(): Generator<void, void, void> {
    for (const [index, command] of this.#state.scenario.initialCommands.entries()) {
      this.#apply(command, index);
      yield;
    }
  }

  #apply(command: Command, commandIndex: number): void {
    if (command.type === 'mode') {
      this.#state.mode = command.mode;
    } else if (command.type === 'link') {
      const link = this.#state.links.find(l => samePair(l, command))!;
      if (link.available === command.available) return;
      link.available = command.available;
      if (link.available) {
        for (const m of this.#live.values()) {
          if (m.sentAtUs === null && samePair(m, command)) this.#launch(m);
        }
      }
    } else {
      this.#send(command, command.kind, command.text, { commandIndex });
    }
  }

  #send({ from, to }: Route, kind: Message['kind'], text: string,
    origin: StoredMessage['origin'] = { eventOrdinal: this.#state.ordinal }, replyId: number | null = null): void {
    const state = this.#state;
    // Work always frees its request slot before issuing a response. At capacity
    // only automatic broadcasts may be dropped, with explicit accounting.
    if (kind === 'status' && this.#live.size === MAX_LIVE) {
      state.counters.dropped++;
      this.#log(from, 'status-dropped');
      return;
    }
    const message: StoredMessage = {
      id: ++state.counters.created, kind, text, from, to, replyId, origin,
      facts: { ...this.#settlement(from).facts }, observedAtUs: this.nowUs,
      sentAtUs: null, arrivalUs: null, receivedAtUs: null, workStartUs: null, completedAtUs: null,
    };
    this.#live.set(message.id, message);
    if (state.links.find(link => samePair(link, message))!.available) this.#launch(message);
    else this.#log(from, 'queued', message.id);
  }

  #launch(message: Message): void {
    const config = propagation(this.#state.scenario, this.#state.mode);
    message.sentAtUs = this.nowUs;
    message.arrivalUs = this.nowUs + signalDelayUs(message.from, message.to, this.nowUs, config);
    this.#kernel.schedule(message.arrivalUs, 'deliver', message.id, 1);
    this.#log(message.from, 'sent', message.id);
  }

  #finish(message: StoredMessage): void {
    message.completedAtUs = this.nowUs;
    this.#live.delete(message.id);
    this.#state.counters.completed++;
    retain(this.#state.completed, message);
  }

  #receive(message: StoredMessage): void {
    message.receivedAtUs = this.nowUs;
    this.#state.counters.delivered++;
    const { from, to, facts, observedAtUs } = message;
    this.#log(to, 'received', message.id);
    const { knowledge } = this.#settlement(to);
    const old = knowledge.find(k => k.from === from);
    const report = { from, facts: { ...facts }, observedAtUs, receivedAtUs: this.nowUs };
    if (!old) knowledge.push(report);
    else if (observedAtUs > old.observedAtUs ||
      (observedAtUs === old.observedAtUs && facts.revision > old.facts.revision)) Object.assign(old, report);

    if (message.kind !== 'request') return this.#finish(message);
    message.workStartUs = workStart(this.nowUs, this.#world(to));
    // Finish the previous shift's work before changing duty, then accept arrivals.
    this.#kernel.schedule(message.workStartUs + WORK_US, 'complete', message.id, -1);
  }

  #answer(request: StoredMessage): void {
    const { facts } = this.#settlement(request.to);
    facts.completedRequests++;
    facts.revision++;
    this.#finish(request);
    this.#log(request.to, 'answered', request.id);
    this.#send({ from: request.to, to: request.from }, 'response', 'Request complete',
      { eventOrdinal: this.#state.ordinal }, request.id);
  }

  #scheduleShift({ id, facts }: SettlementState): void {
    this.#kernel.schedule(nextShift(this.nowUs, this.#world(id), facts.onDuty), 'shift', id);
  }

  #shift(settlement: SettlementState): void {
    const { id, facts } = settlement;
    facts.onDuty = !facts.onDuty;
    facts.revision++;
    this.#log(id, facts.onDuty ? 'shift-start' : 'shift-end');
    this.#scheduleShift(settlement);
    for (const other of this.#state.settlements) {
      if (other.id !== id) this.#send({ from: id, to: other.id }, 'status', facts.onDuty ? 'On duty' : 'Off duty');
    }
  }

  #dispatch = ({ type, payload }: ScheduledEvent): void => {
    this.#state.ordinal++;
    if (type === 'shift') return this.#shift(this.#settlement(payload as WorldId));
    const message = this.#live.get(payload as number)!;
    if (type === 'deliver') this.#receive(message);
    else this.#answer(message);
  };
}
