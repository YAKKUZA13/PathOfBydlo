import { SIM_HZ, type CombatCommand, type CombatEvent, type FrameSnapshot, type RunResult } from '@arpg/game-domain';
import { Simulation, type SimulationSetup } from '@arpg/game-simulation';
import { CompactSnapshotWriter, type CompactState, type ReturnedSnapshot, type SnapshotTransportMode } from './snapshot-transport';

export type SimulationScript = { basicSkill: string; stageIvAudit?: boolean;
  fixedInputWindow?: { firstTick: number; lastTick: number } };
export type SimulationAck = { epoch: number; sequence: number; revision: number; eventThrough: number };
export type SimulationRequest =
  | { kind: 'open'; setup: SimulationSetup; script?: SimulationScript; transport?: SnapshotTransportMode }
  | { kind: 'pause'; paused: boolean }
  | { kind: 'commands'; commands: readonly CombatCommand[]; stageIvInput?: number; traceIds?: number[] }
  | { kind: 'pull'; ack?: SimulationAck }
  | { kind: 'return'; snapshot: ReturnedSnapshot };

type InputAck = { id: number; requestedTick: number; tick: number; appliedTick: number;
  receivedAtMs: number; tickFinishedAtMs: number };
export type CommandReceipt = { id: number; tick: number; reason?: string; instanceId?: string };
type FrameControl = {
  receipts?: CommandReceipt[];
  events: CombatEvent[];
  nextTick: number;
  result: RunResult | null;
  steps: { at: number; ms: number }[];
  latenessMs: number;
  stageIvAudit?: { snapshotAtMs: number; enqueuedAtMs: number; receivedAtMs?: number;
    snapshots: number; snapshotMs: number; messages: number; enqueueMs: number; events: number;
    inputAcks: InputAck[] };
  transport?: {
    generatedAt: number; postedAt: number; encodeMs: number; previousEnqueueMs: number | null;
    binaryBytes: number | null; transferredBackingBytes: number | null; sharedBytesWritten: number | null;
    retainedBinaryBytes: number | null; skippedPublications: number; eventThrough: number | null;
  };
};
export type SimulationFrame = FrameControl & {
  kind: 'frame';
  snapshot: FrameSnapshot;
  received?: { deliveryMs: number; decodeMs: number; ageMs: number; sharedBytesRead: number | null; dirtyRows: number | null };
};
export type SimulationResponse = SimulationFrame
  | (FrameControl & { kind: 'compact'; state: CompactState })
  | { kind: 'skip' }
  | { kind: 'error'; message: string };

const port = self as unknown as {
  postMessage(message: SimulationResponse, transfers?: Transferable[]): void;
  onmessage: ((message: MessageEvent<SimulationRequest>) => void) | null;
};
const tickMs = 1000 / SIM_HZ;
let sim: Simulation | undefined;
let latest: FrameSnapshot;
// Structured cloning changes command identity. Keep diagnostics outside the simulation payload.
let traced: WeakMap<CombatCommand, number> | undefined;
let receipts: CommandReceipt[] = [];
const tracedStep = {
  checksum: false,
  onCommand(command: CombatCommand, tick: number, reason?: string, instanceId?: string) {
    const id = traced?.get(command);
    if (id !== undefined) receipts.push({ id, tick, reason, instanceId });
  },
};
let script: SimulationScript | undefined;
let timer: ReturnType<typeof setTimeout>;
let paused = true;
let deadline = 0;
let events: CombatEvent[] = [];
let steps: SimulationFrame['steps'] = [];
let result: RunResult | null = null;
let playerInputAt = -Infinity;
let compact: CompactSnapshotWriter | undefined;
const epochMs = () => performance.timeOrigin + performance.now();
let snapshotAtMs = 0, snapshotMs = 0, snapshots = 0, messages = 0, enqueueMs = 0, publishedEvents = 0;
let pendingInput: Omit<InputAck, 'appliedTick' | 'tickFinishedAtMs'>[] = [];
let inputAcks: InputAck[] = [];
const measuredStep = { checksum: false, onSnapshot: (ms: number) => {
  snapshotAtMs = epochMs();
  snapshotMs += ms;
  snapshots++;
} };
let previousEnqueueMs: number | null = null;
let skippedPublications = 0;
let lastAcknowledgedEvent = 0;
let awaitingAck: SimulationAck | undefined;
let inFlightEvents = 0;
let transportFailed = false;
let topologyChanged = false;
const MAX_PENDING_EVENTS = 16384;

