import { SIM_HZ, type CombatCommand, type CombatEvent, type FrameSnapshot, type RunResult } from '@arpg/game-domain';
import { Simulation, type SimulationSetup } from '@arpg/game-simulation';

type Scripted = { basicSkill: string; stageIvAudit?: boolean };
export type SimulationRequest =
  | { kind: 'open'; setup: SimulationSetup; script?: Scripted }
  | { kind: 'pause'; paused: boolean }
  | { kind: 'commands'; commands: readonly CombatCommand[]; stageIvInput?: number }
  | { kind: 'pull' };

type InputAck = { id: number; tick: number; receivedAtMs: number; tickFinishedAtMs: number };
export type SimulationFrame = {
  kind: 'frame';
  snapshot: FrameSnapshot;
  events: CombatEvent[];
  nextTick: number;
  result: RunResult | null;
  steps: { at: number; ms: number }[];
  latenessMs: number;
  stageIvAudit?: { snapshotAtMs: number; enqueuedAtMs: number; receivedAtMs?: number;
    snapshots: number; snapshotMs: number; messages: number; enqueueMs: number; events: number;
    inputAcks: InputAck[] };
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
const epochMs = () => performance.timeOrigin + performance.now();
let snapshotAtMs = 0, snapshotMs = 0, snapshots = 0, messages = 0, enqueueMs = 0, publishedEvents = 0;
let pendingInput: Omit<InputAck, 'tickFinishedAtMs'>[] = [];
let inputAcks: InputAck[] = [];
const measuredStep = { checksum: false, onSnapshot: (ms: number) => {
  snapshotAtMs = epochMs();
  snapshotMs += ms;
  snapshots++;
} };

function publish() {
  if (!sim) return;
  const audit = script?.stageIvAudit;
  const enqueuedAtMs = audit ? epochMs() : 0;
  port.postMessage({
    kind: 'frame', snapshot: latest, events, steps, result, nextTick: sim.currentTick,
    latenessMs: paused ? 0 : Math.max(0, performance.now() - deadline),
    ...(audit && { stageIvAudit: { snapshotAtMs, enqueuedAtMs, snapshots, snapshotMs, messages, enqueueMs,
      events: publishedEvents, inputAcks } }),
  });
  if (audit) {
    enqueueMs += epochMs() - enqueuedAtMs;
    messages++;
    publishedEvents += events.length;
    inputAcks = [];
  }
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
      const frame = sim.step(script?.stageIvAudit ? measuredStep : { checksum: false });
      latest = frame.snapshot;
      if (pendingInput.length) pendingInput = pendingInput.filter(probe => {
        if (probe.tick > tick) return true;
        inputAcks.push({ ...probe, tickFinishedAtMs: epochMs() });
        return false;
      });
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
        if (script?.stageIvAudit) snapshotAtMs = epochMs();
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
        if (script?.stageIvAudit && data.stageIvInput !== undefined && data.commands.length === 1) {
          pendingInput.push({ id: data.stageIvInput, tick: Math.max(sim.currentTick, data.commands[0]!.tick),
            receivedAtMs: epochMs() });
        }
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
