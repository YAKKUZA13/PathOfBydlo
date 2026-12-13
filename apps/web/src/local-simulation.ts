import type { CombatCommand } from '@arpg/game-domain';
import type { SimulationSetup } from '@arpg/game-simulation';
import type { SimulationFrame, SimulationRequest, SimulationResponse } from './simulation-worker';

/** Presentation pulls one snapshot at a time while the authoritative clock runs in a worker. */
export function createLocalSimulation(setup: SimulationSetup, receive: (frame: SimulationFrame) => void,
  failure: (error: Error) => void, script?: { basicSkill: string; stageIvAudit?: boolean }) {
  const worker = new Worker(new URL('./simulation-worker.ts', import.meta.url), { type: 'module' });
  let pulling = true;
  let disposed = false;
  let tick = 0;
  let paused = true;
  let initialization: ((frame: SimulationFrame) => void) | undefined;
  let initializationError: ((error: Error) => void) | undefined;
  const initial = new Promise<SimulationFrame>((resolve, reject) => {
    initialization = resolve;
    initializationError = reject;
  });
  const send = (request: SimulationRequest) => { if (!disposed) worker.postMessage(request); };
  const reportFailure = (error: Error) => {
    if (disposed) return;
    if (initializationError) initializationError(error);
    else failure(error);
  };
  worker.onerror = event => reportFailure(new Error(event.message || 'Simulation worker failed'));
  worker.onmessage = ({ data }: MessageEvent<SimulationResponse>) => {
    if (disposed) return;
    if (data.kind === 'error') { reportFailure(new Error(data.message)); return; }
    if (data.stageIvAudit) data.stageIvAudit.receivedAtMs = performance.timeOrigin + performance.now();
    pulling = false;
    tick = data.nextTick;
    if (initialization) {
      initialization(data);
      initialization = initializationError = undefined;
    } else receive(data);
  };
  send({ kind: 'open', setup, script });
  return {
    initial,
    get currentTick() { return tick; },
    enqueue(commands: readonly CombatCommand[], stageIvInput?: number) {
      if (commands.length) send({ kind: 'commands', commands,
        ...(stageIvInput !== undefined && { stageIvInput }) });
    },
    pull() {
      if (pulling || disposed) return;
      pulling = true;
      send({ kind: 'pull' });
    },
    setPaused(value: boolean) {
      if (value === paused) return;
      paused = value;
      send({ kind: 'pause', paused: value });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      initializationError?.(new DOMException('Simulation disposed', 'AbortError'));
      worker.terminate();
    },
  };
}
