import { CONTENT_CATALOG } from '@arpg/game-content';
import { generateExpedition, EXPEDITION_THEMES } from '@arpg/game-dungeon';
import {
  defaultBuildFor,
  DODGE_RULES,
  NavGrid,
  PLAYER_RADIUS,
  resolveBuild,
} from '@arpg/game-domain';
import { describe, expect, it } from 'vitest';
import { Simulation, ValidationPlayer } from '../src';
import { compiledToObstacle } from '../src/world';

function startExpedition(seed: number) {
  const { dungeon, catalog } = generateExpedition(seed, CONTENT_CATALOG, 'grove');
  const sim = new Simulation({
    runId: 'expedition-test',
    seed,
    dungeon,
    catalog,
    build: resolveBuild(catalog, defaultBuildFor(catalog, 'witch')),
    rulesetVersion: catalog.combatRulesetVersion,
  });
  return { sim, dungeon };
}

describe('procedural expeditions', () => {
  it('makes reproducible reachable maps with different rooms, themes and enemy sets', () => {
    const first = generateExpedition(123, CONTENT_CATALOG, 'glacier').dungeon;
    expect(generateExpedition(123, CONTENT_CATALOG, 'glacier').dungeon).toEqual(first);
    expect(
      generateExpedition(178, CONTENT_CATALOG, 'glacier').dungeon.expedition?.floor,
    ).not.toEqual(first.expedition?.floor);
    for (const theme of ['glacier', 'furnace', 'grove'] as const) {
      const { dungeon } = generateExpedition(663118744, CONTENT_CATALOG, theme);
      expect(dungeon.expedition?.rooms.length).toBeGreaterThanOrEqual(6);
      expect(dungeon.boss.archetypeId).toBe(EXPEDITION_THEMES[theme].boss);
      expect(new Set(dungeon.encounters.map((room) => room.mobId)).size).toBe(3);
    }
  });

  it('starts fights on the chosen branch and completes only after the unlocked exit', () => {
    const { sim, dungeon } = startExpedition(29);
    try {
      const later = dungeon.encounters[1]!;
      sim.debug.teleportPlayer(later.spawnZone.x, later.spawnZone.z);
      sim.step();
      expect(sim.debug.world().encounterRuntimes.get(later.encounterId)?.status).toBe('active');
      expect(sim.getSnapshot().expedition?.activeRooms).toEqual([later.spawnZoneId]);
      for (const m of sim.debug.entities()) if (m.kind === 'mob') sim.debug.kill(m.id);
      sim.step();
      for (const room of dungeon.encounters.filter((r) => r !== later)) {
        sim.debug.teleportPlayer(room.spawnZone.x, room.spawnZone.z);
        sim.step();
        expect(sim.debug.world().encounterRuntimes.get(room.encounterId)?.status).toBe('active');
        for (const entity of sim.debug.entities())
          if (entity.kind === 'mob') sim.debug.kill(entity.id);
        sim.step();
      }
      const arena = dungeon.arenas[0]!;
      sim.debug.teleportPlayer(arena.x, arena.z);
      sim.step();
      expect(sim.getSnapshot().entities.some((entity) => entity.kind === 'boss')).toBe(true);
      sim.debug.kill('boss');
      sim.step();
      expect(sim.getSnapshot().outcome).toBeNull();
      expect(sim.getSnapshot().expedition?.exitUnlocked).toBe(true);
      sim.debug.teleportPlayer(dungeon.exit.x, dungeon.exit.z);
      const step = sim.step();
      expect(step.snapshot.outcome).toBe('victory');
      expect(step.events.some((event) => event.kind === 'RunCompleted')).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it('keeps the marked side passage, landmark halls, boss and exit reachable with player clearance', () => {
    for (const theme of ['glacier', 'furnace', 'grove'] as const) {
      for (const seed of [...Array.from({ length: 30 }, (_, i) => i), 123, 663118744]) {
        const { dungeon, catalog } = generateExpedition(seed, CONTENT_CATALOG, theme);
        const layout = dungeon.expedition!;
        const outside = (x: number, z: number) =>
          !layout.floor.some(
            (strip) =>
              Math.abs(x - strip.x) < strip.width / 2 && Math.abs(z - strip.z) < strip.depth / 2,
          );
        const nav = NavGrid.build(
          dungeon.bounds,
          0.4,
          dungeon.obstacles.map(compiledToObstacle),
          PLAYER_RADIUS,
          outside,
        );
        const reachable = nav.reachableFrom(dungeon.spawn.x, dungeon.spawn.z);
        const points = [dungeon.exit, ...dungeon.arenas, ...layout.rooms, ...layout.alternate];
        for (const point of points) {
          const cell = nav.worldToCell(point.x, point.z);
          expect(
            nav.isBlockedCell(cell.col, cell.row),
            `${theme}/${seed} ${point.x},${point.z}`,
          ).toBe(false);
          expect(reachable[cell.row * nav.cols + cell.col]).toBe(1);
        }
        // The grid verifies physical reachability. Probe room triggers separately
        // so a combat loss cannot be mistaken for a locked branch.
        for (const order of [dungeon.encounters, [...dungeon.encounters].reverse()]) {
          const sim = new Simulation({
            runId: 'branches',
            seed,
            dungeon,
            catalog,
            build: resolveBuild(catalog, defaultBuildFor(catalog, 'knight')),
            rulesetVersion: catalog.combatRulesetVersion,
          });
          try {
            sim.debug.teleportPlayer(dungeon.exit.x, dungeon.exit.z);
            expect(sim.step().snapshot.outcome).toBeNull();
            for (const room of order) {
              sim.debug.teleportPlayer(room.spawnZone.x, room.spawnZone.z);
              const { snapshot } = sim.step({ checksum: false });
              expect(snapshot.expedition?.activeRooms, theme + '/' + seed).toEqual([
                room.spawnZoneId,
              ]);
              expect(snapshot.expedition?.exitUnlocked).toBe(false);
              for (const e of snapshot.entities) if (e.kind === 'mob') sim.debug.kill(e.id);
              expect(
                sim.step({ checksum: false }).snapshot.expedition?.roomsRemaining,
              ).not.toContain(room.spawnZoneId);
            }
            const arena = dungeon.arenas[0]!;
            sim.debug.teleportPlayer(arena.x, arena.z);
            expect(sim.step().snapshot.bossHp).toBeGreaterThan(0);
            sim.debug.kill('boss');
            expect(sim.step().snapshot.expedition?.exitUnlocked).toBe(true);
            sim.debug.teleportPlayer(dungeon.exit.x, dungeon.exit.z);
            expect(sim.step().snapshot.outcome).toBe('victory');
          } finally {
            sim.dispose();
          }
        }
        expect(layout.rooms.some((room) => room.kind === 'combat' && room.landmark)).toBe(true);
      }
    }
  }, 60000);

  it('allows a second branch to activate before the first group dies', () => {
    const { sim, dungeon } = startExpedition(0);
    try {
      const rooms = dungeon.encounters.slice(-2).reverse();
      for (const { spawnZone } of rooms) {
        sim.debug.teleportPlayer(spawnZone.x, spawnZone.z);
        sim.step();
      }
      expect(sim.getSnapshot().expedition?.activeRooms).toEqual(
        rooms.map((r) => r.spawnZoneId).reverse(),
      );
      expect(sim.getSnapshot().entities.filter((e) => e.kind === 'mob')).toHaveLength(
        rooms.reduce((n, r) => n + r.count, 0),
      );
    } finally {
      sim.dispose();
    }
  });

  it('walks through the narrow furnace entrance instead of oscillating at the corner', () => {
    const { dungeon, catalog } = generateExpedition(1, CONTENT_CATALOG, 'furnace');
    const build = resolveBuild(catalog, defaultBuildFor(catalog, 'knight'));
    const sim = new Simulation({
      runId: 'branch',
      seed: 1,
      dungeon,
      catalog,
      build,
      rulesetVersion: catalog.combatRulesetVersion,
    });
    const bot = new ValidationPlayer(dungeon, build);
    try {
      let snapshot = sim.getSnapshot();
      for (let tick = 0; tick < 900 && !snapshot.expedition?.activeRooms?.length; tick++) {
        for (const command of bot.commands(snapshot, tick)) sim.enqueue(command);
        const step = sim.step({ checksum: false });
        bot.observe(step.events);
        snapshot = step.snapshot;
      }
      expect(snapshot.expedition?.activeRooms).toContain(dungeon.encounters[0]!.spawnZoneId);
    } finally {
      sim.dispose();
    }
  });

  it('distributes the roll displacement across the tumble and keeps its total distance', () => {
    const { sim } = startExpedition(29);
    try {
      const start = sim.debug.player().x;
      sim.enqueue({ kind: 'dodge', tick: sim.currentTick, actorId: 'player', dir: { x: 1, z: 0 } });
      sim.step();
      expect(sim.debug.player().x - start).toBeLessThan(0.05);
      for (let i = 1; i < 14; i++) sim.step();
      expect(sim.debug.player().x - start).toBeCloseTo(DODGE_RULES.distance / 2, 2);
      for (let i = 14; i < DODGE_RULES.durationTicks + 1; i++) sim.step();
      expect(sim.debug.player().x - start).toBeCloseTo(DODGE_RULES.distance, 2);
      expect(
        sim.getSnapshot().entities.find((entity) => entity.kind === 'player')?.locomotion,
      ).toBe('idle');
    } finally {
      sim.dispose();
    }
  });
});
