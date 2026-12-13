import { DEFAULT_REPLAY_EVENT_BUDGET, Simulation, createScenario, replay, replayChunks } from '../src/index.js';
import type { Command, Perspective, Preset, Replay, SimulationView, Snapshot, WorldId } from '../src/index.js';

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
const EVENTS_PER_CHUNK = 128;
const PLAY_INTERVAL_MS = 50;

export type Speed = 1 | 60 | 3600;
type Activity = 'paused' | 'playing' | 'advancing' | 'importing';
type ExportFormat = 'snapshot' | 'replay';
export type IssueCode =
  | 'advanceFailed' | 'commandFailed' | 'importFailed' | 'importTooLarge' | 'unsupportedSchema'
  | 'snapshotTooLarge' | 'replayTooLarge' | 'replayBudget' | 'exportFailed';
export interface Issue { code: IssueCode; detail?: string }

interface ControllerStatus {
  activity: Activity;
  preset: Preset;
  speed: Speed;
  issue: Issue | null;
}

export interface Scheduler {
  now(): number;
  schedule(callback: () => void, delayMs: number): () => void;
}

const utf8 = new TextEncoder();

export class DemoController {
  #simulation = new Simulation();
  #worldIds: WorldId[] = ['earth', 'moon', 'mars'];
  #freshSimulation = () => new Simulation();
  #status: ControllerStatus = { activity: 'paused', preset: 'daily-life', speed: 1, issue: null };
  #generation = 0;
  #cancelScheduled: (() => void) | undefined;
  #lastWallMs = 0;
  #fractionUs = 0;
  #playTargetUs = 0n;

  constructor(private readonly scheduler: Scheduler, private readonly changed: () => void) {}

