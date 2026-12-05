import { describe, expect, it } from 'vitest';
import { HOLLOW_VESTIBULE } from '@arpg/game-content';
import { Simulation } from '../src/index';
import { makeSim } from './helpers';

describe('determinism', () => {
  it('handles a diagnostic rounding tie observed on opposite sides in Node and Chromium', () => {
    const sim = makeSim();
    try {
      const player = sim.debug.player();
      player.x = -2.6708493240077713;
      const first = sim.getStateHash();
      player.x = -2.6708501186169116;
      expect(sim.getStateHash()).toBe(first);
      expect(player.x).toBe(-2.6708501186169116);
      player.x = -2.671;
      expect(sim.getStateHash()).not.toBe(first);
    } finally {
      sim.dispose();
    }
  });

  it('runs 10,000 headless ticks with an identical state hash on replay', () => {
    const run = (): string => {
      const sim = makeSim({ dungeon: HOLLOW_VESTIBULE, seed: 99 });
      for (let i = 0; i < 10_000; i++) sim.step();
      const hash = sim.getStateHash();
      sim.dispose();
      return hash;
    };
    expect(run()).toBe(run());
  });

  it('replays a 2,000-tick command trace with identical checksums', () => {
    const run = (): string[] => {
      const sim = makeSim({ seed: 5150 });
      const hashes: string[] = [];
      for (let tick = 0; tick < 2000; tick++) {
        if (tick % 3 === 0) {
          sim.enqueue({
            kind: 'move',
            tick,
            actorId: 'player',
            dir: { x: Math.sin(tick / 40), z: Math.cos(tick / 55) },
          });
        }
        if (tick % 45 === 0) {
          sim.enqueue({
            kind: 'aim',
            tick,
            actorId: 'player',
            target: { kind: 'worldPoint', value: { x: -8 + (tick % 10), z: 3 } },
          });
          sim.enqueue({
            kind: 'action-start',
            tick,
            actorId: 'player',
            actionId: 'witch.basic_void_bolt',
          });
        }
        if (tick % 120 === 0) {
          sim.enqueue({ kind: 'dodge', tick, actorId: 'player', dir: { x: 1, z: 0 } });
        }
        sim.step();
        if (tick % 100 === 0) hashes.push(sim.getStateHash());
        if (sim.getSnapshot().outcome) break;
      }
      hashes.push(sim.getStateHash());
      sim.dispose();
      return hashes;
    };
    expect(run()).toEqual(run());
  });

  it('keeps a stable entity count over 10,000 idle ticks', () => {
    const sim = makeSim({ dungeon: HOLLOW_VESTIBULE, seed: 3 });
    const initial = sim.debug.entities().length;
    for (let i = 0; i < 10_000; i++) {
      sim.step();
      if (i % 1000 === 0) {
        expect(sim.debug.entities().length).toBe(initial);
      }
    }
    expect(sim.debug.entities().length).toBe(initial);
  });

  it('does not accumulate entities across 20 fresh worlds', () => {
    const counts: number[] = [];
    for (let i = 0; i < 20; i++) {
      const sim = makeSim({ seed: i });
      sim.debug.teleportPlayer(-11, 0);
      for (let tick = 0; tick < 120; tick++) sim.step();
      counts.push(sim.debug.entities().length);
      sim.dispose();
    }
    expect(new Set(counts).size).toBe(1);
    expect(counts[0]).toBeLessThan(30);
  });

  it('does not accumulate entities across three attempt resets', () => {
    const base = makeSim();
    const sim = new Simulation(base.setUp);
    const counts: number[] = [];
    for (let i = 0; i < 3; i++) {
      sim.debug.spawnMobsNow('wave-1');
      sim.debug.damagePlayer(100_000);
      sim.step();
      counts.push(
        sim.debug
          .entities()
          .filter((e) => e.kind === 'mob' || e.kind === 'projectile' || e.kind === 'summon').length,
      );
    }
    expect(counts[0]).toBe(0);
    expect(counts[1]).toBe(0);
    expect(sim.getSnapshot().outcome).toBe('defeat');
  });
});
