import { CONTENT_CATALOG as catalog, SEED_DUNGEONS } from '@arpg/game-content';
import {
  defaultBuildFor,
  resolveBuild,
  encounterCount,
  type DungeonDefinitionV1,
} from '@arpg/game-domain';
import { compileDungeon, validateDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import { CombatTrace } from '../apps/web/src/combat-trace';

type MapDef = DungeonDefinitionV1;
export function variants(base: MapDef) {
  const result = new Map<string, MapDef>([['original', base]]);
  function mix(
    name: string,
    index: number,
    mobId: string,
    count = 1,
    delayTicks = 0,
    from = index,
    source = base,
  ) {
    const encounters = source.encounters.map((group, i) => ({
      ...group,
      count: group.count - (from === i ? count : 0),
      ...(index === i ? { reinforcements: [{ mobId, count, delayTicks }] } : {}),
    }));
    const map = { ...source, revision: base.revision + 1, encounters };
    result.set(name, map);
    return map;
  }
  switch (base.id) {
    case 'hollow-vestibule': {
      const split = mix('staged', 0, 'ash-stalker', 2, 90);
      mix('screen', 1, 'ash-stalker');
      mix('flank', 1, 'ash-stalker', 1, 60);
      for (const delay of [0, 45, 90]) mix('duo' + delay, 1, 'ash-stalker', 2, delay);
      mix('both', 1, 'ash-stalker', 1, 0, 1, split);
      break;
    }
    case 'frost-reliquary':
      mix('guard', 1, 'grove-guardian');
      mix('screen', 1, 'ash-stalker');
      break;
    case 'ember-vault':
      result.set('unlimited', base);
      for (const delay of [45, 90, 120, 150, 180])
        mix('pairs' + delay, 0, 'crypt-channeler', 2, delay);
      break;
    case 'rime-causeway':
      mix('mixed', 1, 'rime-sentry');
      mix('late', 1, 'rime-sentry', 1, 60);
      break;
    case 'cinder-foundry':
      for (const delay of [0, 30, 45, 60, 75, 90, 105, 120, 150, 180])
        mix('spider' + delay, 1, 'cinder-spider', 1, delay, 0);
      break;
    case 'drowned-cloister':
      mix('archer', 1, 'crypt-channeler');
      mix('late', 1, 'crypt-channeler', 1, 90);
      break;
  }
  return result;
}
export function trial(map: MapDef, variant: string, classId: string, seed: number) {
  const check = validateDungeon(map, catalog);
  if (!check.valid) throw new Error(map.id + JSON.stringify(check.diagnostics));
  const dungeon = compileDungeon(map, catalog);
  const build = resolveBuild(catalog, defaultBuildFor(catalog, classId));
  const sim = new Simulation({
    runId: 'waves-' + classId + '-' + seed,
    dungeon,
    build,
    catalog,
    seed,
    rulesetVersion: catalog.combatRulesetVersion,
    volleyGapTicks: variant === 'unlimited' ? 0 : undefined,
  });
  const bot = new ValidationPlayer(dungeon, build);
  const trace = new CombatTrace(() => 0);
  let snapshot = sim.getSnapshot();
  let peak = 0,
    alive = 0,
    deaths = 0,
    cleared = 0,
    early = 0;
  let attack: number | null = null;
  const bites: number[] = [];
  const pulses: number[] = [];
  const lastEnemy = new CombatTrace(() => 0);
  let firstWavePeak = 0,
    counterStart: number | undefined;
  const counters: number[] = [];
  try {
    for (let tick = 0; tick < 5400 && !snapshot.outcome; tick++) {
      for (const command of bot.commands(snapshot, tick)) sim.enqueue(command);
      const step = sim.step({ checksum: false });
      bot.observe(step.events);
      snapshot = step.snapshot;
      trace.observe(snapshot, step.events);
      const mobs = snapshot.entities.filter((e) => e.kind === 'mob' && e.hp > 0);
      alive = Math.max(alive, mobs.length);
      if (mobs.length === 1) lastEnemy.observe(snapshot, []);
      const projectiles = snapshot.entities.filter((e) => e.faction === 'enemy' && e.projectile);
      const zones = snapshot.entities.filter((e) => e.faction === 'enemy' && e.zone?.danger);
      const windups = mobs.filter((e) => e.action && e.action.activeStartTick > snapshot.tick);
      const threats = zones.length + windups.length + projectiles.length;
      peak = Math.max(peak, threats);
      if (!cleared) firstWavePeak = Math.max(firstWavePeak, threats);
      for (const z of zones) if (z.zone?.nextPulseTick === tick + 1) pulses.push(tick + 1);
      for (const e of step.events) {
        if (e.kind === 'AttemptConsumed') deaths++;
        if (e.kind === 'EncounterCleared') cleared++;
        if (e.kind === 'ActionStarted' && e.actorId === 'player') attack ??= tick;
        if (e.kind === 'DamageDealt' && e.targetId === 'player' && attack === null)
          early += e.amount;
        if (e.kind === 'ActionActivated') {
          const skill = sim.debug.world().actionRecords.get(e.actionInstanceId)?.skillId;
          if (skill === 'mob.ember_bite' && cleared === 1) bites.push(tick);
          if (skill === 'mob.root_slam' && cleared === 1) counterStart = tick;
        }
        if (e.kind === 'DamageDealt' && e.sourceId === 'player' && counterStart !== undefined) {
          counters.push(tick - counterStart);
          counterStart = undefined;
        }
        if (e.kind === 'AttemptConsumed' || e.kind === 'EncounterCleared') counterStart = undefined;
      }
      if (snapshot.entities.some((e) => e.kind === 'boss')) break;
    }
    const r = trace.report();
    const pulseOverlap = bites.filter((t) => pulses.some((p) => Math.abs(t - p) <= 10)).length;
    return {
      id: map.id,
      variant,
      classId,
      seed,
      count: map.encounters.reduce((n, g) => n + encounterCount(g), 0),
      alive,
      peak,
      windups: r.peakWindups,
      contact: r.firstContactTick,
      chase: r.chaseTicks,
      deaths,
      cleared,
      early,
      attack,
      firstWavePeak,
      lastChase: lastEnemy.report().chaseTicks,
      counters,
      pulses,
      bites,
      pulseOverlap,
      damage: r.incoming.reduce((sum, e) => sum + e.amount, 0),
      ticks: snapshot.tick,
      result: snapshot.entities.some((e) => e.kind === 'boss')
        ? 'boss'
        : (snapshot.outcome ?? 'timeout'),
      groups: r.encounters,
    };
  } finally {
    sim.dispose();
  }
}
if (import.meta.main)
  for (const map of SEED_DUNGEONS) {
    const options = variants(map);
    if (options.size === 1 || (process.argv[2] && !map.id.startsWith(process.argv[2]))) continue;
    for (const [name, def] of options)
      for (const hero of ['witch', 'knight', 'druid', 'ranger'])
        for (const seed of [42, 1337]) console.log(JSON.stringify(trial(def, name, hero, seed)));
  }
