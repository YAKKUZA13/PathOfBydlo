import { describe, it, expect } from 'vitest';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { hashData, NavGrid } from '@arpg/game-domain';
import { Simulation, positionBlocked, spawnEncounter } from '@arpg/game-simulation';
import { waveGuide } from '../../packages/game-client/src/presentation/wave-hint';
import { baselineCases } from '../../scripts/gameplay-baseline';

const maps = [...baselineCases()].filter(
  (c) => c.seed === 42 && c.classId === 'witch' && !c.dungeon.exploration && !c.dungeon.expedition,
);
function create(c: (typeof maps)[number]) {
  return new Simulation({ ...c, catalog, rulesetVersion: catalog.combatRulesetVersion });
}

describe('wave placement and retry', () => {
  it('uses indices 0,1,2,3 even when the same batch is split at the cap', () => {
    expect(maps).toHaveLength(6);
    const c = maps.find((c) => c.dungeonId === 'ember-vault')!;
    const { spawnZone: z, encounterId: id } = c.dungeon.encounters[0]!;

    for (const split of [false, true]) {
      const run = create(c),
        world = run.debug.world();
      if (split) {
        const blocker = world.dungeon.maxAliveMobs;
        world.dungeon = { ...world.dungeon, maxAliveMobs: 2 };
        spawnEncounter(world, id);
        expect(world.encounterRuntimes.get(id)?.toSpawn).toBe(2);
        world.dungeon = { ...world.dungeon, maxAliveMobs: blocker };
      }
      spawnEncounter(world, id);
      const mobs = run.debug.entities().filter((e) => e.kind === 'mob');
      expect(mobs).toHaveLength(4);
      for (const [i, mob] of mobs.entries()) {
        const jitter = (parseInt(hashData(`${id}:${i}`).slice(0, 4), 16) % 100) / 100;
        const angle = (i * Math.PI) / 2 + jitter * 0.6;
        const dist = z.radius * Math.min(0.92, 0.3 + ((i * 7) % 10) / 14);
        expect(mob.x).toBeCloseTo(z.x + Math.cos(angle) * dist);
        expect(mob.z).toBeCloseTo(z.z + Math.sin(angle) * dist);
      }
      run.dispose();
    }
  });

  it('keeps a fully occupied slot pending until space is available', () => {
    const sim = create(maps.find((c) => c.dungeonId === 'ember-vault')!);
    const world = sim.debug.world();
    const group = world.encounterRuntimes.get('wave-1')!;
    const radius = group.zoneRadius;
    group.zoneRadius = 0;
    sim.debug.teleportPlayer(group.zoneX, group.zoneZ);
    spawnEncounter(world, group.encounterId);
    expect(group).toMatchObject({ toSpawn: 4, alive: 0 });
    group.zoneRadius = radius;
    spawnEncounter(world, group.encounterId);
    expect(group).toMatchObject({ toSpawn: 0, alive: 4 });
    sim.dispose();
  });

  for (const c of maps)
    it(c.dungeonId + ' keeps spawns clear and points back to wave two', () => {
      const sim = create(c);
      const world = sim.debug.world();
      const guide = waveGuide(c.dungeon);
      const player = sim.debug.player();
      const hint = () => guide(sim.getSnapshot(), -Math.PI / 4, 0.94);
      const groups = c.dungeon.encounters;
      for (const [i, g] of groups.entries()) {
        const zone = g.spawnZone;
        sim.debug.teleportPlayer(zone.x, zone.z);
        sim.step();
        const mobs = sim.debug.entities().filter((e) => e.kind === 'mob' && !e.dead && !e.removed);
        expect(mobs).toHaveLength(g.count);
        for (const [j, m] of mobs.entries()) {
          expect(positionBlocked(world, m.x, m.z, m.radius)).toBe(false);
          for (const other of [player, ...mobs.slice(0, j)])
            expect(Math.hypot(m.x - other.x, m.z - other.z)).toBeGreaterThanOrEqual(
              m.radius + other.radius,
            );
        }
        if (i === 1) {
          sim.debug.damagePlayer(100000);
          sim.step();
          const checkpoint = sim.debug.checkpoint();
          const first = groups[0]!.spawnZone;
          expect(Math.hypot(player.x - first.x, player.z - first.z)).toBeLessThanOrEqual(
            first.radius,
          );
          expect(player.x).toBe(checkpoint.x);
          expect(player.z).toBe(checkpoint.z);
          expect(positionBlocked(world, player.x, player.z, player.radius)).toBe(false);
          expect(world.gateObstacle).toBeNull();
          expect(Math.hypot(player.x - world.arena.x, player.z - world.arena.z)).toBeGreaterThan(
            world.arena.radius + player.radius,
          );
          expect(world.bossSpawned).toBe(false);
          expect(world.encounterRuntimes.get(g.encounterId)?.status).toBe('pending');
          expect(hint()).toMatch(/^[→↘↓↙←↖↑↗] Волна 2/);
          const nav = NavGrid.build(world.bounds, 0.75, world.obstacles, player.radius + 0.08);
          const route = nav.pathBetween(checkpoint, zone);
          expect(route.length).toBeGreaterThan(0);
          // Walk in the displayed screen direction, sampling the hint every
          // six ticks. Unproject using the default camera pitch and yaw.
          for (
            let n = 0;
            n < 600 && world.encounterRuntimes.get(g.encounterId)?.status === 'pending';
            n++
          ) {
            if (n % 6 === 0) {
              const index = '→↘↓↙←↖↑↗'.indexOf(hint()?.[0] ?? '?');
              expect(index).toBeGreaterThanOrEqual(0);
              const angle = (index * Math.PI) / 4;
              const right = Math.cos(angle),
                down = Math.sin(angle) / Math.cos(0.94);
              sim.enqueue({
                kind: 'move',
                actorId: 'player',
                tick: sim.currentTick,
                dir: { x: (right + down) / Math.SQRT2, z: (right - down) / Math.SQRT2 },
              });
            }
            sim.step({ checksum: false });
          }
          expect(world.encounterRuntimes.get(g.encounterId)?.status).toBe('active');
          sim.enqueue({
            kind: 'move',
            actorId: 'player',
            tick: sim.currentTick,
            dir: { x: 0, z: 0 },
          });
        }
        for (const m of sim.debug.entities()) if (m.kind === 'mob') sim.debug.kill(m.id);
        sim.step();
        expect(world.encounterRuntimes.get(g.encounterId)?.status).toBe('cleared');
      }
      expect(hint()).toBeUndefined();
      sim.dispose();
    });
});
