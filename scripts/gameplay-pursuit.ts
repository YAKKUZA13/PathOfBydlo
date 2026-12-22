import { CONTENT_CATALOG as catalog, EMBER_VAULT } from '@arpg/game-content';
import {
  defaultBuildFor,
  resolveBuild,
  hasLineOfSight,
  type CompiledObstacle,
} from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer, spawnMobEntity } from '@arpg/game-simulation';

function wall(id: string, x: number, z: number, width: number, depth: number): CompiledObstacle {
  return {
    id,
    placementId: id,
    prefabId: 'test-wall',
    x,
    z,
    width,
    depth,
    shape: 'box',
    radius: 0,
    height: 4,
    rotationY: 0,
    blocksNav: true,
    blocksLineOfSight: true,
    blocksProjectiles: true,
  };
}
const column = { ...wall('column', -3, 0, 2, 2), shape: 'circle' as const, radius: 1 };
const layouts = {
  corner: [wall('back', 1, 0, 1, 10), wall('side', 0, 1, 10, 1)],
  column: [column],
  corridor: [wall('north', 0, -1.3, 24, 1), wall('south', 0, 1.3, 24, 1)],
  sight: [wall('screen', -3, 0, 1, 5)],
  return: [],
};
const source = compileDungeon(EMBER_VAULT, catalog);
export function* pursuitTrials(tactics: 'control' | 'standard' = 'standard') {
  for (const [scene, obstacles] of Object.entries(layouts))
    for (const mobId of ['crypt-channeler', 'rime-sentry'])
      for (const classId of ['knight', 'druid'] as const) {
        const dungeon = { ...source, obstacles, encounters: [] };
        const build = resolveBuild(catalog, defaultBuildFor(catalog, classId));
        const sim = new Simulation({
          dungeon,
          build,
          runId: 'pursuit',
          seed: 42,
          catalog,
          rulesetVersion: catalog.combatRulesetVersion,
        });
        const world = sim.debug.world();
        const mob = spawnMobEntity(world, mobId, 'test', 0, 0);
        mob.ai!.nextDecisionTick = 0;
        const p = sim.debug.player();
        sim.debug.teleportPlayer(scene === 'return' ? -19 : -6, 0);
        if (scene === 'return') mob.x = 14;
        const bot = new ValidationPlayer(dungeon, build, tactics);
        let firstHit: number | null = null,
          firstReach: number | null = null,
          returnTick: number | null = null;
        let maxTravel = 0,
          blindShots = 0,
          shots = 0,
          movingWindupTicks = 0,
          side = 0,
          stuck = 0,
          maxStuck = 0;
        const attacks = new Set<string>();
        for (let tick = 0; tick < 600 && !mob.dead && !p.dead; tick++) {
          if (scene === 'return' && tick === 240) sim.debug.teleportPlayer(-6, 0);
          const visible = hasLineOfSight(mob, p, world.obstacles);
          const dist = Math.hypot(mob.x - p.x, mob.z - p.z);
          const shape = build.basicSkill.hit!.hitShape;
          if (visible && shape.kind === 'arcSector' && dist <= shape.radius + mob.radius)
            firstReach ??= tick;
          const x = p.x,
            z = p.z;
          const commands =
            scene === 'return' && tick < 240 ? [] : bot.commands(sim.getSnapshot(), tick);
          for (const c of commands) sim.enqueue(c);
          const step = sim.step({ checksum: false });
          bot.observe(step.events);
          const home = Math.hypot(mob.x, mob.z);
          if (scene === 'return' && home < 1) returnTick ??= tick;
          if (scene !== 'return' || tick >= 240) maxTravel = Math.max(maxTravel, home);
          side = Math.max(side, Math.abs(mob.z));
          if (
            !p.action &&
            commands.some((c) => c.kind === 'move' && Math.hypot(c.dir.x, c.dir.z) > 0.1) &&
            Math.hypot(p.x - x, p.z - z) < 0.001
          )
            stuck++;
          else stuck = 0;
          maxStuck = Math.max(maxStuck, stuck);
          for (const e of step.events) {
            if (e.kind === 'ActionStarted' && e.actorId === mob.id) {
              shots++;
              if (!visible) blindShots++;
            }
            if (
              e.kind === 'ActionStarted' &&
              e.actorId === p.id &&
              catalog.skills[e.actionId]?.hit?.hitShape.kind === 'arcSector'
            )
              attacks.add(e.actionInstanceId);
            if (
              e.kind === 'DamageDealt' &&
              e.targetId === mob.id &&
              attacks.has(e.actionInstanceId)
            )
              firstHit ??= tick;
          }
          if (
            mob.action &&
            !mob.action.activated &&
            Math.hypot(mob.moveIntent.x, mob.moveIntent.z) > 0
          )
            movingWindupTicks++;
          if (firstHit !== null) break;
        }
        yield {
          tactics,
          scene,
          mobId,
          classId,
          firstReach,
          firstHit,
          returnTick,
          maxTravel,
          side,
          shots,
          blindShots,
          movingWindupTicks,
          maxStuck,
        };
        sim.dispose();
      }
}
if (import.meta.main)
  for (const tactics of ['control', 'standard'] as const)
    for (const row of pursuitTrials(tactics)) console.log(JSON.stringify(row));
