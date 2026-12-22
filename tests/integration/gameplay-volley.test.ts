import { describe, expect, it } from 'vitest';
import { volleyTrial } from '../../scripts/gameplay-volley';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { spawnMobEntity } from '../../packages/game-simulation/src/state';
import { cancelAction } from '../../packages/game-simulation/src/combat';
import { VOLLEY_GAP_TICKS } from '../../packages/game-simulation/src/ai';

function setup(second = 'crypt-channeler') {
  const sim = makeSim(),
    w = sim.debug.world();
  w.obstacles = [];
  Object.assign(sim.debug.player(), { x: 0, z: 0 });
  const a = spawnMobEntity(w, 'crypt-channeler', 'test', 7, 0);
  const b = spawnMobEntity(w, second, 'test', 5, 5);
  a.ai!.nextDecisionTick = b.ai!.nextDecisionTick = 0;
  return { sim, w, a, b };
}

describe('ranged attack spacing', () => {
  it.each(['cancel', 'death', 'lost sight'])(
    'releases the pending shot immediately on %s',
    (reason) => {
      const { sim, w, a, b } = setup();
      sim.step();
      expect(a.action).toBeTruthy();
      expect(b.ai!.post!.waitingSince).toBe(0);
      if (reason === 'cancel') cancelAction(w, a, 'test');
      else if (reason === 'death') sim.debug.kill(a.id);
      else
        w.obstacles.push({
          id: 'wall',
          kind: 'box',
          minX: 2,
          maxX: 3,
          minZ: -0.4,
          maxZ: 0.4,
          height: 4,
          broken: false,
          blocksLineOfSight: true,
          blocksProjectiles: true,
          blocksNav: true,
          destructible: false,
        });
      sim.step();
      expect(b.action?.startTick).toBe(1);
      expect(b.ai!.post!.waitingSince).toBeUndefined();
      expect(w.lastVolleyTick).toBeUndefined();
      sim.dispose();
    },
  );
  it('spaces actual launches with different windups and lets melee attack', () => {
    const { sim, w, a, b } = setup('rime-sentry');
    const melee = spawnMobEntity(w, 'ash-stalker', 'test', 0, 1.4);
    melee.ai!.nextDecisionTick = 0;
    sim.step();
    expect(melee.action).toBeTruthy();
    const launch = a.action!.activeStartTick;
    while (sim.currentTick <= launch + VOLLEY_GAP_TICKS && !b.action) sim.step();
    expect(b.action!.activeStartTick - launch).toBe(VOLLEY_GAP_TICKS);
    sim.dispose();
  });
  it.each([42, 1337])('gives all four a turn and leaves a walking route on seed %i', (seed) => {
    for (const split of [false, true]) {
      const escape = { x: 0, z: 1 };
      const route = volleyTrial(undefined, split, escape, seed);
      expect(route).toEqual(volleyTrial(undefined, split, escape, seed));
      expect(route.hits).toEqual([]);
      expect(Object.values(route.spawns)).toEqual(split ? [30, 30, 120, 120] : [30, 30, 30, 30]);
      for (const row of [route, volleyTrial(undefined, split, undefined, seed)]) {
        expect(row.peak).toBe(1);
        expect(row.death).toBeNull();
        expect(row.moving).toBeGreaterThan(0);
        expect(new Set(row.shots.map((e) => e.id))).toEqual(new Set(Object.keys(row.spawns)));
        row.shots
          .slice(1)
          .forEach((shot, i) =>
            expect(shot.tick - row.shots[i]!.tick).toBeGreaterThanOrEqual(VOLLEY_GAP_TICKS),
          );
      }
    }
  });
});