  get status(): Readonly<ControllerStatus> { return { ...this.#status }; }

  view(perspective: Perspective = 'observer'): SimulationView {
    return this.#simulation.view(
      perspective === 'observer' || this.#worldIds.includes(perspective) ? perspective : 'observer',
    );
  }

  play(): void {
    if (this.#status.activity !== 'paused') return;
    this.#lastWallMs = this.scheduler.now();
    const generation = this.#generation;
    this.#publish('playing');
    this.#schedule(generation, PLAY_INTERVAL_MS, () => this.#playChunk(generation));
  }

  pause(): void {
    if (this.#status.activity !== 'playing') return;
    this.#invalidate();
    try {
      this.#accrueWallTime();
      this.#simulation.advanceTo(this.#playTargetUs, { maxEvents: EVENTS_PER_CHUNK });
      // Pause cancels any remaining wall-time catch-up, not pending engine events.
      this.#playTargetUs = this.#simulation.nowUs;
      this.#publish('paused');
    } catch (error) {
      this.#fail('advanceFailed', error);
    }
  }

  setSpeed(speed: Speed): void {
    if (this.#status.activity === 'playing') this.#accrueWallTime();
    this.#status.speed = speed;
    this.changed();
  }

  nextEvent(): void {
    if (!this.#canAdvance()) return;
    this.#invalidate();
    try {
      this.#simulation.nextEvent();
      this.#playTargetUs = this.#simulation.nowUs;
      this.#publish('paused');
    } catch (error) {
      this.#fail('advanceFailed', error);
    }
  }

  jump(durationUs: bigint): void {
    if (!this.#canAdvance()) return;
    this.#invalidate();
    const generation = this.#generation;
    const targetUs = this.#simulation.nowUs + durationUs;
    this.#publish('advancing');
    const chunk = () => {
      try {
        const { reachedTarget } = this.#simulation.advanceTo(targetUs, { maxEvents: EVENTS_PER_CHUNK });
        if (reachedTarget) {
          this.#playTargetUs = this.#simulation.nowUs;
          this.#publish('paused');
        } else {
          this.changed();
          this.#schedule(generation, 0, chunk);
        }
      } catch (error) {
        this.#fail('advanceFailed', error);
      }
    };
    this.#schedule(generation, 0, chunk);
  }

  reset(preset?: Preset): void {
    this.#invalidate();
    if (preset !== undefined) {
      this.#freshSimulation = () => new Simulation(createScenario(preset));
      this.#status.preset = preset;
    }
    this.#replace(this.#freshSimulation());
  }

  execute(command: Command): boolean {
    if (!this.#canAdvance()) return false;
    try {
      this.#simulation.execute(command);
      this.#publish(this.#status.activity);
      return true;
    } catch (error) {
      this.#fail('commandFailed', error);
      return false;
    }
  }

  async importFile(file: Pick<Blob, 'size' | 'text'>): Promise<boolean> {
    this.#invalidate();
    const generation = this.#generation;
    this.#playTargetUs = this.#simulation.nowUs;
    this.#publish('importing');
    if (file.size > IMPORT_MAX_BYTES) return this.#fail('importTooLarge');
    try {
      const text = await file.text();
      if (generation !== this.#generation) return false;
      if (utf8.encode(text).byteLength > IMPORT_MAX_BYTES) return this.#fail('importTooLarge');

      const input: unknown = JSON.parse(text);
      const schema = input !== null && typeof input === 'object' && 'schema' in input ? input.schema : null;
      if (schema !== 'ite.snapshot.v1' && schema !== 'ite.replay.v1') return this.#fail('unsupportedSchema');
      const candidate = schema === 'ite.snapshot.v1'
        ? Simulation.fromSnapshot(text)
        : await this.#restoreReplay(text, generation);
      if (!candidate || generation !== this.#generation) return false;
      const { scenario } = input as Snapshot | Replay;
      this.#freshSimulation = () => replay(
        { schema: 'ite.replay.v1', scenario, commands: [], nowUs: '0', ordinal: 0 },
        { maxEvents: 0 },
      );
      this.#status.preset = scenario.preset;
      this.#replace(candidate);
      return true;
    } catch (error) {
      if (generation !== this.#generation) return false;
      return this.#fail('importFailed', error);
    }
  }

  exportFile(format: ExportFormat): { text: string; filename: string } | null {
    if (!this.#canAdvance()) return null;
    try {
      const data = format === 'snapshot' ? this.#simulation.snapshot() : this.#simulation.exportReplay();
      const text = JSON.stringify(data);
      if (utf8.encode(text).byteLength > IMPORT_MAX_BYTES) {
        this.#publish(this.#status.activity, { code: format === 'snapshot' ? 'snapshotTooLarge' : 'replayTooLarge' });
        return null;
      }
      if (format === 'replay' && data.ordinal > DEFAULT_REPLAY_EVENT_BUDGET) {
        this.#publish(this.#status.activity, { code: 'replayBudget' });
        return null;
      }
      this.#publish(this.#status.activity);
      return { text, filename: `ite-${this.#status.preset}-${format}.json` };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.#publish(this.#status.activity, { code: 'exportFailed', detail });
      return null;
    }
  }

  #restoreReplay(text: string, generation: number): Promise<Simulation | undefined> {
    const reconstruction = replayChunks(text);
    return new Promise((resolve, reject) => {
      const cancel = () => resolve(undefined);
      const chunk = () => {
        try {
          const result = reconstruction.next();
          if (result.done) resolve(result.value);
          else this.#schedule(generation, 0, chunk, cancel);
        } catch (error) {
          reject(error);
        }
      };
      this.#schedule(generation, 0, chunk, cancel);
    });
  }

  #canAdvance(): boolean {
    return this.#status.activity === 'paused' || this.#status.activity === 'playing';
  }

  #publish(activity: Activity, issue: Issue | null = null): void {
    this.#status.activity = activity;
    this.#status.issue = issue;
    this.changed();
  }

  #fail(code: IssueCode, error?: unknown): false {
    this.#invalidate();
    this.#playTargetUs = this.#simulation.nowUs;
    const issue = error === undefined ? { code } : {
      code,
      detail: error instanceof Error ? error.message : String(error),
    };
    this.#publish('paused', issue);
    return false;
  }

  #invalidate(): void {
    this.#generation++;
    this.#cancelScheduled?.();
    this.#cancelScheduled = undefined;
  }

  #replace(candidate: Simulation): void {
    this.#worldIds = candidate.view().worlds.map(world => world.profile.id);
    this.#simulation = candidate;
    this.#playTargetUs = candidate.nowUs;
    this.#fractionUs = 0;
    this.#publish('paused');
  }

  #accrueWallTime(): void {
    const now = this.scheduler.now();
    const contributionUs = (now - this.#lastWallMs) * (1000 * this.#status.speed) + this.#fractionUs;
    this.#lastWallMs = now;
    const wholeUs = Math.floor(contributionUs);
    this.#fractionUs = contributionUs - wholeUs;
    this.#playTargetUs += BigInt(wholeUs);
  }

  #playChunk(generation: number): void {
    try {
      this.#accrueWallTime();
      const { reachedTarget } = this.#simulation.advanceTo(this.#playTargetUs, { maxEvents: EVENTS_PER_CHUNK });
      this.changed();
      this.#schedule(generation, reachedTarget ? PLAY_INTERVAL_MS : 0, () => this.#playChunk(generation));
    } catch (error) {
      this.#fail('advanceFailed', error);
    }
  }

  #schedule(generation: number, delayMs: number, callback: () => void, onCancel?: () => void): void {
    if (generation !== this.#generation) {
      onCancel?.();
      return;
    }
    const cancel = this.scheduler.schedule(() => {
      if (generation !== this.#generation) return;
      this.#cancelScheduled = undefined;
      callback();
    }, delayMs);
    this.#cancelScheduled = () => {
      cancel();
      onCancel?.();
    };
  }
}
