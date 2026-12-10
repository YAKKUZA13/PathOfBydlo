import { SIM_HZ, type CombatCommand, type CombatEvent, type FrameSnapshot, type RunResult } from '@arpg/game-domain';
import { Simulation, type SimulationSetup } from '@arpg/game-simulation';

type Scripted = { basicSkill: string };
export type SimulationRequest =
  | { kind: 'open'; setup: SimulationSetup; script?: Scripted }
  | { kind: 'pause'; paused: boolean }
  | { kind: 'commands'; commands: readonly CombatCommand[] }
  | { kind: 'pull' };

export type SimulationFrame = {
  kind: 'frame';
  snapshot: FrameSnapshot;
  events: CombatEvent[];
  nextTick: number;
  result: RunResult | null;
  steps: { at: number; ms: number }[];
  latenessMs: number;
};
export type SimulationResponse = SimulationFrame | { kind: 'error'; message: string };

const port = self as unknown as {
  postMessage(message: SimulationResponse): void;
  onmessage: ((message: MessageEvent<SimulationRequest>) => void) | null;
};
const tickMs = 1000 / SIM_HZ;
let sim: Simulation | undefined;
let latest: FrameSnapshot;
let script: Scripted | undefined;
let timer: ReturnType<typeof setTimeout>;
let paused = true;
let deadline = 0;
let events: CombatEvent[] = [];
let steps: SimulationFrame['steps'] = [];
let result: RunResult | null = null;
let playerInputAt = -Infinity;

function publish() {
  if (!sim) return;
  port.postMessage({
    kind: 'frame', snapshot: latest, events, steps, result, nextTick: sim.currentTick,
    latenessMs: paused ? 0 : Math.max(0, performance.now() - deadline),
  });
  events = [];
  steps = [];
}

function fail(error: unknown) {
  paused = true;
  clearTimeout(timer);
  port.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
}

function pump() {
  if (!sim || paused) return;
  try {
    // Keep outstanding ticks on the fixed clock. Yield to input and snapshots during catch-up.
    for (let count = 0; count < 4 && performance.now() >= deadline; count++) {
      const tick = sim.currentTick;
      if (script && tick % 120 === 0 && tick > playerInputAt + 60) {
        sim.enqueue({ kind: 'move', tick, actorId: 'player', dir: { x: 0, z: tick % 240 === 0 ? .22 : -.22 } });
        sim.enqueue({ kind: 'action-start', tick, actorId: 'player', actionId: script.basicSkill });
      }
      const start = performance.now();
      const frame = sim.step({ checksum: false });
      latest = frame.snapshot;
      for (const event of frame.events) events.push(event);
      if (script) steps.push({ at: performance.timeOrigin + start, ms: performance.now() - start });
      deadline += tickMs;
      if (latest.outcome) {
        result = sim.getResult();
        paused = true;
        return;
      }
    }
    timer = setTimeout(pump, Math.max(0, deadline - performance.now()));
  } catch (error) { fail(error); }
}

port.onmessage = ({ data }) => {
  try {
    switch (data.kind) {
      case 'open':
        if (sim) throw new Error('Simulation worker is already initialized');
        sim = new Simulation(data.setup);
        script = data.script;
        latest = sim.getSnapshot();
        publish();
        break;
      case 'pause':
        if (!sim || result || paused === data.paused) break;
        paused = data.paused;
        clearTimeout(timer);
        if (!paused) {
          deadline = performance.now() + tickMs;
          pump();
        }
        break;
      case 'commands':
        if (!sim || result) break;
        for (const command of data.commands) {
          sim.enqueue({ ...command, tick: Math.max(sim.currentTick, command.tick) });
        }
        if (script && data.commands.length) playerInputAt = sim.currentTick;
        break;
      case 'pull':
        publish();
        break;
    }
  } catch (error) { fail(error); }
};
