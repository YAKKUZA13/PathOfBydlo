import type { CombatCommand } from '@arpg/game-domain';
import type { RunStepRequest, RunStepResponse, RunStatusResponse } from '@arpg/game-protocol';
import type { CombatTrace } from './combat-trace';

export function releaseControls(tick: number): CombatCommand[] {
  return [
    { kind: 'clear-input', tick, actorId: 'player' },
    { kind: 'move', tick, actorId: 'player', dir: { x: 0, z: 0 } },
    { kind: 'guard', tick, actorId: 'player', enabled: false },
    { kind: 'sprint', tick, actorId: 'player', enabled: false },
  ];
}

type Transport = {
  step(batch: RunStepRequest): Promise<RunStepResponse>;
  status(): Promise<RunStatusResponse>;
  apply(response: Omit<RunStepResponse, 'stateHash'>): void;
  fail(error: unknown): void;
  trace?: CombatTrace;
};

const STEPS = 6;

// Send every six sampled ticks, even when none produced commands. Two HTTP
// requests can overlap, but only the server advances the confirmed game state.
export class RemoteInput {
  private commands: CombatCommand[] = [];
  private release = false;
  private pending = 0;
  private stopped = false;
  private ordered = Promise.resolve();
  private confirmed: number;
  private start: number;
  constructor(
    public tick: number,
    private transport: Transport,
  ) {
    this.start = this.confirmed = tick;
  }

  get canSample() {
    return !this.stopped && (this.pending < 2 || this.tick - this.start < STEPS - 1);
  }

  reset() {
    // Earlier samples already happened in training. Release on the first
    // unplayed tick, including when blur and resume fire before that tick.
    this.release = true;
  }

  stop() {
    this.stopped = true;
  }

  sample(input: readonly CombatCommand[]) {
    if (!this.canSample) throw new Error('Remote input window is full');
    const commands = this.release ? [...releaseControls(this.tick), ...input] : input;
    this.release = false;
    // Same admission budget as the simulation. Never spill into another tick.
    this.commands.push(...commands.slice(0, 12));
    if (commands.length > 12) this.transport.trace?.dropped(commands.slice(12), 'command-budget');
    this.tick++;
    if (this.tick - this.start < STEPS) return;
    const batch = { expectedTick: this.start, steps: STEPS, commands: this.commands };
    this.commands = [];
    this.start = this.tick;
    this.pending++;
    const sent = this.send(batch);
    this.ordered = this.ordered.then(async () => {
      try {
        await this.receive(batch, sent);
      } catch (error) {
        if (!this.stopped) this.transport.fail(error);
        this.stop();
      } finally {
        this.pending--;
      }
    });
  }

  private async send(batch: RunStepRequest) {
    const id = this.transport.trace?.send(batch.commands, batch.commands, batch.expectedTick);
    try {
      const response = await this.transport.step(batch);
      return { id, response };
    } catch (error) {
      return { id, error };
    } finally {
      if (id !== undefined) this.transport.trace?.arrived(id);
    }
  }

  private async receive(batch: RunStepRequest, sent: ReturnType<RemoteInput['send']>) {
    for (let retry = 0; ; retry++) {
      const result = await sent;
      if (this.stopped) return;
      const { id, response } = result;
      if (id !== undefined) this.transport.trace?.response(id, response?.events ?? [], !response);
      if (response) {
        // A terminal receipt can finalize an already confirmed tick. stop()
        // excludes any duplicate receipt from the other in-flight window.
        if (
          response.serverTick < this.confirmed ||
          (response.serverTick === this.confirmed && !response.finished)
        )
          return;
        this.confirmed = response.serverTick;
        this.transport.apply(response);
        if (response.finished) this.stop();
        return;
      }
      const error = result.error;
      const code = (error as { code?: string } | null)?.code;
      if (code !== 'NETWORK' && code !== 'TICK_MISMATCH') throw error;
      const state = await this.transport.status();
      if (this.stopped) return;
      if (state.status !== 'active' || state.serverTick >= batch.expectedTick + STEPS) {
        if (state.serverTick > this.start) throw error;
        // A later window also committed. Its own ordered response can still
        // provide events absent from the status snapshot.
        if (state.serverTick > batch.expectedTick + STEPS && this.pending > 1) return;
        if (state.serverTick > this.confirmed || state.status !== 'active') {
          this.confirmed = state.serverTick;
          this.transport.apply({ ...state, finished: state.status !== 'active', events: [] });
        }
        if (state.status !== 'active') this.stop();
        return;
      }
      // A later request may have reached the server first. Only replay
      // an entire uncommitted window, guarded by the original expectedTick.
      if (state.serverTick !== batch.expectedTick || retry >= 2) throw error;
      sent = this.send(batch);
    }
  }
}
