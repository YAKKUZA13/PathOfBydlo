import { describe, expect, it } from 'vitest';
import { makeSim, stepFor } from './helpers';

describe('simulation bootstrap', () => {
  it('creates a world with player, encounters and destructibles but no boss', () => {
    const sim = makeSim();
    const snapshot = sim.getSnapshot();
    expect(snapshot.tick).toBe(0);
    const player = snapshot.entities.find((e) => e.kind === 'player');
    expect(player).toBeDefined();
    expect(player!.hp).toBe(player!.maxHp);
    // Player, hazard source, destructible(s)
    expect(snapshot.entities.some((e) => e.kind === 'destructible')).toBe(true);
    expect(snapshot.entities.some((e) => e.kind === 'boss')).toBe(false);
    expect(snapshot.attemptsRemaining).toBe(3);
  });

  it('runs 300 idle ticks without throwing', () => {
    const sim = makeSim();
    stepFor(sim, 300);
    expect(sim.getSnapshot().tick).toBeGreaterThanOrEqual(299);
  });

  it('is deterministic for identical seeds and commands', () => {
    const run = (): string => {
      const sim = makeSim({ seed: 123 });
      for (let tick = 0; tick < 240; tick++) {
        sim.enqueue({
          kind: 'move',
          tick,
          actorId: 'player',
          dir: { x: Math.sin(tick / 20), z: Math.cos(tick / 30) },
        });
        if (tick % 20 === 0) {
          sim.enqueue({
            kind: 'action-start',
            tick,
            actorId: 'player',
            actionId: 'witch.basic_void_bolt',
          });
        }
        if (tick % 37 === 0) {
          sim.enqueue({
            kind: 'aim',
            tick,
            actorId: 'player',
            target: { kind: 'worldPoint', value: { x: -6, z: 2 } },
          });
        }
        sim.step();
      }
      return sim.step().stateHash;
    };
    expect(run()).toBe(run());
  });

  it('rejects fake aim (NaN / outside bounds) deterministically', () => {
    const sim = makeSim();
    sim.enqueue({
      kind: 'aim',
      tick: 0,
      actorId: 'player',
      target: { kind: 'worldPoint', value: { x: Number.NaN, z: 4 } },
    });
    sim.enqueue({
      kind: 'aim',
      tick: 0,
      actorId: 'player',
      target: { kind: 'worldPoint', value: { x: 9999, z: -9999 } },
    });
    sim.step();
    const aim = sim.getSnapshot().entities.find((e) => e.kind === 'player')!.aim;
    expect(aim).toBeDefined();
    if (aim?.kind === 'worldPoint') {
      expect(aim.value.x).toBeLessThanOrEqual(22);
      expect(aim.value.z).toBeGreaterThanOrEqual(-16);
    }
  });

  it('clamps oversized move intents', () => {
    const sim = makeSim();
    sim.enqueue({ kind: 'move', tick: 0, actorId: 'player', dir: { x: 100, z: 100 } });
    sim.step();
    const player = sim.debug.player();
    expect(Math.hypot(player.moveIntent.x, player.moveIntent.z)).toBeLessThanOrEqual(1.0001);
  });
});
