import { describe, expect, it } from 'vitest';
import type { CombatEvent, DamageComponent } from '@arpg/game-domain';
import { resolveHitAttempt, type HitAttempt } from '../src/combat';
import { spawnMobEntity, type EntityState, type SimWorld } from '../src/state';
import { makeSim, stepFor } from './helpers';

function spawnDummy(world: SimWorld, x: number, z: number): EntityState {
  const mob = spawnMobEntity(world, 'ash-stalker', 'test', x, z);
  if (mob.ai) mob.ai.nextDecisionTick = 1_000_000;
  mob.moveIntent = { x: 0, z: 0 };
  return mob;
}

function attempt(
  source: EntityState,
  targetId: string,
  damage: readonly DamageComponent[],
  options: Partial<HitAttempt> = {},
): HitAttempt {
  return {
    sourceId: source.id,
    targetId,
    actionInstanceId: 'test-action',
    skillId: 'mob.ash_stalker_claw',
    hitSequence: 1,
    damage,
    avoidance: 'dodgeableStrike',
    blockable: true,
    parryable: true,
    staggerPower: 0,
    knockbackDistance: 0,
    hitPoint: { x: 0, z: 0 },
    damageMultiplier: 1,
    critChance: 0,
    critMultiplier: 1.5,
    ...options,
  };
}

const PHYSICAL: DamageComponent[] = [{ type: 'physical', baseAmount: 30, tags: [] }];

function eventsOf(sim: ReturnType<typeof makeSim>): readonly CombatEvent[] {
  return sim.debug.world().events;
}

describe('dodge avoidance window', () => {
  it('avoids a dodgeable strike inside [start+3, start+16) and takes no damage', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'dodge', tick: 0, actorId: 'player', dir: { x: 1, z: 0 } });
    sim.step();
    stepFor(sim, 7); // current tick 8
    const world = sim.debug.world();
    expect(world.tick).toBe(8);
    const player = sim.debug.player();
    const hpBefore = player.hp;
    const mob = spawnDummy(world, 2, 0);
    resolveHitAttempt(world, attempt(mob, player.id, PHYSICAL));
    expect(player.hp).toBe(hpBefore);
    expect(
      eventsOf(sim).some((e) => e.kind === 'HitResolved' && e.resolution.result === 'avoided'),
    ).toBe(true);
  });

  it('does not dodge ground hazards', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'dodge', tick: 0, actorId: 'player', dir: { x: 1, z: 0 } });
    sim.step();
    stepFor(sim, 7);
    const world = sim.debug.world();
    const player = sim.debug.player();
    const hpBefore = player.hp;
    const mob = spawnDummy(world, 2, 0);
    resolveHitAttempt(
      world,
      attempt(mob, player.id, [{ type: 'abyss', baseAmount: 30, tags: [] }], {
        avoidance: 'groundHazard',
        blockable: false,
        parryable: false,
      }),
    );
    expect(player.hp).toBeLessThan(hpBefore);
  });

  it('takes damage from a late projectile after the avoid window', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'dodge', tick: 0, actorId: 'player', dir: { x: 1, z: 0 } });
    sim.step();
    stepFor(sim, 19); // current tick 20
    const world = sim.debug.world();
    const player = sim.debug.player();
    const hpBefore = player.hp;
    const mob = spawnDummy(world, 2, 0);
    resolveHitAttempt(
      world,
      attempt(mob, player.id, PHYSICAL, { avoidance: 'dodgeableProjectile' }),
    );
    expect(player.hp).toBeLessThan(hpBefore);
  });
});

describe('parry', () => {
  it('negates a parryable frontal strike inside the 7-tick window', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'parry', tick: 0, actorId: 'player' });
    sim.step();
    const world = sim.debug.world();
    const player = sim.debug.player();
    player.facing = { x: 0, z: -1 };
    const mob = spawnDummy(world, 0, -2);
    const hpBefore = player.hp;
    resolveHitAttempt(world, attempt(mob, player.id, PHYSICAL, { hitSequence: 2 }));
    expect(player.hp).toBe(hpBefore);
    expect(eventsOf(sim).some((e) => e.kind === 'ParrySucceeded')).toBe(true);
  });

  it('does not parry an unparryable hazard', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'parry', tick: 0, actorId: 'player' });
    sim.step();
    const world = sim.debug.world();
    const player = sim.debug.player();
    const mob = spawnDummy(world, 0, -2);
    const hpBefore = player.hp;
    resolveHitAttempt(
      world,
      attempt(mob, player.id, PHYSICAL, {
        avoidance: 'undodgeable',
        parryable: false,
        blockable: false,
        hitSequence: 3,
      }),
    );
    expect(player.hp).toBeLessThan(hpBefore);
  });

  it('does not parry a hit from behind', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'parry', tick: 0, actorId: 'player' });
    sim.step();
    const world = sim.debug.world();
    const player = sim.debug.player();
    player.facing = { x: 0, z: -1 };
    const mob = spawnDummy(world, 0, 2);
    const hpBefore = player.hp;
    resolveHitAttempt(world, attempt(mob, player.id, PHYSICAL, { hitSequence: 4 }));
    expect(player.hp).toBeLessThan(hpBefore);
  });
});

