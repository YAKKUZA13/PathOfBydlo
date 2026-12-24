import { expect, it } from 'vitest';
import { CONTENT_CATALOG, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { defaultBuildFor, type Vec2 } from '@arpg/game-domain';
import { applyStagger } from '../src/combat';
import { makeSim } from './helpers';

function courtyard(phase: number, hero: Parameters<typeof defaultBuildFor>[1] = 'witch') {
  const sim = makeSim({
    dungeon: CRYPT_OF_ASHES_COURTYARD,
    seed: hero === 'ranger' ? 42 : 1337,
    build: defaultBuildFor(CONTENT_CATALOG, hero),
  });
  sim.debug.spawnBossNow();
  const boss = sim.debug.entity('boss')!,
    player = sim.debug.player();
  boss.hp = boss.maxHp * (phase === 1 ? 1 : phase === 2 ? 0.5 : 0.2);
  sim.debug.teleportPlayer(boss.x - 4, boss.z);
  return { sim, boss, player };
}

for (const phase of [1, 2, 3]) {
  it.each(['witch', 'knight', 'druid', 'ranger'] as const)(
    'walks through phase ' + phase + ' in the walled courtyard as %s',
    (hero) => {
      const { sim, boss, player } = courtyard(phase, hero);
      let exit: Vec2 | undefined,
        burst = -1;
      const hits: number[] = [];
      for (let t = 0; t < 241; t++) {
        let dir = { x: 0, z: 0 };
        if (exit && t >= 70 && t < 110) {
          const x = exit.x - player.x,
            z = exit.z - player.z,
            d = Math.hypot(x, z);
          if (d > 0.15) dir = { x: x / d, z: z / d };
        }
        if (burst >= 0 && t >= burst + 10) dir = { x: 0, z: 1 };
        sim.enqueue({ tick: t, actorId: player.id, kind: 'move', dir });
        const q = sim.step({ checksum: false });
        if (t === 60) {
          const action = q.snapshot.entities.find((e) => e.id === boss.id)!.action!;
          exit = action.shardExit;
          expect(exit).toBeDefined();
          expect(action.trajectories).toHaveLength(12);
          expect(action.activeStartTick).toBe(110);
          const rays = action.trajectories!;
          const a = rays[0]!.direction,
            b = rays[11]!.direction;
          expect(a.x * b.x + a.z * b.z).toBeCloseTo(0.5);
        }
        if (t === 110) expect(Math.hypot(player.x - exit!.x, player.z - exit!.z)).toBeLessThan(0.3);
        for (const e of q.events) {
          if (e.kind === 'DamageDealt' && e.targetId === player.id) hits.push(t);
          if (e.kind === 'TelegraphStarted' && e.sourceId === boss.id && e.walkOut) {
            burst = t;
            expect(e.endTick - t).toBe(70);
          }
        }
      }
      expect(burst).toBe(phase === 1 ? -1 : 154);
      expect(hits).toEqual([]);
      sim.dispose();
    },
  );
}

it.each([
  [0.719, true],
  [0.72, true],
  [0.721, false],
] as const)('tests the sum of projectile and player radii at %f', (offset, expected) => {
  const { sim, boss, player } = courtyard(1);
  for (let t = 0; t <= 60; t++) sim.step({ checksum: false });
  // The westbound edge is fixed before the player moves.
  sim.debug.teleportPlayer(boss.x - 4, boss.z + offset);
  let hit = false;
  for (let t = 61; t < 150; t++) {
    const q = sim.step({ checksum: false });
    if (q.events.some((e) => e.kind === 'DamageDealt' && e.targetId === player.id)) hit = true;
  }
  expect(hit).toBe(expected);
  sim.dispose();
});

it('chooses the opposite gap when the east wall would clip the hero', () => {
  const { sim, boss } = courtyard(3);
  sim.debug.teleportPlayer(boss.x + 6.45, 1.55);
  for (let t = 0; t <= 60; t++) sim.step({ checksum: false });
  const exit = boss.action!.shardExit!;
  expect(exit.x).toBeLessThan(30 - 0.42);
  expect(exit.z).toBeGreaterThan(1.55);
  sim.dispose();
});

it('alternates the gap after release', () => {
  const { sim, boss, player } = courtyard(3);
  player.immuneUntilTick = 2000;
  const sides: number[] = [];
  for (let t = 0; t < 1200 && sides.length < 2; t++) {
    sim.debug.teleportPlayer(boss.x - 4, boss.z);
    sim.step({ checksum: false });
    if (boss.action?.startTick === t && boss.action.shardExit) {
      sides.push(Math.sign(boss.action.shardExit.z - boss.z));
      expect(boss.boss!.shardSide).toBe(sides.at(-1));
    }
  }
  expect(sides).toEqual([1, -1]);
  sim.dispose();
});

it('does not rotate the opening on a cancelled windup', () => {
  const { sim, boss } = courtyard(3);
  for (let t = 0; t <= 60; t++) sim.step({ checksum: false });
  const exit = boss.action!.shardExit;
  expect(exit).toBeDefined();
  applyStagger(sim.debug.world(), boss, 9999);
  expect(boss.action).toBeNull();
  for (let t = 0; t < 200 && !boss.action; t++) sim.step({ checksum: false });
  expect(sim.debug.entity('boss')!.action?.shardExit).toEqual(exit);
  sim.dispose();
});
