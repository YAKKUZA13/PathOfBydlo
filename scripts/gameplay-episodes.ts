import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import type { CombatCommand, CombatEvent } from '@arpg/game-domain';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import { baselineCases } from './gameplay-baseline';

// The catalog (including voxel recipes) seeds combat. Pin the claw, four-bolt and fan scenarios.
const episodes = [
  { dungeonId: 'crypt-of-ashes', classId: 'witch', scenarioSeed: 196, ticks: 360 },
  { dungeonId: 'ember-vault', classId: 'knight', scenarioSeed: 31, ticks: 225 },
  { dungeonId: 'rime-causeway', classId: 'ranger', scenarioSeed: 1337, ticks: 3600 },
] as const;

// Paired scripts share the same seed and inputs up to the defensive decision.
// Keep combat rules, enemy spawns, progression and resources untouched.
export function* playEpisodes() {
  const cases = [
    ...baselineCases(
      'original',
      episodes.map((e) => e.scenarioSeed),
    ),
  ];
  for (const { dungeonId, classId, ticks, scenarioSeed } of episodes) {
    const { runId, seed, dungeon, build, revision } = cases.find(
      (c) => c.dungeonId === dungeonId && c.classId === classId && c.seed === scenarioSeed,
    )!;
    for (const defend of [false, true]) {
      const sim = new Simulation({
        runId,
        seed,
        dungeon,
        build,
        catalog,
        rulesetVersion: catalog.combatRulesetVersion,
      });
      const bot = new ValidationPlayer(dungeon, build);
      const commands: CombatCommand[] = [];
      const events: CombatEvent[] = [];
      const actions = new Map<string, string>();
      const losses = [];
      const shields = [];
      let snapshot = sim.getSnapshot();
      let shield: number | undefined;
      let fan: Extract<CombatEvent, { kind: 'TelegraphStarted' }> | undefined;
      try {
        for (let tick = 0; tick < ticks && !snapshot.outcome; tick++) {
          const base = { tick, actorId: 'player' };
          const input: CombatCommand[] = [];
          if (classId === 'ranger') {
            // Let the standard player clear both encounters and break the shield.
            if (!fan) input.push(...bot.commands(snapshot, tick));
            else if (tick === fan.tick + 1)
              input.push({ ...base, kind: 'move', dir: { x: 0, z: 0 } });
            // Roll three ticks after launch so the avoid window covers the closer approach.
            else if (defend && tick === fan.endTick + 3 && fan.direction)
              input.push({
                ...base,
                kind: 'dodge',
                dir: { x: -fan.direction.x, z: -fan.direction.z },
              });
          } else {
            if (tick === 0)
              input.push(
                { ...base, kind: 'aim', target: { kind: 'worldPoint', value: { x: -11, z: 0 } } },
                { ...base, kind: 'move', dir: { x: 1, z: 0 } },
              );
            if (classId === 'witch') {
              if (tick === 65)
                input.push({ ...base, kind: 'action-start', actionId: 'witch.blood_sigil' });
              if (tick === 103 || (defend && tick === 306))
                input.push({ ...base, kind: 'dodge', dir: { x: -1, z: 0 } });
              if (tick === 110) input.push({ ...base, kind: 'move', dir: { x: 0, z: 0 } });
              if (tick === 335) input.push({ ...base, kind: 'use-heal' });
            } else {
              if (tick === 10) input.push({ ...base, kind: 'guard', enabled: true });
              if (!defend && tick === 120) input.push({ ...base, kind: 'guard', enabled: false });
              if (!defend && tick >= 120 && tick % 20 === 0)
                input.push({ ...base, kind: 'action-start', actionId: 'basic' });
            }
          }
          commands.push(...input);
          for (const c of input) sim.enqueue(c);
          const step = sim.step({ checksum: false });
          snapshot = step.snapshot;
          bot.observe(step.events);
          events.push(...step.events);
          for (const e of step.events) {
            if (e.kind === 'ActionStarted') actions.set(e.actionInstanceId, e.actionId);
            if (
              !fan &&
              shield === 0 &&
              e.kind === 'TelegraphStarted' &&
              e.sourceId === 'boss' &&
              actions.get(e.actionInstanceId) === 'frost-warden.skill.aimed_volley'
            )
              fan = e;
            if (e.kind === 'DamageDealt' && e.targetId === 'player' && e.toHp > 0)
              losses.push({ ...e, skill: actions.get(e.actionInstanceId) ?? e.actionInstanceId });
          }
          const boss = snapshot.entities.find((e) => e.kind === 'boss');
          if (boss && boss.energyShield !== shield) {
            shield = boss.energyShield;
            shields.push({ tick, shield, hp: boss.hp });
          }
          if (fan && tick >= fan.endTick + 30) break;
        }
        yield {
          decisionTick: fan ? fan.tick + 1 : classId === 'witch' ? 306 : 120,
          dungeonId,
          revision,
          classId,
          seed,
          defend,
          dungeonRevisionHash: dungeon.dungeonRevisionHash,
          buildHash: build.hash,
          rulesetHash: catalog.rulesetHash,
          catalogHash: catalog.catalogHash,
          enemies: dungeon.encounters.map((e) => e.count),
          ticks: sim.currentTick,
          hp: snapshot.entities.find((e) => e.kind === 'player')!.hp,
          lastLoss: losses.at(-1) ?? null,
          lastDirectLoss: losses.findLast((e) => actions.has(e.actionInstanceId)) ?? null,
          losses,
          shields,
          stateHash: sim.getStateHash(),
          commands,
          events,
        };
      } finally {
        sim.dispose();
      }
    }
  }
}

if (import.meta.main) for (const episode of playEpisodes()) console.log(JSON.stringify(episode));