function publish() {
  if (!sim || transportFailed) return;
  const audit = script?.stageIvAudit;
  const start = audit ? performance.now() : 0;
  const eventThrough = lastAcknowledgedEvent + events.length;
  const state = compact?.write(latest, eventThrough, topologyChanged);
  if (compact && !state) {
    skippedPublications++;
    port.postMessage({ kind: 'skip' });
    return;
  }
  const encodedAt = !paused || audit ? performance.now() : 0;
  const location = state?.location;
  const control: FrameControl = {
    ...(receipts.length && { receipts }),
    events, steps, result, nextTick: sim.currentTick,
    latenessMs: paused ? 0 : Math.max(0, encodedAt - deadline),
    ...(audit && { stageIvAudit: { snapshotAtMs, enqueuedAtMs: 0, snapshots, snapshotMs, messages, enqueueMs,
      events: publishedEvents, inputAcks }, transport: {
      generatedAt: snapshotAtMs, postedAt: 0, encodeMs: encodedAt - start, previousEnqueueMs,
      binaryBytes: state?.binaryBytes ?? null,
      transferredBackingBytes: location?.kind === 'transfer' ? location.buffer.byteLength : null,
      sharedBytesWritten: location?.kind === 'shared' ? state!.binaryBytes : null,
      retainedBinaryBytes: compact?.retainedBytes ?? null,
      skippedPublications, eventThrough: state?.eventThrough ?? null,
    } }),
  };
  if (state) {
    awaitingAck = { epoch: state.location.epoch, sequence: state.sequence, revision: state.revision, eventThrough };
    inFlightEvents = events.length;
  }
  const message: SimulationResponse = state ? { kind: 'compact', state, ...control }
    : { kind: 'frame', snapshot: latest, ...control };
  const transfers = location?.kind === 'transfer' ? [location.buffer] : undefined;
  const enqueueStart = audit ? performance.now() : 0;
  if (control.stageIvAudit && control.transport) {
    control.stageIvAudit.enqueuedAtMs = control.transport.postedAt = performance.timeOrigin + enqueueStart;
  }
  port.postMessage(message, transfers);
  if (audit) {
    previousEnqueueMs = performance.now() - enqueueStart;
    enqueueMs += previousEnqueueMs;
    messages++;
    publishedEvents += events.length;
    inputAcks = [];
  }
  topologyChanged = false;
  if (receipts.length) receipts = [];
  events = [];
  steps = [];
}

function acknowledge(received?: SimulationAck): void {
  if (!compact || transportFailed) return;
  if (!awaitingAck && !received) return;
  if (!awaitingAck || !received || awaitingAck.epoch !== received.epoch
    || awaitingAck.sequence !== received.sequence || awaitingAck.revision !== received.revision
    || awaitingAck.eventThrough !== received.eventThrough) {
    throw new Error('Compact snapshot acknowledgement gap');
  }
  lastAcknowledgedEvent = received.eventThrough;
  compact.acknowledge(received.epoch, received.revision);
  awaitingAck = undefined;
  inFlightEvents = 0;
}

function collectEvents(produced: readonly CombatEvent[]): void {
  if (transportFailed) return;
  if (!compact) {
    for (const event of produced) events.push(event);
    return;
  }
  if (events.length + inFlightEvents + produced.length > MAX_PENDING_EVENTS) {
    events = [];
    steps = [];
    pendingInput = [];
    inputAcks = [];
    transportFailed = true;
    port.postMessage({ kind: 'error', message: 'Compact event backlog exhausted; restart the presentation session' });
    return;
  }
  for (const event of produced) {
    events.push(event);
    if (event.kind === 'CheckpointReset' || (event.kind === 'EntityDespawned' && event.entityId.startsWith('mob_'))) {
      topologyChanged = true;
    }
  }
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
      const fixedWindow = script?.fixedInputWindow;
      if (script && tick % 120 === 0 && (fixedWindow
        ? tick < fixedWindow.firstTick || tick > fixedWindow.lastTick + 60 : tick > playerInputAt + 60)) {
        sim.enqueue({ kind: 'move', tick, actorId: 'player', dir: { x: 0, z: tick % 240 === 0 ? .22 : -.22 } });
        sim.enqueue({ kind: 'action-start', tick, actorId: 'player', actionId: script.basicSkill });
      }
      const start = performance.now();
      const frame = sim.step(script?.stageIvAudit ? measuredStep : traced ? tracedStep : { checksum: false });
      latest = frame.snapshot;
      if (pendingInput.length) pendingInput = pendingInput.filter(probe => {
        if (probe.tick > tick) return true;
        inputAcks.push({ ...probe, appliedTick: tick, tickFinishedAtMs: epochMs() });
        return false;
      });
      collectEvents(frame.events);
      if (script && !transportFailed) steps.push({ at: performance.timeOrigin + start, ms: performance.now() - start });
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
        if (data.transport && data.transport !== 'clone') compact = new CompactSnapshotWriter(data.transport);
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
        if (script?.stageIvAudit && !transportFailed && data.stageIvInput !== undefined && data.commands.length === 1) {
          const requestedTick = data.commands[0]!.tick;
          pendingInput.push({ id: data.stageIvInput, requestedTick, tick: Math.max(sim.currentTick, requestedTick),
            receivedAtMs: epochMs() });
        }
        for (let i = 0; i < data.commands.length; i++) {
          const command = data.commands[i]!;
          const queued = { ...command, tick: Math.max(sim.currentTick, command.tick) };
          const id = data.traceIds?.[i];
          if (id !== undefined && id >= 0) (traced ??= new WeakMap()).set(queued, id);
          sim.enqueue(queued);
        }
        if (script && data.commands.length) playerInputAt = sim.currentTick;
        break;
      case 'pull':
        acknowledge(data.ack);
        publish();
        break;
      case 'return':
        compact?.release(data.snapshot);
        break;
    }
  } catch (error) { fail(error); }
};
