import {
  CONTENT_CATALOG as catalog,
  trainingDungeon,
  trainingTargets,
  type TrainingTarget,
} from '@arpg/game-content';
import {
  defaultBuildFor,
  Rng,
  seedFromParts,
  resolveBuild,
  type PlayerBuildV1,
} from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';

// Keep the validator's movement, aim and defensive choices in both modes.
// Rotate ready slots, filling time and resources with the free basic attack.
// The separate long trial waits for each slot in sequence to test a complete rotation.
export function compareBuild(
  input: PlayerBuildV1,
  target: TrainingTarget,
  mode: 'basic' | 'rotation',
  seed = 42,
  endurance = false,
) {
  const build = resolveBuild(catalog, input);
  const dungeon = compileDungeon(trainingDungeon(target), catalog);
  const sim = new Simulation({
    runId: 'compare-builds',
    build,
    catalog,
    dungeon,
    seed,
    rulesetVersion: catalog.combatRulesetVersion,
    finishAfterEncounters: true,
  });
  // Live runs include the build hash in the RNG seed. Only the synthetic
  // endurance pairs share a stream with the unmodified build of their class.
  if (endurance) {
    const reference = resolveBuild(catalog, defaultBuildFor(catalog, input.classId));
    sim.debug.world().rng = new Rng(
      seedFromParts(seed, dungeon.dungeonRevisionHash, reference.hash),
    );
  }
  const initialRng = sim.debug.world().rng.getState();
  const bot = new ValidationPlayer(dungeon, build);
  const scaled = new Set<string>();
  let cursor = 0,
    entry: number | null = null,
    firstHit: number | null = null,
    damage = 0;
  const casts: Record<string, number> = {};
  const actions = new Map<string, string>();
  let snap = sim.getSnapshot();
  while (!snap.outcome && sim.currentTick < 1800) {
    const tick = sim.currentTick;
    const player = snap.entities.find((e) => e.kind === 'player')!;
    for (const command of bot.commands(snap, tick)) {
      if (command.kind !== 'action-start') {
        sim.enqueue(command);
        continue;
      }
      let actionId = 'basic';
      if (mode === 'rotation') {
        for (let n = 0; n < (endurance ? 1 : build.skills.length); n++) {
          const slot = (cursor + n) % build.skills.length;
          const skill = build.skills[slot]!;
          if (
            player.cooldowns?.[skill.id] ||
            player.mana < (skill.cost.mana ?? 0) ||
            player.secondary < (skill.cost.secondary ?? 0)
          )
            continue;
          if (
            skill.secondaryResource &&
            skill.secondaryResource !== build.secondaryResource &&
            !build.convertsResources
          )
            continue;
          if (skill.effects.some((e) => e.kind === 'transform') && player.form && !endurance)
            continue;
          if (
            skill.id === 'witch.blood_sigil' &&
            snap.entities.some((e) => e.zone && e.faction === 'player')
          )
            continue;
          actionId = skill.id;
          if (!endurance) cursor = (slot + 1) % build.skills.length;
          break;
        }
      }
      sim.enqueue({ ...command, actionId });
    }
    const step = sim.step({ checksum: false });
    snap = step.snapshot;
    bot.observe(step.events);
    // Offline endurance probe only. Never change the practice catalog or the playable targets.
    if (endurance)
      for (const mob of sim.debug.entities()) {
        if (mob.kind !== 'mob' || scaled.has(mob.id)) continue;
        scaled.add(mob.id);
        mob.maxHp = mob.hp = mob.maxHp * 20;
      }
    for (const e of step.events) {
      if (e.kind === 'EncounterStarted') entry ??= tick;
      if (e.kind === 'ActionStarted' && e.actorId === 'player')
        actions.set(e.actionInstanceId, e.actionId);
      if (e.kind === 'ActionActivated' && e.actorId === 'player') {
        const id = actions.get(e.actionInstanceId);
        if (id && catalog.skills[id]?.slot !== 'utility') {
          casts[id] = (casts[id] ?? 0) + 1;
          if (endurance && id === build.skills[cursor]?.id)
            cursor = (cursor + 1) % build.skills.length;
        }
      }
      if (e.kind === 'DamageDealt' && e.targetId.startsWith('mob_')) {
        firstHit ??= tick;
        damage += e.amount;
      }
    }
  }
  const row = {
    revision: dungeon.dungeonRevisionHash,
    catalogHash: catalog.catalogHash,
    initialRng,
    hpScale: endurance ? 20 : 1,
    allSlotsUsed: build.skills.every((s) => casts[s.id]),
    classId: input.classId,
    buildHash: build.hash,
    modifiers: input.modifierIds,
    target,
    mode,
    seed,
    outcome: snap.outcome ?? (endurance ? 'window-end' : 'timeout'),
    ticks: sim.currentTick,
    entry,
    firstHit,
    combatTicks: entry === null ? null : sim.currentTick - entry,
    damage,
    casts,
    deaths: sim.getTelemetry().attemptsUsed,
    stateHash: sim.getStateHash(),
  };
  sim.dispose();
  return row;
}
if (import.meta.main) {
  for (const classId of Object.keys(catalog.classes))
    for (const modifierIds of [[], ['mod.skill.split_bolt'], ['mod.skill.focused_cast']])
      for (const target of Object.keys(trainingTargets) as TrainingTarget[])
        for (const mode of ['basic', 'rotation'] as const)
          for (const seed of [42, 1337]) {
            const input = { ...defaultBuildFor(catalog, classId), modifierIds };
            console.log(JSON.stringify(compareBuild(input, target, mode, seed)));
            if (target === 'light')
              console.log(JSON.stringify(compareBuild(input, target, mode, seed, true)));
          }
}
