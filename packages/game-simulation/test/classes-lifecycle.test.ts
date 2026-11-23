import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild } from '@arpg/game-domain';
import { makeSim, stepFor } from './helpers';
import { spawnMobEntity } from '../src/state';
import { flushHitAttempts, resolveHitAttempt, type HitAttempt } from '../src/combat';
import { startAction } from '../src/actions';
import { separateActors } from '../src/movement';

describe('class content and simultaneous combat', () => {
  it('keeps CPU profiling outside checksums and returns detached diagnostics', () => {
    const sim = makeSim();
    sim.step();
    const hash = sim.getStateHash();
    const info = sim.getDiagnostics();
    expect(info.performance.simStepMs).toBeGreaterThanOrEqual(0);
    expect(info.performance.aiDecisionMs).toBeGreaterThanOrEqual(0);
    expect(info.colliders.length).toBeGreaterThan(0);
    info.player.x = 999;
    sim.debug.world().profile.aiDecisionMs = 999;
    expect(sim.getStateHash()).toBe(hash);
    expect(sim.debug.player().x).not.toBe(999);
    sim.dispose();
  });
  it('activates both druid forms, changes basics and expires at the exact boundary', () => {
    const sim = makeSim({ build: defaultBuildFor(CONTENT_CATALOG, 'druid') });
    const world = sim.debug.world(),
      player = sim.debug.player();
    for (const kind of ['bear', 'wolf'] as const) {
      const skill = world.setup.build.skills.find((s) =>
        s.effects.some((e) => e.kind === 'transform' && e.form === kind),
      )!;
      sim.debug.setPlayerResource(100, 100);
      sim.enqueue({
        kind: 'action-start',
        tick: sim.currentTick,
        actorId: 'player',
        actionId: skill.id,
      });
      stepFor(sim, 30);
      expect(sim.getSnapshot().entities.find((e) => e.id === 'player')?.form).toBe(kind);
      sim.enqueue({
        kind: 'action-start',
        tick: sim.currentTick,
        actorId: 'player',
        actionId: 'basic',
      });
      sim.step();
      expect(player.action?.skillId).toBe(`druid.basic_${kind}`);
      player.action = null;
      world.tick = player.form!.untilTick;
      sim.step();
      expect(player.form).toBeUndefined();
    }
    sim.dispose();
  });
  it('supports bow, crossbow and spear as actual player basic attacks', () => {
    for (const [equipment, skill] of [
      ['weapon.hunting-bow', 'ranger.basic_piercing_shot'],
      ['weapon.crossbow', 'ranger.basic_crossbow'],
      ['weapon.spear', 'ranger.basic_spear'],
    ]) {
      const build = { ...defaultBuildFor(CONTENT_CATALOG, 'ranger'), equipmentIds: [equipment!] };
      const sim = makeSim({ build });
      sim.enqueue({ kind: 'action-start', tick: 0, actorId: 'player', actionId: 'basic' });
      sim.step();
      expect(sim.debug.player().action?.skillId).toBe(skill);
      sim.dispose();
    }
    expect(
      resolveBuild(CONTENT_CATALOG, {
        ...defaultBuildFor(CONTENT_CATALOG, 'ranger'),
        equipmentIds: ['weapon.crossbow'],
      }).armorPenetration,
    ).toBe(0.1);
  });
  it('requires explicit conversion for a foreign secondary resource', () => {
    const build = {
      ...defaultBuildFor(CONTENT_CATALOG, 'druid'),
      skillIds: ['witch.blood_sigil', 'witch.abyss_detonation', 'witch.summon_wisp'] as const,
    };
    for (const conversion of [false, true]) {
      const sim = makeSim({
        build: { ...build, modifierIds: conversion ? ['mod.resource.confluence'] : [] },
      });
      sim.debug.setPlayerResource(100, 100);
      expect(startAction(sim.debug.world(), sim.debug.player(), 'witch.abyss_detonation')).toBe(
        conversion,
      );
      sim.dispose();
    }
  });
  it('resolves two preaccepted lethal hits and separates mobs away from the player', () => {
    const sim = makeSim(),
      world = sim.debug.world(),
      player = sim.debug.player();
    player.x = 0;
    player.z = 0;
    world.obstacles = [];
    const mob = spawnMobEntity(world, 'ash-stalker', 'test', 0.1, 0);
    const x = player.x;
    separateActors(world, [player, mob]);
    expect(player.x).toBe(x);
    expect(mob.x).toBeGreaterThan(0.5);
    player.hp = 1;
    player.energyShield = 0;
    mob.hp = 1;
    world.collectingHits = true;
    for (const [source, target] of [
      [player, mob],
      [mob, player],
    ]) {
      const hit: HitAttempt = {
        sourceId: source!.id,
        targetId: target!.id,
        actionInstanceId: source!.id,
        skillId: 'test',
        hitSequence: 0,
        damage: [{ type: 'abyss', baseAmount: 100, tags: [] }],
        avoidance: 'undodgeable',
        blockable: false,
        parryable: false,
        staggerPower: 0,
        knockbackDistance: 0,
        hitPoint: { x: 0, z: 0 },
        damageMultiplier: 1,
        critChance: 0,
        critMultiplier: 1.5,
      };
      resolveHitAttempt(world, hit);
    }
    expect(world.events.filter((e) => e.kind === 'DamageDealt')).toHaveLength(0);
    flushHitAttempts(world);
    expect(player.hp).toBe(0);
    expect(mob.hp).toBe(0);
    expect(world.events.filter((e) => e.kind === 'DamageDealt')).toHaveLength(2);
    sim.dispose();
  });
  it('returns snapshots whose aim data cannot mutate the simulation', () => {
    const sim = makeSim();
    sim.enqueue({
      kind: 'aim',
      tick: 0,
      actorId: 'player',
      target: { kind: 'worldPoint', value: { x: 1, z: 2 } },
    });
    sim.enqueue({ kind: 'action-start', tick: 0, actorId: 'player', actionId: 'basic' });
    sim.step();
    const snapshot = sim.getSnapshot(),
      entity = snapshot.entities.find((e) => e.id === 'player')!,
      hash = sim.getStateHash();
    (entity.action!.aimPoint as { x: number }).x = 999;
    (entity.aim!.value as { x: number }).x = 999;
    expect(sim.getStateHash()).toBe(hash);
    sim.dispose();
  });
});