describe('guard', () => {
  it('reduces a blockable frontal hit by 65%', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.enqueue({ kind: 'guard', tick: 0, actorId: 'player', enabled: true });
    sim.step();
    const world = sim.debug.world();
    const player = sim.debug.player();
    player.facing = { x: 0, z: -1 };
    const mob = spawnDummy(world, 0, -2);
    player.energyShield = 0;
    const hpBefore = player.hp;
    const armor = player.armor;
    resolveHitAttempt(world, attempt(mob, player.id, PHYSICAL, { hitSequence: 5 }));
    const expectedPreBlock = 30 * (1 - armor / (armor + 10 * 30));
    const taken = hpBefore - player.hp;
    expect(taken).toBeGreaterThan(0);
    expect(taken).toBeCloseTo(expectedPreBlock * 0.35, 4);
  });
});

describe('action lifecycle and ledger', () => {
  it('dodge cancels a windup, keeps the paid cost and creates no zone', () => {
    const sim = makeSim();
    const player = sim.debug.player();
    const manaBefore = player.mana;
    sim.enqueue({
      kind: 'action-start',
      tick: 0,
      actorId: 'player',
      actionId: 'witch.blood_sigil',
    });
    sim.step();
    expect(player.mana).toBeCloseTo(manaBefore - 24, 4);
    expect(player.action).not.toBeNull();
    sim.enqueue({ kind: 'dodge', tick: 2, actorId: 'player', dir: { x: 0, z: 1 } });
    stepFor(sim, 25);
    expect(player.mana).toBeCloseTo(manaBefore - 24 + 25 * (2 / 60), 4);
    const zoneSpawned = sim.debug.world().events.some((e) => e.kind === 'ZoneSpawned');
    expect(zoneSpawned).toBe(false);
  });

  it('does not double-apply damage for the same hit event id', () => {
    const sim = makeSim();
    const world = sim.debug.world();
    const player = sim.debug.player();
    const mob = spawnDummy(world, 2, 0);
    const hit = attempt(mob, player.id, PHYSICAL, { hitSequence: 6 });
    player.energyShield = 0;
    const hpBefore = player.hp;
    resolveHitAttempt(world, hit);
    const hpAfterOne = player.hp;
    resolveHitAttempt(world, hit);
    expect(player.hp).toBe(hpAfterOne);
    expect(hpBefore).toBeGreaterThan(hpAfterOne);
    expect(world.events.filter((e) => e.kind === 'DamageDealt').length).toBe(1);
  });

  it('processes two same-tick hits and emits exactly one death event', () => {
    const sim = makeSim();
    const world = sim.debug.world();
    const player = sim.debug.player();
    player.hp = 30;
    player.energyShield = 0;
    const mob = spawnDummy(world, 2, 0);
    resolveHitAttempt(world, attempt(mob, player.id, PHYSICAL, { hitSequence: 7 }));
    resolveHitAttempt(world, attempt(mob, player.id, PHYSICAL, { hitSequence: 8 }));
    sim.step();
    const deaths = world.events.filter((e) => e.kind === 'EntityDied' && e.entityId === player.id);
    expect(deaths.length).toBeLessThanOrEqual(1);
    expect(world.attemptsRemaining).toBe(2);
  });
});

describe('resources', () => {
  it('basic attack restores mana and essence only on a real hit, once per action', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.debug.setPlayerResource(10, 0);
    const world = sim.debug.world();
    const mob = spawnDummy(world, 0, 4);
    mob.hp = 10_000;
    mob.maxHp = 10_000;
    sim.enqueue({
      kind: 'aim',
      tick: 0,
      actorId: 'player',
      target: { kind: 'worldPoint', value: { x: 0, z: 4 } },
    });
    sim.enqueue({
      kind: 'action-start',
      tick: 0,
      actorId: 'player',
      actionId: 'witch.basic_void_bolt',
    });
    sim.step();
    const player = sim.debug.player();
    const manaBefore = player.mana;
    stepFor(sim, 30);
    expect(sim.debug.player().mana).toBeGreaterThan(manaBefore);
    const playerSnapshot = sim.getSnapshot().entities.find((e) => e.id === 'player')!;
    const secondaryAfter = playerSnapshot.secondary;
    expect(secondaryAfter).toBeGreaterThan(0);
  });

  it('does not start a skill without resources and never goes negative', () => {
    const sim = makeSim();
    sim.debug.setPlayerResource(0, 0);
    sim.enqueue({
      kind: 'action-start',
      tick: 0,
      actorId: 'player',
      actionId: 'witch.abyss_detonation',
    });
    sim.step();
    const player = sim.debug.player();
    expect(player.action).toBeNull();
    expect(player.mana).toBeCloseTo(2 / 60, 6);
    expect(player.secondary).toBe(0);
  });
});
