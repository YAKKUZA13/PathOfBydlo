import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RunSummary } from '../../apps/web/src/components/RunSummary';
import { expect, it } from 'vitest';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { spawnMobEntity } from '../../packages/game-simulation/src/state';
import { applyStatusEffect } from '../../packages/game-simulation/src/status';
import { resolveHitAttempt, type HitAttempt } from '../../packages/game-simulation/src/combat';
import { processDeaths } from '../../packages/game-simulation/src/encounters';
import { collectFeedback } from '../../apps/web/src/combatFeedback';

it('attributes a lethal status tick to the original skill after its owner is gone', () => {
  const sim = makeSim(),
    world = sim.debug.world(),
    player = sim.debug.player();
  const source = spawnMobEntity(world, 'ash-stalker', 'test', 4, 4);
  world.attemptsRemaining = 1;
  player.energyShield = 0;
  player.lastDamageTick = world.tick;
  player.hp = 1;
  applyStatusEffect(
    world,
    source,
    player,
    { statusId: 'bleeding', stacks: 1, durationTicks: 120 },
    'mob.ash_stalker_claw',
  );
  world.entities.delete(source.id);
  for (let i = 0; i < 35 && !world.outcome; i++) sim.step();
  expect(sim.getResult()).toMatchObject({
    outcome: 'defeat',
    defeatSource: {
      archetypeId: 'ash-stalker',
      skillId: 'mob.ash_stalker_claw',
      statusId: 'bleeding',
      avoidance: 'dodgeableStrike',
    },
  });
});

it('resets the previous attempt and keeps the actual killing hit when multiple attacks land', () => {
  const sim = makeSim(),
    world = sim.debug.world(),
    player = sim.debug.player();
  world.attemptsRemaining = 2;
  function hit(id: string, skillId: string, avoidance: HitAttempt['avoidance']) {
    const mob = spawnMobEntity(world, id, 'test', 4, 4);
    resolveHitAttempt(world, {
      sourceId: mob.id,
      targetId: player.id,
      skillId,
      actionInstanceId: mob.id,
      hitSequence: 1,
      damage: [{ type: 'physical', baseAmount: 9999, tags: [] }],
      avoidance,
      blockable: false,
      parryable: false,
      staggerPower: 0,
      knockbackDistance: 0,
      hitPoint: { x: player.x, z: player.z },
      damageMultiplier: 1,
      critChance: 0,
      critMultiplier: 1,
    });
  }
  player.immuneUntilTick = 0;
  hit('ash-stalker', 'mob.ash_stalker_claw', 'dodgeableStrike');
  processDeaths(world);
  expect(world.defeatSource).toBeUndefined();
  expect(world.attemptsRemaining).toBe(1);
  player.immuneUntilTick = 0;
  hit('grove-guardian', 'mob.root_slam', 'dodgeableStrike');
  hit('ash-stalker', 'mob.ash_stalker_claw', 'dodgeableStrike');
  processDeaths(world);
  expect(sim.getResult()?.defeatSource).toEqual({
    archetypeId: 'grove-guardian',
    skillId: 'mob.root_slam',
    avoidance: 'dodgeableStrike',
  });
});

it('keeps the combo notice alongside the attempt banner in a single server batch', () => {
  const feedback = collectFeedback(
    [],
    [
      {
        kind: 'ComboTriggered',
        sourceId: 'player',
        center: { x: 1, z: 2 },
        comboId: 'burst',
        tick: 2,
        chainDepth: 1,
        consumedStacks: 3,
      },
      { kind: 'AttemptConsumed', actorId: 'player', attemptsRemaining: 2, tick: 4 },
    ],
    6,
  );
  expect(feedback[0]?.text).toContain('3 / 3');
  expect(collectFeedback(feedback, [], 60)).toEqual([]);
});

it('explains a custom boss loadout and uses the server receipt for a repeat', () => {
  const sim = makeSim();
  sim.debug.forceOutcome('defeat');
  const result = { ...sim.getResult()!, rewards: [] };
  const defeat = renderToStaticMarkup(
    createElement(RunSummary, {
      result: {
        ...result,
        defeatSource: {
          archetypeId: 'ember-widow',
          skillId: 'ember-widow.skill.miasma',
          statusId: 'burning',
          avoidance: 'persistentArea',
        },
      },
    }),
  );
  expect(defeat).toContain('Пепельная вдова');
  expect(defeat).toContain('Миазма');
  expect(defeat).toContain('Горение');
  expect(defeat).toContain('Покиньте зону');
  const repeat = renderToStaticMarkup(
    createElement(RunSummary, {
      result: {
        ...result,
        outcome: 'victory',
        progression: { firstClear: false, baseXp: 0, detourXp: 15 },
      },
    }),
  );
  expect(repeat).toContain('Опыт героя +15');
  expect(repeat).toContain('Ключ карты уже получен');
  expect(repeat).toContain('Новых косметических наград нет');
});
