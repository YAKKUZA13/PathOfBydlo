import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { createFixedInputProbes, fixedInputTargetTick } from '../../apps/web/src/fixed-input-probes';
import { CompactSnapshotReader } from '../../apps/web/src/snapshot-transport';
import type { SimulationAck, SimulationRequest, SimulationResponse } from '../../apps/web/src/simulation-worker';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('Stage IV simulation Worker protocol', () => {
  it('records matched observations, late accepted probes, overwritten movement and missing dispatch', () => {
    const tracker = createFixedInputProbes(4);
    const ack = (id: number, lateness: number) => ({
      id, requestedTick: fixedInputTargetTick(id), tick: fixedInputTargetTick(id) + lateness,
      appliedTick: fixedInputTargetTick(id) + lateness, receivedAtMs: 102, tickFinishedAtMs: 104,
    });
    tracker.arm(1, 194);
    tracker.dispatch(100, 101);
    tracker.acknowledge([ack(1, 0)]);
    tracker.observe(199, 1, () => 105);
    expect(tracker.submit(() => 106)).toBeUndefined();
    tracker.observe(200, 1, () => 105);
    expect(tracker.submit(() => 106)).toBe(6);
    tracker.arm(2, 206);
    tracker.dispatch(100, 101);
    tracker.acknowledge([ack(2, 1)]);
    tracker.arm(3, 218);
    tracker.dispatch(100, 101);
    tracker.acknowledge([ack(3, 0)]);
    expect(tracker.report()).toMatchObject({ planned: 4, dispatched: 3, acknowledged: 3,
      lateAccepted: 1, lateApplied: 1, unobserved: 2, overwritten: 1, submitted: 1 });
    expect(tracker.report().probes[1]).toMatchObject({ id: 2, overwrittenById: 3, inputToSubmitMs: null });
  });

  for (const mode of ['transfer', 'shared'] as const) {
    it(`keeps fixed ticks and reliable event acknowledgement active with ${mode}`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      const responses: SimulationResponse[] = [];
      const port = {
        onmessage: null as ((message: MessageEvent<SimulationRequest>) => void) | null,
        postMessage(message: SimulationResponse, transfer: Transferable[] = []) {
          responses.push(structuredClone(message, { transfer }));
        },
      };
      vi.stubGlobal('self', port);
      await import('../../apps/web/src/simulation-worker');
      const send = (data: SimulationRequest, transfer: Transferable[] = []) => {
        port.onmessage!({ data: structuredClone(data, { transfer }) } as MessageEvent<SimulationRequest>);
      };
      const control = makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD, seed: 1348 });
      send({ kind: 'open', setup: control.setUp, transport: mode, script: { basicSkill: 'witch.basic_void_bolt' } });
      const reader = new CompactSnapshotReader({ policy: 'share-unchanged' });
      let eventThrough = 0;
      function receive() {
        const reply = responses.shift();
        if (reply?.kind !== 'compact') throw new Error(`Expected compact Worker response, received ${reply?.kind}`);
        expect(reply.stageIvAudit).toBeUndefined();
        expect(reply.transport).toBeUndefined();
        const { state } = reply;
        const snapshot = reader.read(state).snapshot;
        eventThrough += reply.events.length;
        expect(state.eventThrough).toBe(eventThrough);
        const ack: SimulationAck = { epoch: state.location.epoch, sequence: state.sequence,
          revision: state.revision, eventThrough };
        if (state.location.kind === 'transfer') {
          const { location, sequence } = state;
          send({ kind: 'return', snapshot: { ...location, sequence } }, [location.buffer]);
        }
        return { snapshot, ack, events: reply.events, nextTick: reply.nextTick };
      }

      const initial = receive();
      expect(initial.snapshot).toStrictEqual(control.getSnapshot());
      expect(initial.events).toEqual([]);
      send({ kind: 'pause', paused: false });
      const command = { kind: 'move', tick: 0, actorId: 'player', dir: { x: .3, z: 0 } } as const;
      send({ kind: 'commands', commands: [command] });
      control.enqueue(command);
      await vi.advanceTimersByTimeAsync(180);
      expect(responses).toEqual([]);
      send({ kind: 'pull', ack: initial.ack });
      const later = receive();
      expect(later.nextTick).toBeGreaterThan(6);
      const expectedEvents = [];
      for (let tick = 0; tick < later.nextTick; tick++) expectedEvents.push(...control.step().events);
      expect(later.events).toEqual(expectedEvents);
      expect(later.events.length).toBeGreaterThan(0);
      expect(later.snapshot).toStrictEqual(control.getSnapshot());
      send({ kind: 'pull', ack: later.ack });
      const repeated = receive();
      expect(repeated.events.length).toBe(0);
      expect(repeated.snapshot).toStrictEqual(later.snapshot);
      send({ kind: 'pull', ack: later.ack });
      expect(responses.shift()).toMatchObject({ kind: 'error', message: /acknowledgement gap/ });
      control.dispose();
    });
  }

  it('keeps diagnostic input acknowledgement independent of the reliable event watermark', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const responses: SimulationResponse[] = [];
    const port = {
      onmessage: null as ((message: MessageEvent<SimulationRequest>) => void) | null,
      postMessage(message: SimulationResponse) { responses.push(structuredClone(message)); },
    };
    vi.stubGlobal('self', port);
    await import('../../apps/web/src/simulation-worker');
    const send = (data: SimulationRequest) => port.onmessage!({ data } as MessageEvent<SimulationRequest>);
    const control = makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD, seed: 1348 });
    try {
      send({ kind: 'open', setup: control.setUp, transport: 'shared',
        script: { basicSkill: 'witch.basic_void_bolt', stageIvAudit: true } });
      const initial = responses.shift();
      if (initial?.kind !== 'compact') throw new Error('Expected compact open response');
      expect(initial.stageIvAudit?.inputAcks).toEqual([]);
      const initialState = initial.state;
      send({ kind: 'pause', paused: false });
      send({ kind: 'commands', stageIvInput: 42, commands: [
        { kind: 'move', tick: 2, actorId: 'player', dir: { x: .3, z: 0 } },
      ] });
      await vi.advanceTimersByTimeAsync(70);
      send({ kind: 'pull', ack: { epoch: initialState.location.epoch, sequence: initialState.sequence,
        revision: initialState.revision, eventThrough: initialState.eventThrough } });
      const latest = responses.shift();
      if (latest?.kind !== 'compact') throw new Error('Expected compact tick response');
      expect(latest.state.eventThrough).toBe(latest.events.length);
      expect(latest.transport?.eventThrough).toBe(latest.state.eventThrough);
      expect(latest.stageIvAudit?.inputAcks).toEqual([
        { id: 42, requestedTick: 2, tick: 2, appliedTick: 2,
          receivedAtMs: expect.any(Number), tickFinishedAtMs: expect.any(Number) },
      ]);
      expect(latest.stageIvAudit?.enqueuedAtMs).toBe(latest.transport?.postedAt);
      expect(latest.stageIvAudit?.snapshotAtMs).toBe(latest.transport?.generatedAt);
      const state = latest.state;
      send({ kind: 'pull', ack: { epoch: state.location.epoch, sequence: state.sequence,
        revision: state.revision, eventThrough: state.eventThrough } });
      const repeated = responses.shift();
      if (repeated?.kind !== 'compact') throw new Error('Expected compact repeat response');
      expect(repeated.stageIvAudit?.inputAcks).toEqual([]);
      expect(repeated.state.eventThrough).toBe(state.eventThrough);
    } finally { control.dispose(); }
  });

  it('reports reliable backlog exhaustion while the authoritative clock advances', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const sim = makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD, seed: 1348 });
    const snapshot = sim.getSnapshot();
    const overflow = Array.from({ length: 16385 }, () => ({
      kind: 'EncounterStarted', tick: 0, encounterId: 'overflow-test',
    }));
    let simulatedTicks = 0;
    vi.doMock('@arpg/game-simulation', () => ({
      Simulation: class {
        get currentTick() { return simulatedTicks; }
        getSnapshot() { return snapshot; }
        step() {
          simulatedTicks++;
          return { snapshot, events: simulatedTicks === 1 ? overflow : [] };
        }
      },
    }));
    const responses: SimulationResponse[] = [];
    const port = {
      onmessage: null as ((message: MessageEvent<SimulationRequest>) => void) | null,
      postMessage(message: SimulationResponse) { responses.push(message); },
    };
    vi.stubGlobal('self', port);
    try {
      await import('../../apps/web/src/simulation-worker');
      const send = (data: SimulationRequest) => port.onmessage!({ data } as MessageEvent<SimulationRequest>);
      send({ kind: 'open', setup: sim.setUp, transport: 'shared' });
      expect(responses.shift()?.kind).toBe('compact');
      send({ kind: 'pause', paused: false });
      await vi.advanceTimersByTimeAsync(200);
      expect(simulatedTicks).toBeGreaterThan(6);
      expect(responses).toEqual([{ kind: 'error', message: expect.stringMatching(/backlog exhausted/) }]);
      send({ kind: 'pull' });
      expect(responses.length).toBe(1);
    } finally {
      vi.doUnmock('@arpg/game-simulation');
      sim.dispose();
    }
  });
});

