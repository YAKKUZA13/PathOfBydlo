import { CONTENT_CATALOG as catalog, EMBER_VAULT } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import {
  Simulation,
  ValidationPlayer,
  spawnMobEntity,
  startAction,
  tryStartParry,
} from '@arpg/game-simulation';
import { baselineCases } from './gameplay-baseline';
const build = resolveBuild(catalog, defaultBuildFor(catalog, 'knight'));
const dungeon = { ...compileDungeon(EMBER_VAULT, catalog), obstacles: [], encounters: [] };
export function knightArena(seed = 42) {
  const sim = new Simulation({
    runId: 'knight',
    build,
    catalog,
    dungeon,
    seed,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  sim.debug.teleportPlayer(0, 0);
  const world = sim.debug.world(),
    player = sim.debug.player();
  player.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  return { sim, world, player };
}
export function chase(mobId: string, distance: number) {
  const { sim, world, player } = knightArena();
  const enemy = spawnMobEntity(world, mobId, 'test', distance, 0);
  enemy.ai!.nextDecisionTick = 0;
  startAction(world, player, 'knight.cleave');
  let damage = 0;
  for (let i = 0; i <= 16; i++) {
    for (const e of sim.step().events)
      if (e.kind === 'DamageDealt' && e.targetId === enemy.id) damage += e.amount;
  }
  sim.dispose();
  return { mobId, distance, x: player.x, targetX: enemy.x, damage };
}
// One claw hits on tick 16. A second stalker starts a claw on 24 and
// threatens contact on 40. Both trials issue Verdict on the same tick.
export function verdictTrial(parry: boolean) {
  const { sim, world, player } = knightArena(42);
  const first = spawnMobEntity(world, 'ash-stalker', 'test', 2, -0.65);
  const second = spawnMobEntity(world, 'ash-stalker', 'test', 2, 0.65);
  for (const m of [first, second]) {
    m.ai!.nextDecisionTick = 999;
    m.aim = { kind: 'worldPoint', value: { x: 0, z: 0 } };
  }
  let contact = -1,
    damage = 0,
    incoming = 0,
    interrupted = false,
    answer = false;
  for (let tick = 0; tick <= 72; tick++) {
    if (tick === 0 && parry) startAction(world, first, 'mob.ash_stalker_claw');
    if (tick === 13 && parry) tryStartParry(world, player);
    if (tick === 23) {
      if (!startAction(world, player, 'knight.verdict')) throw Error('Verdict rejected');
      answer = !!player.action?.counter;
    }
    if (tick === 24 && !startAction(world, second, 'mob.ash_stalker_claw'))
      throw Error('Second claw rejected');
    for (const e of sim.step().events) {
      if (e.kind === 'ActionActivated' && e.actorId === player.id) contact = tick;
      if (e.kind === 'DamageDealt' && e.targetId === second.id) damage += e.amount;
      if (e.kind === 'DamageDealt' && e.targetId === player.id) incoming += e.amount;
      if (e.kind === 'ActionCancelled' && e.actorId === second.id) interrupted = true;
    }
  }
  const result = {
    parry,
    answer,
    contact,
    damage,
    incoming,
    interrupted,
    parries: sim.getTelemetry().parrySuccess,
  };
  sim.dispose();
  return result;
}
if (import.meta.main) {
  for (const parry of [false, true]) console.log(JSON.stringify(verdictTrial(parry)));
  for (const mob of ['rime-sentry', 'crypt-channeler'])
    for (const d of [3, 3.5, 4, 4.5, 5]) console.log(JSON.stringify(chase(mob, d)));
  if (process.argv.includes('--boss'))
    for (const row of baselineCases()) {
      if (row.classId !== 'knight') continue;
      const sim = new Simulation({ ...row, catalog, rulesetVersion: catalog.combatRulesetVersion });
      const bot = new ValidationPlayer(row.dungeon, build);
      let snap = sim.getSnapshot(),
        firstBossTick = null;
      while (!snap.outcome && sim.currentTick < 18000) {
        for (const command of bot.commands(snap, sim.currentTick)) {
          if (command.kind === 'parry') throw Error('Unexpected parry');
          sim.enqueue(command);
        }
        const step = sim.step({ checksum: false });
        bot.observe(step.events);
        snap = step.snapshot;
        if (snap.entities.some((e) => e.kind === 'boss')) firstBossTick ??= snap.tick;
      }
      const r = {
        dungeonId: row.dungeonId,
        outcome: snap.outcome ?? 'timeout',
        firstBossTick,
        ticks: sim.currentTick,
        telemetry: sim.getTelemetry(),
        stateHash: sim.getStateHash(),
      };
      sim.dispose();
      console.log(
        JSON.stringify({
          map: r.dungeonId,
          seed: row.seed,
          outcome: r.outcome,
          boss: r.firstBossTick,
          ticks: r.ticks,
          parries: r.telemetry.parrySuccess,
          stateHash: r.stateHash,
          hp: snap.entities.find((e) => e.kind === 'boss')?.hp,
          pos: snap.entities.find((e) => e.kind === 'player')?.pose.position,
        }),
      );
    }
}
