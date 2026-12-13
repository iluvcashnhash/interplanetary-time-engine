import { SECOND } from '../src/index.js';
import type { SimulationView } from '../src/index.js';

const PROGRESS_SCALE = 2n ** 53n;

export function missionTime(nowUs: bigint): string {
  const seconds = nowUs / SECOND;
  const days = String(seconds / 86_400n).padStart(3, '0');
  const hours = String(seconds / 3_600n % 24n).padStart(2, '0');
  const minutes = String(seconds / 60n % 60n).padStart(2, '0');
  return `${days}:${hours}:${minutes}:${String(seconds % 60n).padStart(2, '0')}`;
}

export function signalProgress(signal: SimulationView['messages'][number], nowUs: bigint): number | null {
  const { sentAtUs, arrivalUs } = signal;
  if (signal.status !== 'inflight' || sentAtUs === null || arrivalUs === null) return null;
  if (nowUs <= sentAtUs) return 0;
  if (nowUs >= arrivalUs) return 1;
  return Number((nowUs - sentAtUs) * PROGRESS_SCALE / (arrivalUs - sentAtUs)) / Number(PROGRESS_SCALE);
}

export function networkSummary(view: SimulationView) {
  const pendingSignals = view.messages.filter(signal =>
    signal.status === 'queued' || signal.status === 'inflight' || signal.status === 'waiting' ||
    signal.status === 'processing' || signal.status === 'sent').length;
  return {
    connectedLinks: view.links.filter(link => link.available).length,
    visibleLinks: view.links.length,
    pendingSignals,
  };
}