it.each(['clone', 'transfer'] as const)('reports traced input once over %s without altering events', async (transport) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const responses: SimulationResponse[] = [];
  const port = {
    onmessage: null as ((message: MessageEvent<SimulationRequest>) => void) | null,
    postMessage(message: SimulationResponse) { responses.push(structuredClone(message)); },
  };
  vi.stubGlobal('self', port);
  await import('../../apps/web/src/simulation-worker');
  const send = (data: SimulationRequest) =>
    port.onmessage!({ data: structuredClone(data) } as MessageEvent<SimulationRequest>);
  const control = makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD });
  function read() {
    const reply = responses.shift();
    if (!reply || reply.kind === 'error' || reply.kind === 'skip') throw Error('Missing snapshot');
    if (reply.kind === 'compact') {
      const { location, sequence, revision, eventThrough } = reply.state;
      if (location.kind === 'transfer') send({ kind: 'return', snapshot: { ...location, sequence } });
      return { reply, ack: { epoch: location.epoch, sequence, revision, eventThrough } };
    }
    return { reply, ack: undefined };
  }
  send({ kind: 'open', setup: control.setUp, transport });
  const initial = read();
  expect(initial.reply.receipts).toBeUndefined();
  const command = { kind: 'action-start', tick: 0, actorId: 'player', actionId: 'witch.basic_void_bolt' } as const;
  send({ kind: 'commands', commands: [command], traceIds: [0] });
  send({ kind: 'pause', paused: false });
  await vi.advanceTimersByTimeAsync(60);
  send({ kind: 'pull', ack: initial.ack });
  const frame = read();
  control.enqueue(command);
  const events = [];
  while (control.currentTick < frame.reply.nextTick) events.push(...control.step().events);
  expect(frame.reply.events).toEqual(events);
  expect(frame.reply.receipts).toMatchObject([{ id: 0, tick: 0, instanceId: 'player:1' }]);
  send({ kind: 'pull', ack: frame.ack });
  expect(read().reply.receipts).toBeUndefined();
  control.dispose();
});
