import type { CombatCommand } from '@arpg/game-domain';
import type { SimulationSetup } from '@arpg/game-simulation';
import { CompactSnapshotReader, resolveSnapshotMode, type SnapshotTransportMode,
  type CompactDecodePolicy } from './snapshot-transport';
import type { SimulationAck, SimulationFrame, SimulationRequest, SimulationResponse, SimulationScript } from './simulation-worker';

/** Presentation pulls one snapshot at a time while the authoritative clock runs in a worker. */
export function createLocalSimulation(setup: SimulationSetup, receive: (frame: SimulationFrame) => void,
  failure: (error: Error) => void, script?: SimulationScript,
  requestedTransport: SnapshotTransportMode = 'clone', decodePolicy: CompactDecodePolicy = 'fresh') {
  const worker = new Worker(new URL('./simulation-worker.ts', import.meta.url), { type: 'module' });
  const transport = resolveSnapshotMode(requestedTransport, globalThis.crossOriginIsolated, typeof SharedArrayBuffer === 'function');
  const reader = transport === 'clone' ? undefined : new CompactSnapshotReader({ policy: decodePolicy });
  let pulling = true;
  let disposed = false;
  let failed = false;
  let ack: SimulationAck | undefined;
  let receivedThrough = 0;
  let tick = 0;
  let paused = true;
  let initialization: ((frame: SimulationFrame) => void) | undefined;
  let initializationError: ((error: Error) => void) | undefined;
  const initial = new Promise<SimulationFrame>((resolve, reject) => {
    initialization = resolve;
    initializationError = reject;
  });
  const send = (request: SimulationRequest, transfers?: Transferable[]) => {
    if (disposed || failed) return;
    if (transfers) worker.postMessage(request, transfers);
    else worker.postMessage(request);
  };
  const reportFailure = (error: Error) => {
    if (disposed || failed) return;
    failed = true;
    reader?.clearReuseCache();
    if (initializationError) initializationError(error);
    else failure(error);
  };
  worker.onerror = event => reportFailure(new Error(event.message || 'Simulation worker failed'));
  worker.onmessage = ({ data }: MessageEvent<SimulationResponse>) => {
    if (disposed || failed) return;
    if (data.kind === 'error') { reportFailure(new Error(data.message)); return; }
    pulling = false;
    if (data.kind === 'skip') return;
    const arrival = data.stageIvAudit ? performance.now() : undefined;
    let frame: SimulationFrame;
    let sharedBytesRead: number | null = null;
    let dirtyRows: number | null = null;
    let returned: Extract<SimulationRequest, { kind: 'return' }> | undefined;
    if (data.kind === 'compact') {
      const { state, ...control } = data;
      try {
        const eventThrough = receivedThrough + data.events.length;
        if (!reader || eventThrough !== state.eventThrough) throw new Error('Compact event sequence gap');
        const read = reader.read(state);
        const { location, sequence, revision } = state;
        receivedThrough = eventThrough;
        ack = { epoch: location.epoch, sequence, revision, eventThrough };
        frame = { ...control, kind: 'frame', snapshot: read.snapshot };
        dirtyRows = read.dirtyRows;
        if (location.kind === 'transfer') {
          returned = { kind: 'return', snapshot: { ...location, sequence } };
        } else {
          sharedBytesRead = read.bytes;
        }
      } catch (error) {
        reportFailure(error instanceof Error ? error : new Error(String(error)));
        return;
      }
    } else {
      frame = data;
    }
    if (arrival !== undefined && frame.stageIvAudit) {
      const arrivedAt = performance.timeOrigin + arrival;
      frame.stageIvAudit.receivedAtMs = arrivedAt;
      if (frame.transport) {
        frame.received = { deliveryMs: arrivedAt - frame.transport.postedAt, decodeMs: performance.now() - arrival,
          ageMs: arrivedAt - frame.transport.generatedAt, sharedBytesRead, dirtyRows };
      }
    }
    if (returned) send(returned, [returned.snapshot.buffer]);
    tick = frame.nextTick;
    if (initialization) {
      initialization(frame);
      initialization = initializationError = undefined;
    } else receive(frame);
  };
  send({ kind: 'open', setup, script, transport });
  return {
    initial,
    transport,
    get reliableEventsReceived() { return reader ? receivedThrough : null; },
    get currentTick() { return tick; },
    enqueue(commands: readonly CombatCommand[], stageIvInput?: number, traceIds?: number[]) {
      if (commands.length) send({ kind: 'commands', commands, ...(traceIds && { traceIds }),
        ...(stageIvInput !== undefined && { stageIvInput }) });
    },
    pull() {
      if (pulling || disposed || failed) return;
      pulling = true;
      send(ack ? { kind: 'pull', ack } : { kind: 'pull' });
      ack = undefined;
    },
    setPaused(value: boolean) {
      if (value === paused) return;
      paused = value;
      send({ kind: 'pause', paused: value });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      reader?.clearReuseCache();
      initializationError?.(new DOMException('Simulation disposed', 'AbortError'));
      worker.terminate();
    },
  };
}
