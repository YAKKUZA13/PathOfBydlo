import { CONTENT_CATALOG as catalog, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, type ResolvedBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, spawnMobEntity, ValidationPlayer } from '@arpg/game-simulation';

const court = compileDungeon(CRYPT_OF_ASHES_COURTYARD, catalog);
const arena = { ...court, obstacles: [], encounters: [] };
const weapons = ['hunting-bow', 'crossbow', 'spear'] as const;
type Weapon = (typeof weapons)[number];
type Scene = 'line' | 'armor' | 'surrounded';
const pin = 'ranger.pinning_arrow';
const sweep = 'ranger.spear_sweep';
export function rangerBuild(weapon: Weapon) {
  return resolveBuild(catalog, {
    ...defaultBuildFor(catalog, 'ranger'),
    equipmentIds: ['weapon.' + weapon],
  });
}
function setup(build: ResolvedBuild, seed: number, room = false) {
  const sim = new Simulation({
    runId: 'ranger',
    catalog,
    dungeon: room ? court : arena,
    seed,
    build,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  if (!room) sim.debug.teleportPlayer(0, 0);
  return sim;
}
export function weaponTrial(weapon: Weapon, scene: Scene, seed = 42) {
  const build = rangerBuild(weapon),
    sim = setup(build, seed);
  const world = sim.debug.world(),
    p = sim.debug.player();
  p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  // Full three seconds of repeat fire, or one sweep, against fixed formations.
  const positions =
    scene === 'line'
      ? [
          [4, 0],
          [7, 0],
          [10, 0],
        ]
      : scene === 'armor'
        ? [[3, 0]]
        : [
            [2, 0],
            [0, 2],
            [-2, 0],
            [0, -2],
          ];
  for (const [x, z] of positions) {
    const target = spawnMobEntity(
      world,
      scene === 'armor' ? 'grove-guardian' : 'ash-stalker',
      'test',
      x!,
      z!,
    );
    target.ai = null;
    target.hp = target.maxHp = 2000;
  }
  const surrounded = scene === 'surrounded';
  if (surrounded) sim.debug.setPlayerResource(p.maxMana, 15);
  let damage = 0,
    hits = 0;
  const targets = new Set<string>();
  for (let tick = 0; tick < (surrounded ? 30 : 180); tick++) {
    if (!p.action && (!surrounded || tick === 0))
      sim.enqueue({
        tick,
        kind: 'action-start',
        actorId: 'player',
        actionId: surrounded ? sweep : 'basic',
      });
    for (const e of sim.step({ checksum: false }).events)
      if (
        e.kind === 'DamageDealt' &&
        e.sourceId === 'player' &&
        !e.actionInstanceId.startsWith('dot:')
      ) {
        damage += e.amount;
        hits++;
        targets.add(e.targetId);
      }
  }
  sim.dispose();
  return { weapon, scene, seed, damage, hits, targets: targets.size };
}

export function opening(weapon: Weapon, focus: 0 | 12, seed = 42) {
  const build = rangerBuild(weapon),
    sim = setup(build, seed, true);
  if (sim.debug.player().secondary !== focus)
    sim.debug.setPlayerResource(build.stats.maxMana, focus);
  const bot = new ValidationPlayer(court, build);
  let snap = sim.getSnapshot(),
    started: number | null = null,
    active: number | null = null,
    impact: number | null = null,
    instance = '',
    damage = 0,
    cleared = false;
  while (!cleared && !snap.outcome && sim.currentTick < 1800) {
    const tick = sim.currentTick,
      p = snap.entities.find((e) => e.kind === 'player')!;
    for (const command of bot.commands(snap, tick)) {
      if (command.kind === 'action-start') {
        sim.enqueue({
          ...command,
          actionId: started === null && p.secondary >= 12 ? pin : 'basic',
        });
      } else sim.enqueue(command);
    }
    const step = sim.step({ checksum: false });
    snap = step.snapshot;
    bot.observe(step.events);
    for (const e of step.events) {
      if (e.kind === 'ActionStarted' && e.actionId === pin) {
        started = tick;
        instance = e.actionInstanceId;
      }
      if (e.kind === 'ActionActivated' && e.actionInstanceId === instance) active = tick;
      if (e.kind === 'DamageDealt' && e.actionInstanceId === instance) impact ??= tick;
      if (e.kind === 'DamageDealt' && e.targetId === 'player') damage += e.toHp + e.toShield;
      if (e.kind === 'EncounterCleared' && e.encounterId === 'court-watch') cleared = true;
    }
  }
  const result = {
    weapon,
    focus,
    seed,
    started,
    active,
    impact,
    damage,
    cleared,
    ticks: sim.currentTick,
    deaths: sim.getTelemetry().attemptsUsed,
    stateHash: sim.getStateHash(),
  };
  sim.dispose();
  return result;
}
export function pinTrial(slow: boolean, seed = 42) {
  const standard = rangerBuild('hunting-bow');
  const build = slow
    ? standard
    : {
        ...standard,
        skills: standard.skills.map((s) => (s.id === pin ? { ...s, effects: [] } : s)),
      };
  const sim = setup(build, seed),
    world = sim.debug.world(),
    p = sim.debug.player();
  sim.debug.setPlayerResource(p.maxMana, 12);
  const target = spawnMobEntity(world, 'ash-stalker', 'test', 10, 0);
  target.ai!.nextDecisionTick = 0;
  p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  sim.enqueue({ tick: 0, kind: 'action-start', actorId: 'player', actionId: pin });
  let hit: number | null = null,
    applied: number | null = null,
    contact: number | null = null;
  for (let tick = 0; tick < 300; tick++) {
    for (const e of sim.step({ checksum: false }).events) {
      if (e.kind === 'StatusApplied' && e.statusId === 'entangled') applied = tick;
      if (e.kind === 'DamageDealt' && e.targetId === target.id) hit ??= tick;
      if (e.kind === 'DamageDealt' && e.targetId === p.id) contact ??= tick;
    }
  }
  sim.dispose();
  return { slow, seed, hit, applied, contact };
}
if (import.meta.main)
  for (const seed of [42, 1337, 7, 19, 73, 101]) {
    for (const weapon of weapons) {
      for (const scene of ['line', 'armor', 'surrounded'] as const)
        console.log(JSON.stringify(weaponTrial(weapon, scene, seed)));
      for (const focus of [0, 12] as const)
        console.log(JSON.stringify(opening(weapon, focus, seed)));
    }
    for (const slow of [false, true]) console.log(JSON.stringify(pinTrial(slow, seed)));
  }
