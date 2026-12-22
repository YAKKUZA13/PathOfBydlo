import { describe, it, expect } from 'vitest';
import {
  TERRACE_REVISIONS,
  CAMPAIGN_DUNGEONS,
  CONTENT_CATALOG,
  TERRACES,
  storeyIndex,
  terraceAt,
  terraceHeight,
} from '@arpg/game-content';
import { defaultBuildFor, resolveBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '../src';

for (const { template, tiles, plan, floors } of TERRACES)
  describe(plan.id, () => {
    const dungeon = compileDungeon(
      TERRACE_REVISIONS.find((d) => d.templateId === template.id) ??
        CAMPAIGN_DUNGEONS.find((d) => d.templateId === template.id)!,
      CONTENT_CATALOG,
    );
    const build = resolveBuild(CONTENT_CATALOG, defaultBuildFor(CONTENT_CATALOG, 'witch'));
    const makeRun = () =>
      new Simulation({
        catalog: { ...CONTENT_CATALOG, dodgeTravelProfile: 'roll' },
        build,
        dungeon,
        seed: 42,
        runId: 'terraces',
        rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
      });
    it('retains the original pair and geometry in the first publication', () => {
      const original = CAMPAIGN_DUNGEONS.find((d) => d.templateId === template.id)!;
      const legacy = compileDungeon(original, CONTENT_CATALOG);
      expect(legacy.obstacles).toEqual(dungeon.obstacles);
      expect(legacy.exploration).toEqual(dungeon.exploration);
      expect(legacy.encounters.find((e) => e.encounterId === 'hall')?.batches).toBeUndefined();
      expect(legacy.encounters.map((e) => e.count)).toEqual(dungeon.encounters.map((e) => e.count));
    });
    it('partitions the map into solid floor and blocked void with continuous bridge heights', () => {
      const { minX, maxX, minZ, maxZ } = template.bounds;
      let gaps = 0;
      for (let x = minX + 0.25; x < maxX; x += 0.5)
        for (let z = minZ + 0.25; z < maxZ; z += 0.5) {
          const blocked = template.fixedWalls.some(
            (w) =>
              w.blocksNav && Math.abs(w.x - x) < w.width / 2 && Math.abs(w.z - z) < w.depth / 2,
          );
          if (Boolean(terraceAt(tiles, x, z)) === blocked) gaps++;
        }
      expect(gaps).toBe(0);
      for (const bridge of tiles.filter((t) => t.kind === 'passage'))
        for (const sign of [-1, 1]) {
          const x = bridge.x + (bridge.axis === 'x' ? (sign * bridge.width) / 2 : 0);
          const z = bridge.z + (bridge.axis === 'z' ? (sign * bridge.depth) / 2 : 0);
          const landing = terraceAt(
            tiles.filter((t) => t.kind !== 'passage'),
            x,
            z,
          )!;
          expect(terraceHeight(bridge, x, z)).toBeCloseTo(landing.from);
        }
    });
    it('switches floors on every stair in both directions, with one continuous walking surface', () => {
      for (const stair of tiles.filter((t) => t.from !== t.to)) {
        const high = storeyIndex(tiles, stair.x, stair.z + stair.depth / 2)!;
        const low = storeyIndex(tiles, stair.x, stair.z - stair.depth / 2)!;
        expect(low).toBe(high + 1);
        expect(floors.filter((f) => f.tiles.includes(stair)).map((f) => f.index)).toEqual([
          high,
          low,
        ]);
        for (const sign of [-1, 1]) {
          const sequence = new Set<number | undefined>();
          for (let k = 0; k <= 40; k++) {
            const z = stair.z + sign * stair.depth * (0.5 - k / 40);
            sequence.add(storeyIndex(tiles, stair.x, z));
          }
          expect([...sequence]).toEqual(sign === 1 ? [high, low] : [low, high]);
        }
      }
      for (const room of tiles.filter((t) => t.kind !== 'passage')) {
        expect(floors.filter((f) => f.tiles.includes(room))).toHaveLength(1);
      }
    });
    if (plan.id === 'magma-spillway')
      it.each(['east', 'west'])(
        'walks the %s branch to the boss with optional mana only on the detour',
        (branch) => {
          const sim = makeRun();
          try {
            const p = sim.debug.player();
            expect(
              sim.debug
                .entities()
                .filter((e) => e.encounterId === 'hall' && e.kind === 'mob')
                .map((e) => e.archetypeId)
                .sort(),
            ).toEqual(['ash-stalker', 'crypt-channeler']);
            // Isolate movement and rewards from the full combat test below.
            for (const e of sim.debug.entities()) if (e.kind === 'mob') e.ai = null;
            const route = [
              'sluice',
              ...(branch === 'east' ? ['east'] : ['chapel', 'west', 'shrine']),
              'hall',
              'shaft',
              'landing',
              'vault',
              'westHall',
              'watch',
              'gate',
              'arena',
            ];
            for (const room of route) {
              const [x, z] = plan.rooms[room]!;
              let reached = false;
              for (let i = 0; i < 550; i++) {
                const dx = x - p.x,
                  dz = z - p.z,
                  d = Math.hypot(dx, dz);
                if (d < 0.45) {
                  reached = true;
                  break;
                }
                if (d < 4) {
                  for (const e of sim.debug.entities())
                    if (e.kind === 'mob' && !e.dead && e.encounterId === room) {
                      if (room === 'shrine') sim.debug.setPlayerResource(0, 0);
                      sim.debug.kill(e.id);
                    }
                }
                sim.enqueue({
                  kind: 'move',
                  dir: { x: dx / d, z: dz / d },
                  actorId: 'player',
                  tick: sim.currentTick,
                });
                const step = sim.step({ checksum: false });
                if (
                  step.events.some(
                    (e) => e.kind === 'EncounterCleared' && e.encounterId === 'shrine',
                  )
                ) {
                  expect(p.mana).toBeGreaterThanOrEqual(p.maxMana * 0.1);
                  expect(p.mana).toBeLessThan(p.maxMana * 0.1 + 1);
                  expect(step.snapshot.runBonuses).toEqual(['sluice']);
                }
              }
              expect(reached, room).toBe(true);
            }
            expect(sim.getSnapshot().bossHp).toBeGreaterThan(0);
            expect(sim.getSnapshot().runBonuses).toEqual(['sluice', 'hall', 'watch']);
            expect(sim.debug.world().encounterRuntimes.get('shrine')?.status).toBe(
              branch === 'west' ? 'cleared' : 'active',
            );
          } finally {
            sim.dispose();
          }
        },
      );
    it('keeps actors on the route and admits the player through the gate after the required groups', () => {
      const sim = makeRun(),
        bot = new ValidationPlayer(dungeon, build);
      const cleared = new Set<string>();
      let opened = false,
        boss = false;
      const elevations = new Set<number>();
      for (let i = 0; i < 12000 && !sim.getSnapshot().outcome; i++) {
        const snap = sim.getSnapshot();
        const { x, z } = snap.entities.find((e) => e.kind === 'player')!.pose.position;
        const floor = terraceAt(tiles, x, z);
        if (!floor) throw Error('Left floor at tick ' + i);
        elevations.add(terraceHeight(floor, x, z));
        if (snap.exploration!.requiredGroupsRemaining > 0) {
          if (
            !snap.exploration!.arenaGateClosed ||
            floor.kind === 'chamber' ||
            (Math.abs(z - template.arenaGates[0]!.z) <= template.arenaGates[0]!.depth / 2 &&
              x > template.arenaGates[0]!.x &&
              x < template.arenas[0]!.x)
          )
            throw Error('Early arena access at tick ' + i);
        } else if (!snap.exploration!.arenaGateClosed) opened = true;
        for (const command of bot.commands(snap, sim.currentTick)) sim.enqueue(command);
        const { events } = sim.step({ checksum: false });
        for (const e of events) {
          if (e.kind === 'EncounterCleared') cleared.add(e.encounterId);
          if (e.kind === 'EncounterStarted' && e.encounterId === 'boss') boss = true;
        }
        bot.observe(events);
      }
      expect(opened && boss).toBe(true);
      for (const e of dungeon.encounters.filter((e) => !e.optional))
        expect(cleared.has(e.encounterId)).toBe(true);
      for (const floor of floors) expect(elevations.has(floor.base)).toBe(true);
      expect(sim.getResult()?.outcome).toBe('victory');
      sim.dispose();
    }, 20000);
  });
