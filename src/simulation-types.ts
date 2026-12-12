import type { ScheduledEvent } from './events.js';
import type { LinkConfig } from './links.js';
import type { LocalTime, WorldId, WorldProfile } from './worlds.js';

export type Preset = 'daily-life' | 'round-trip' | 'blackout' | 'sol-drift';
export type Perspective = 'observer' | WorldId;
export type Settlement = WorldProfile & { id: WorldId };
export type Role = 'operator' | 'engineer' | 'researcher';
export interface Agent { id: string; world: WorldId; role: Role }
export interface Route { from: WorldId; to: WorldId }
export interface Link extends Route { available: boolean }

export type Command =
  | ({ type: 'send'; kind: 'message' | 'request'; text: string } & Route)
  | ({ type: 'link' } & Link)
  | { type: 'mode'; mode: LinkConfig['mode'] };

export interface Scenario {
  model: 'educational-v1';
  epoch: '2026-12-12T00:00:00.000Z';
  preset: Preset;
  worlds: Settlement[];
  agents: Agent[];
  links: LinkConfig;
  initialCommands: Command[];
}

export interface Facts {
  onDuty: boolean;
  completedRequests: number;
  revision: number;
}

export interface Report {
  from: WorldId;
  facts: Facts;
  observedAtUs: bigint;
  receivedAtUs: bigint;
}

export interface SettlementState {
  id: WorldId;
  facts: Facts;
  knowledge: Report[];
}

export interface Message extends Route {
  id: number;
  kind: 'message' | 'request' | 'response' | 'status';
  text: string;
  replyId: number | null;
  observedAtUs: bigint;
  facts: Facts;
  sentAtUs: bigint | null;
  arrivalUs: bigint | null;
  receivedAtUs: bigint | null;
  workStartUs: bigint | null;
  completedAtUs: bigint | null;
}

/** Administrative provenance for resolving simultaneous changes of link state. */
export interface StoredMessage extends Message {
  origin: { commandIndex: number } | { eventOrdinal: number };
}

export interface LogEntry {
  timeUs: bigint;
  world: WorldId;
  event: 'shift-start' | 'shift-end' | 'queued' | 'sent' | 'received' | 'answered' | 'status-dropped';
  messageId: number | null;
}

export interface Counters {
  created: number;
  completed: number;
  delivered: number;
  logs: number;
  dropped: number;
}

export type MessageStatus = 'queued' | 'inflight' | 'waiting' | 'processing' | 'delivered' | 'answered' | 'sent';
export interface SimulationView {
  nowUs: bigint;
  perspective: Perspective;
  mode: LinkConfig['mode'];
  worlds: {
    profile: Settlement;
    local: LocalTime;
    facts: Facts | null;
    agents: (Agent & { onDuty: boolean })[];
    knowledge: (Report & { ageUs: bigint })[];
  }[];
  links: (Link & { delayUs: bigint })[];
  messages: (Message & { status: MessageStatus })[];
  logs: LogEntry[];
  counters: Counters | null;
}

export interface Journal {
  scenario: Scenario;
  commands: { timeUs: bigint; ordinal: number; command: Command }[];
  nowUs: bigint;
  ordinal: number;
}

export interface Checkpoint extends Journal {
  queue: { nextSequence: number; events: (Omit<ScheduledEvent, 'payload'> & { payload: string | number })[] };
  settlements: SettlementState[];
  links: Link[];
  mode: LinkConfig['mode'];
  live: StoredMessage[];
  completed: StoredMessage[];
  logs: LogEntry[];
  counters: Counters;
}

/** Only times and durations change representation on the wire. */
export type Encoded<T> = T extends bigint ? string :
  T extends object ? { -readonly [K in keyof T]: Encoded<T[K]> } : T;
export type Snapshot = Encoded<Checkpoint> & { schema: 'ite.snapshot.v1' };
export type Replay = Encoded<Journal> & { schema: 'ite.replay.v1' };
