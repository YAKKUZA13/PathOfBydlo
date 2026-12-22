import { describe, expect, it } from 'vitest';
import { CRYPT_OF_ASHES, HOLLOW_VESTIBULE } from '@arpg/game-content';
import { startAction } from '../src/actions';
import { applyStagger } from '../src/combat';
import { makeSim } from './helpers';

function arena(dungeon = CRYPT_OF_ASHES) {
  const sim = makeSim({ dungeon });
  sim.debug.spawnBossNow();
  const world = sim.debug.world();
  world.obstacles = [];
  const boss = sim.debug.entity('boss')!;
  sim.debug.teleportPlayer(boss.x - 3.5, boss.z);
  const player = sim.debug.player();
  player.immuneUntilTick = 5000;
  boss.aim = { kind: 'worldPoint', value: { x: player.x, z: player.z } };
  function until(predicate: () => boolean) {
    for (let i = 0; i < 600 && !predicate(); i++) sim.step({ checksum: false });
    expect(predicate()).toBe(true);
  }
  const threats = () =>
    [...world.entities.values()].filter(
      (e) => e.projectile?.ownerId === boss.id || e.zone?.ownerId === boss.id,
    );
  return { sim, world, boss, until, threats };
}

describe('boss series and response windows', () => {
  it.each([
    [1, 1],
    [2, 0.6],
    [3, 0.25],
  ])('phase %i uses distinct moves and then pauses', (phase, ratio) => {
    const { world, boss, until, threats, sim } = arena();
    boss.hp = boss.maxHp * ratio;
    const state = boss.boss!;
    until(() => state.sequence.length === phase);
    expect(new Set(state.sequence).size).toBe(phase);
    until(() => state.sequence.length === 0);
    expect(threats()).toHaveLength(0);
    expect(state.nextDecisionTick - world.tick).toBe(29);
    for (let i = 0; i < 29; i++) {
      sim.step();
      expect(boss.action).toBeNull();
    }
    if (phase === 1) until(() => state.shown.size === 3);
  });

  it('ends a short series and can reuse the only ready move after its cooldown', () => {
    const { world, boss, until } = arena();
    boss.hp = boss.maxHp * 0.2;
    const [only, ...others] = world.dungeon.boss.abilities;
    for (const move of others) boss.cooldowns.set(move.skillId, 5000);
    until(() => boss.boss!.sequence.length === 1);
    const ready = boss.cooldowns.get(only!.skillId)!;
    until(() => boss.boss!.sequence.length === 0);
    until(() => !!boss.action);
    expect(boss.action!.skillId).toBe(only!.skillId);
    expect(world.tick - 1).toBeGreaterThanOrEqual(ready);
  });

  it('replaces a windup with a 45-tick phase transition even on the final attempt', () => {
    const { world, boss, until, sim } = arena();
    world.attemptsRemaining = 1;
    until(() => !!boss.action);
    boss.hp = boss.maxHp * 0.6;
    const tick = world.tick;
    const transition = sim.step().events;
    expect(transition.filter((e) => e.kind === 'TelegraphEnded')).toHaveLength(1);
    expect(boss.action).toBeNull();
    until(() => !!boss.action);
    expect(world.tick - 1).toBe(tick + 45);
    sim.debug.damagePlayer(99999);
    sim.step();
    expect(world.outcome).toBe('defeat');
    expect(world.telegraphsActive.size).toBe(0);
    expect(boss.action).toBeNull();
  });

  it('skips a crossed phase, closes a staggered warning once and preserves the longer lock', () => {
    const { sim, boss, world, until } = arena();
    until(() => !!boss.action);
    const skill = boss.action!.skillId;
    expect(world.telegraphsActive.has(boss.action!.instanceId)).toBe(true);
    applyStagger(world, boss, 9999);
    expect(world.events.filter((e) => e.kind === 'TelegraphEnded')).toHaveLength(1);
    boss.hp = boss.maxHp * 0.2;
    const events = sim.step().events;
    expect(events.filter((e) => e.kind === 'BossPhaseChanged')).toMatchObject([{ phase: 3 }]);
    expect(events.some((e) => e.kind === 'TelegraphEnded')).toBe(false);
    expect(boss.cooldowns.has(skill)).toBe(false);
    expect(boss.boss!.shown.size).toBe(0);
    until(() => world.tick === boss.boss!.staggerUntilTick + 1);
    expect(boss.action).toBeNull();
    until(() => !!boss.action);
  });

  it.each(['phase', 'stagger', 'death'])(
    'removes live attacks on %s without refunding an activated skill',
    (reason) => {
      const { sim, boss, world, until, threats } = arena(
        reason === 'stagger' ? HOLLOW_VESTIBULE : CRYPT_OF_ASHES,
      );
      const skill = world.dungeon.boss.abilities.find((a) =>
        a.abilityId.endsWith(reason === 'stagger' ? 'miasma' : 'radial_shards'),
      )!.skillId;
      expect(startAction(world, boss, skill)).toBe(true);
      until(() => threats().length > 0);
      const ready = boss.cooldowns.get(skill);
      expect(ready).toBeGreaterThan(world.tick);
      if (reason === 'stagger') applyStagger(world, boss, 9999);
      if (reason === 'death') sim.debug.kill('boss');
      if (reason === 'phase') boss.hp = boss.maxHp * 0.55;
      sim.step();
      expect(threats()).toHaveLength(0);
      expect(boss.cooldowns.get(skill)).toBe(ready);
      expect(boss.action).toBeNull();
      expect(boss.boss!.sequence).toHaveLength(0);
    },
  );

  it('closes windups on death and starts a fresh first phase on retry', () => {
    const { sim, boss, world, until } = arena();
    boss.hp = boss.maxHp * 0.2;
    until(() => !!boss.action);
    const id = boss.action!.instanceId;
    sim.debug.damagePlayer(99999);
    expect(
      sim.step().events.filter((e) => e.kind === 'TelegraphEnded' && e.actionInstanceId === id),
    ).toHaveLength(1);
    expect(world.telegraphsActive.has(id)).toBe(false);
    sim.debug.spawnBossNow();
    const retry = sim.debug.entity('boss')!;
    expect(retry.boss!.phase).toBe(1);
    expect(retry.boss!.shown.size).toBe(0);
    sim.debug.teleportPlayer(retry.x - 3.5, retry.z);
    until(() => !!retry.action);
    expect(retry.action!.instanceId).not.toBe(id);
  });
});
