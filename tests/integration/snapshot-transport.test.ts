import { describe, expect, it } from 'vitest';
import { CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import type { CombatEvent, EntitySnapshot, FrameSnapshot } from '@arpg/game-domain';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import {
  CompactSnapshotReader, CompactSnapshotWriter, resolveSnapshotMode,
  type CompactState,
} from '../../apps/web/src/snapshot-transport';

function handoff(state: CompactState) {
  if (state.location.kind === 'shared') return structuredClone(state);
  const { buffer } = state.location;
  const next = structuredClone(state, { transfer: [buffer] });
  expect(buffer.byteLength).toBe(0);
  return next;
}

function returnBuffer(writer: CompactSnapshotWriter, state: CompactState): boolean {
  if (state.location.kind !== 'transfer') return false;
  const location = { ...state.location, sequence: state.sequence };
  const returned = structuredClone(location, { transfer: [location.buffer] });
  return writer.release(returned);
}

describe('Stage IV compact snapshot transport', () => {
  const createSim = () => makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD, seed: 1348 });
  for (const mode of ['transfer', 'shared'] as const) {
    it(`round-trips the real game snapshot, event watermark and deterministic replay with ${mode}`, () => {
      const control = createSim();
      const candidate = createSim();
      const reader = new CompactSnapshotReader({ policy: 'share-unchanged' });
      const writer = new CompactSnapshotWriter(mode);
      let allEvents = 0;
      let pending: CombatEvent[] = [];
      let lastConsumed = 0;
      let retained = 0;
      for (let tick = 0; tick < 240; tick++) {
        for (const sim of [control, candidate]) {
          sim.enqueue({ kind: 'move', tick, actorId: 'player', dir: { x: .5, z: (tick % 120 < 60 ? 1 : -1) * .2 } });
          if (tick % 15 === 0) sim.enqueue({ kind: 'action-start', tick, actorId: 'player', actionId: 'witch.basic_void_bolt' });
        }
        const baseline = control.step();
        const next = candidate.step();
        expect(next.stateHash).toBe(baseline.stateHash);
        expect(next.events).toEqual(baseline.events);
        pending.push(...next.events);
        allEvents += baseline.events.length;
        if (tick % 7 !== 0 && tick !== 239) continue;

        const source = writer.write(next.snapshot, lastConsumed + pending.length)!;
        const held = handoff(source);
        const result = reader.read(held);
        expect(result.snapshot).toStrictEqual(baseline.snapshot);
        expect(held.eventThrough - lastConsumed).toBe(pending.length);
        lastConsumed = held.eventThrough;
        pending = [];
        writer.acknowledge(held.location.epoch, held.revision);
        if (mode === 'transfer') expect(returnBuffer(writer, held)).toBe(true);
        retained = retained || writer.retainedBytes;
        expect(writer.retainedBytes).toBe(retained);
      }
      expect(lastConsumed).toBe(allEvents);
      expect(allEvents).toBeGreaterThan(0);
      control.dispose();
      candidate.dispose();
    });

    it(`marks pages relative to applied state through a missed publish and resets after topology changes with ${mode}`, () => {
      const sim = createSim();
      const base = sim.getSnapshot();
      const mob = base.entities.find((e) => e.kind === 'mob' && e.form === undefined && e.boss === undefined);
      expect(mob).toBeDefined();
      const entities = Array.from({ length: 48 }, (_, index) => ({ ...mob!, id: `mob-${index}` }));
      const snapshot = (tick: number, rows: EntitySnapshot[] = entities): FrameSnapshot => ({ ...base, tick, entities: rows });
      const writer = new CompactSnapshotWriter(mode);
      const reader = new CompactSnapshotReader();
      const take = (state: CompactState) => {
        const held = handoff(state);
        const result = reader.read(held);
        writer.acknowledge(held.location.epoch, held.revision);
        if (mode === 'transfer') expect(returnBuffer(writer, held)).toBe(true);
        return result;
      };
      expect(take(writer.write(snapshot(0), 0)!).dirtyRows).toBe(48);
      entities[2] = { ...entities[2]!, hp: 123 };
      const missed = writer.write(snapshot(1), 0)!;
      entities[44] = { ...entities[44]!, hp: 456 };
      const latest = take(writer.write(snapshot(2), 1)!);
      expect(latest.dirtyRows).toBe(32);
      expect(latest.snapshot.entities[2]?.hp).toBe(123);
      expect(latest.snapshot.entities[44]?.hp).toBe(456);
      if (mode === 'transfer') expect(returnBuffer(writer, handoff(missed))).toBe(true);
      else expect(() => reader.read(handoff(missed))).toThrow('Stale');
      expect(take(writer.write(snapshot(3), 1)!).dirtyRows).toBe(0);
      const restored = take(writer.write(snapshot(4), 2, true)!);
      expect(restored.fullResync).toBe(true);
      expect(restored.dirtyRows).toBe(48);
      expect(take(writer.write(snapshot(5, entities.toReversed()), 2)!).fullResync).toBe(true);
      sim.dispose();
    });
  }

  it('respects slot ownership across starvation, epoch changes and a stale notification', () => {
    const sim = createSim();
    const base = sim.getSnapshot();
    const writer = new CompactSnapshotWriter('shared');
    const reader = new CompactSnapshotReader();
    const initial = handoff(writer.write(base, 0)!);
    const mid = handoff(writer.write(base, 0)!);
    const last = handoff(writer.write(base, 0)!);
    expect(writer.write(base, 0)).toBeUndefined();
    reader.read(initial);
    reader.read(last);
    expect(() => reader.read(mid)).toThrow('Stale');
    const next = handoff(writer.write(base, 0)!);
    expect(() => reader.read(initial)).toThrow('Stale');
    reader.read(next);
    const stale = handoff(writer.write(base, 0)!);
    const resized = { ...base, runId: 'next-zone', entities: Array.from({ length: 300 }, (_, index) => ({
      ...base.entities[0]!, id: `next-zone-${index}` })) };
    const fresh = handoff(writer.write(resized, 0)!);
    expect(fresh.location.epoch).toBeGreaterThan(stale.location.epoch);
    expect(reader.read(fresh).snapshot.entities.length).toBe(300);
    expect(() => reader.read(stale)).toThrow('Stale');
    expect(resolveSnapshotMode('shared', false, true)).toBe('transfer');
    expect(resolveSnapshotMode('shared', true, true)).toBe('shared');
    sim.dispose();
  });

  it('never returns an obsolete transferable lease to a new epoch', () => {
    const sim = createSim();
    const base = sim.getSnapshot();
    const writer = new CompactSnapshotWriter('transfer');
    const reader = new CompactSnapshotReader();
    const old = handoff(writer.write(base, 0)!);
    const fresh = handoff(writer.write({ ...base, runId: 'new-scene' }, 0)!);
    expect(returnBuffer(writer, old)).toBe(false);
    reader.read(fresh);
    expect(returnBuffer(writer, fresh)).toBe(true);
    sim.dispose();
  });

  it('shares exact immutable hot rows and subposes across transferable publications', () => {
    const sim = createSim();
    const base = sim.getSnapshot();
    const mob = base.entities.find(e => e.kind === 'mob')!;
    const generic = base.entities.find(e => e.kind === 'player')!;
    const plain: EntitySnapshot = { ...mob, hp: 100, statusIds: [], statusStacks: {}, cooldowns: {} };
    const actor: EntitySnapshot[] = [plain, { ...plain, id: 'moved' }, { ...plain, id: 'with-sidecar' },
      ...Array.from({ length: 45 }, (_, index) => ({ ...plain, id: `static-${index}` }))];
    const writer = new CompactSnapshotWriter('transfer');
    const control = new CompactSnapshotReader({ countHotObjects: true });
    const candidate = new CompactSnapshotReader({ policy: 'share-unchanged', countHotObjects: true });
    const read = (snapshot: FrameSnapshot, forceTopology = false) => {
      const state = handoff(writer.write(snapshot, snapshot.eventSequence, forceTopology)!);
      const fresh = control.read(state);
      const shared = candidate.read(state);
      expect(shared.snapshot).toStrictEqual(fresh.snapshot);
      expect(shared.dirtyRows).toBe(fresh.dirtyRows);
      writer.acknowledge(state.location.epoch, state.revision);
      expect(returnBuffer(writer, state)).toBe(true);
      return shared;
    };

    const first = read({ ...base, entities: [generic, ...actor] });
    expect(first.hotObjectAllocations).toEqual({ entities: 48, poses: 48, positions: 48, facings: 48 });
    const saved = structuredClone(first.snapshot);
    for (const entity of first.snapshot.entities) {
      Object.freeze(entity.pose.position);
      Object.freeze(entity.pose.facing);
      Object.freeze(entity.pose);
      Object.freeze(entity);
    }

    const nextPosition = { ...actor[1]!.pose.position, x: -0 };
    actor[1] = { ...actor[1]!, pose: { ...actor[1]!.pose, position: nextPosition } };
    actor[2] = { ...actor[2]!, statusIds: ['burn'], statusStacks: { burn: 2 }, cooldowns: { slash: 1 } };
    const second = read({ ...base, tick: 1, entities: [actor[0]!, generic, ...actor.slice(1)] });
    expect(second.snapshot.entities[0]).toBe(first.snapshot.entities[1]);
    expect(second.snapshot.entities[1]).not.toBe(first.snapshot.entities[0]);
    expect(second.snapshot.entities[2]).not.toBe(first.snapshot.entities[2]);
    expect(second.snapshot.entities[2]?.pose.facing).toBe(first.snapshot.entities[2]?.pose.facing);
    expect(Object.is(second.snapshot.entities[2]?.pose.position.x, -0)).toBe(true);
    expect(second.snapshot.entities[3]).not.toBe(first.snapshot.entities[3]);
    expect(second.snapshot.entities[3]?.pose).toBe(first.snapshot.entities[3]?.pose);
    expect(second.hotObjectAllocations).toEqual({ entities: 2, poses: 1, positions: 1, facings: 0 });

    const invalid = handoff(writer.write({ ...base, tick: 2, entities: [...actor, generic] }, base.eventSequence)!);
    invalid.extras.push([999, invalid.extras[0]![1]]);
    expect(() => candidate.read(invalid)).toThrow('count mismatch');
    expect(() => control.read(invalid)).toThrow('count mismatch');
    expect(returnBuffer(writer, invalid)).toBe(true);
    const third = read({ ...base, tick: 3, entities: [...actor, generic] });
    expect(third.snapshot.entities[0]).toBe(second.snapshot.entities[0]);
    expect(third.snapshot.entities[2]?.statusStacks).not.toBe(second.snapshot.entities[3]?.statusStacks);
    expect(first.snapshot).toStrictEqual(saved);

    const revised = read({ ...base, tick: 4, entities: [...actor, generic] }, true);
    expect(revised.fullResync).toBe(true);
    expect(revised.snapshot.entities[0]).not.toBe(third.snapshot.entities[0]);
    expect(revised.snapshot.entities[0]?.pose).not.toBe(third.snapshot.entities[0]?.pose);
    candidate.clearReuseCache();
    const cleared = read({ ...base, tick: 5, entities: [...actor, generic] });
    expect(cleared.snapshot.entities[0]).not.toBe(revised.snapshot.entities[0]);
    const reset = read({ ...base, runId: 'other', entities: [...actor, generic] });
    expect(reset.fullResync).toBe(true);
    expect(reset.snapshot.entities[0]?.pose).not.toBe(cleared.snapshot.entities[0]?.pose);
    const dense = read({ ...base, runId: 'other', tick: 1, entities: actor.map(entity => ({
      ...entity, pose: { ...entity.pose, position: { ...entity.pose.position, x: entity.pose.position.x + 1 } },
    })) });
    expect(dense.fullResync).toBe(false);
    expect(dense.hotObjectAllocations).toEqual({ entities: 48, poses: 48, positions: 48, facings: 48 });
    sim.dispose();
  });

  it('keeps fresh projection for SAB when the Transfer-only alias policy is requested', () => {
    const sim = createSim();
    const base = sim.getSnapshot();
    const writer = new CompactSnapshotWriter('shared');
    const reader = new CompactSnapshotReader({ policy: 'share-unchanged', countHotObjects: true });
    const first = handoff(writer.write(base, 0)!);
    const before = reader.read(first);
    writer.acknowledge(first.location.epoch, first.revision);
    const after = reader.read(handoff(writer.write(base, 0)!));
    const mob = base.entities.findIndex(entity => entity.kind === 'mob');
    expect(before.snapshot.entities[mob]).not.toBe(after.snapshot.entities[mob]);
    expect(before.hotObjectAllocations).toEqual(after.hotObjectAllocations);
    sim.dispose();
  });
});
