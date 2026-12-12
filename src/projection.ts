import { signalDelayUs } from './links.js';
import { checkWorld, propagation } from './scenario.js';
import { localTime } from './worlds.js';
import type { Checkpoint, Message, MessageStatus, Perspective, SimulationView } from './simulation-types.js';

function statusOf(message: Message, nowUs: bigint): MessageStatus {
  if (message.sentAtUs === null) return 'queued';
  if (message.receivedAtUs === null) return 'inflight';
  if (message.kind !== 'request') return 'delivered';
  if (message.completedAtUs !== null) return 'answered';
  return message.workStartUs! > nowUs ? 'waiting' : 'processing';
}

export function project(state: Omit<Checkpoint, 'queue' | 'commands' | 'ordinal'>,
  perspective: Perspective): SimulationView {
  const { nowUs, scenario, mode } = state;
  const observer = perspective === 'observer';
  if (!observer) checkWorld(perspective, scenario.worlds);
  const config = propagation(scenario, mode);
  const visible = [...state.completed, ...state.live].filter(m =>
    observer || m.from === perspective || (m.to === perspective && m.receivedAtUs !== null));
  // Completion order is itself information. Keep outgoing traffic in creation order.
  visible.sort((a, b) => a.id - b.id);
  const confirmed = new Set(visible.filter(m => m.to === perspective).map(m => m.replyId));
  const view: SimulationView = {
    nowUs, mode, perspective,
    worlds: scenario.worlds.map((profile, index) => {
      const { facts, knowledge } = state.settlements[index]!;
      const own = observer || profile.id === perspective;
      return {
        profile, local: localTime(nowUs, profile), facts: own ? facts : null,
        agents: own ? scenario.agents.filter(a => a.world === profile.id)
          .map(a => ({ ...a, onDuty: facts.onDuty })) : [],
        knowledge: own ? knowledge.map(k => ({ ...k, ageUs: nowUs - k.observedAtUs })) : [],
      };
    }),
    links: state.links.filter(link => observer || link.from === perspective || link.to === perspective)
      .map(link => ({ ...link, delayUs: signalDelayUs(link.from, link.to, nowUs, config) })),
    messages: visible.map(({ origin: _, ...m }) => {
      if (observer || m.to === perspective) return { ...m, status: statusOf(m, nowUs) };
      return {
        ...m, status: m.sentAtUs === null ? 'queued' : confirmed.has(m.id) ? 'answered' : 'sent',
        arrivalUs: null, receivedAtUs: null, workStartUs: null, completedAtUs: null,
      };
    }),
    logs: state.logs.filter(log => observer || log.world === perspective),
    counters: observer ? state.counters : null,
  };
  return structuredClone(view);
}
