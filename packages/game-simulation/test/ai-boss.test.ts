import { describe, expect, it } from 'vitest';
import { hasLineOfSight, type DamageComponent } from '@arpg/game-domain';
import { resolveHitAttempt } from '../src/combat';
import { applyStatusEffect } from '../src/status';
import { spawnMobEntity } from '../src/state';
import { eventsOver, makeSim, stepFor } from './helpers';

const PHYSICAL: DamageComponent[] = [{ type: 'physical', baseAmount: 1, tags: [] }];

describe('tactical mob AI', () => {
  it('melee chaser closes distance and attacks', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    const world = sim.debug.world();
    const mob = spawnMobEntity(world, 'ash-stalker', 'test', 8, 0);
    if (mob.ai) mob.ai.nextDecisionTick = 0;
    const startDistance = Math.abs(mob.x - 0);
    const events = eventsOver(sim, 180);
    expect(mob.x).toBeLessThan(startDistance);
    expect(events.some((e) => e.kind === 'ActionStarted' && e.actorId === mob.id)).toBe(true);
  });

  it('ranged kiter keeps its preferred distance instead of hugging the player', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    const world = sim.debug.world();
    const mob = spawnMobEntity(world, 'crypt-channeler', 'test', 2, 0);
    if (mob.ai) mob.ai.nextDecisionTick = 0;
    eventsOver(sim, 120);
    const distance = Math.hypot(mob.x, mob.z);
    expect(distance).toBeGreaterThan(4);
  });

  it('does not attack through a solid wall (no line of sight)', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(-10, 8);
    const world = sim.debug.world();
    // Divider wall sits at x=-5 with doorways at |z| < 3.
    const mob = spawnMobEntity(world, 'crypt-channeler', 'test', 0, 8);
    if (mob.ai) mob.ai.nextDecisionTick = 0;
    const los = hasLineOfSight({ x: mob.x, z: mob.z }, { x: -10, z: 8 }, world.obstacles);
    expect(los).toBe(false);
    const events = eventsOver(sim, 40);
    expect(events.some((e) => e.kind === 'ActionStarted' && e.actorId === mob.id)).toBe(false);
  });
});

describe('boss phases and stagger', () => {
  it('changes phase at most once per tick when HP crosses thresholds', () => {
    const sim = makeSim();
    sim.debug.spawnBossNow();
    sim.step();
    const boss = sim.debug.entity('boss')!;
    const events: string[] = [];
    for (const ratio of [0.62, 0.59, 0.55, 0.24]) {
      boss.hp = boss.maxHp * ratio;
      const result = sim.step();
      for (const event of result.events)
        if (event.kind === 'BossPhaseChanged') events.push(`${event.phase}@${event.tick}`);
    }
    expect(events.map((e) => e.split('@')[0])).toEqual(['2', '3']);
    expect(new Set(events).size).toBe(2);
  });

  it('staggers once at threshold, blocks perma-stun and emits an end event', () => {
    const sim = makeSim();
    sim.debug.spawnBossNow();
    sim.step();
    const world = sim.debug.world();
    const boss = sim.debug.entity('boss')!;
    const player = sim.debug.player();
    player.facing = { x: -1, z: 0 };
    const makeHit = (sequence: number): void => {
      resolveHitAttempt(world, {
        sourceId: player.id,
        targetId: boss.id,
        actionInstanceId: `stagger-test:${sequence}`,
        skillId: 'witch.basic_void_bolt',
        hitSequence: sequence,
        damage: PHYSICAL,
        avoidance: 'dodgeableStrike',
        blockable: false,
        parryable: false,
        staggerPower: 120,
        knockbackDistance: 0,
        hitPoint: { x: boss.x, z: boss.z },
        damageMultiplier: 1,
        critChance: 0,
        critMultiplier: 1.5,
      });
    };
    makeHit(1);
    expect(boss.boss!.staggerUntilTick).toBeGreaterThan(world.tick);
    const staggeredUntil = boss.boss!.staggerUntilTick;
    makeHit(2);
    expect(boss.boss!.staggerUntilTick).toBe(staggeredUntil);
    // Advance past the stagger; the end event fires exactly once.
    let sawEnd = 0;
    for (let i = 0; i < 130; i++) {
      for (const event of sim.step().events) if (event.kind === 'BossStaggerEnded') sawEnd += 1;
      if (world.tick > staggeredUntil) break;
    }
    expect(sawEnd).toBe(1);
    // Immunity prevents an immediate second stagger.
    makeHit(3);
    expect(boss.boss!.staggerUntilTick).toBe(staggeredUntil);
  });

  it('emits a telegraph before the boss active tick and ends it on activation', () => {
    const sim = makeSim();
    sim.debug.spawnBossNow();
    sim.debug.teleportPlayer(15, 0);
    const boss = sim.debug.entity('boss')!;
    const events = eventsOver(sim, 120);
    const started = events.find((e) => e.kind === 'TelegraphStarted');
    const ended = events.find((e) => e.kind === 'TelegraphEnded');
    expect(started).toBeDefined();
    expect(ended).toBeDefined();
    if (started?.kind === 'TelegraphStarted' && ended?.kind === 'TelegraphEnded') {
      expect(started.endTick).toBeLessThanOrEqual(ended.tick);
      expect(started.radius).toBeGreaterThan(0);
    }
    expect(boss.boss).not.toBeNull();
  });
});

describe('status caps', () => {
  it('caps stacks at the catalog maximum through direct applications', () => {
    const sim = makeSim();
    const world = sim.debug.world();
    const player = sim.debug.player();
    const mob = spawnMobEntity(world, 'ash-stalker', 'test', 2, 0);
    for (let i = 0; i < 10; i++) {
      applyStatusEffect(world, player, mob, {
        statusId: 'bleeding',
        stacks: 2,
        durationTicks: 9999,
      });
    }
    const bleeding = mob.statuses.find((s) => s.statusId === 'bleeding');
    expect(bleeding?.stacks).toBe(5);
    expect(bleeding?.remainingTicks).toBeLessThanOrEqual(180);
  });

  it('never freezes a boss', () => {
    const sim = makeSim();
    sim.debug.spawnBossNow();
    sim.step();
    const world = sim.debug.world();
    const boss = sim.debug.entity('boss')!;
    const player = sim.debug.player();
    applyStatusEffect(world, player, boss, { statusId: 'frozen', stacks: 1, durationTicks: 60 });
    expect(boss.statuses.find((s) => s.statusId === 'frozen')).toBeUndefined();
  });
});

describe('map rules', () => {
  it('periodic hazard spawns a bounded danger zone', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(-18, 0);
    const events = eventsOver(sim, 430);
    const zones = events.filter((e) => e.kind === 'ZoneSpawned');
    expect(zones.length).toBeGreaterThanOrEqual(1);
    const hazard = zones.find(
      (e) => e.kind === 'ZoneSpawned' && e.actionInstanceId.startsWith('rule:hazard'),
    );
    expect(hazard).toBeDefined();
    if (hazard?.kind === 'ZoneSpawned') {
      expect(hazard.radius).toBeLessThanOrEqual(4);
      expect(hazard.danger).toBe(true);
    }
  });

  it('on-kill zones respect maxSpawnsPerEncounter even with many deaths in one tick', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(-11, 0);
    eventsOver(sim, 2);
    const mobs = sim.debug.entities().filter((e) => e.kind === 'mob' && !e.dead);
    for (const mob of mobs) sim.debug.kill(mob.id);
    const events = eventsOver(sim, 2);
    const zones = events.filter(
      (e) => e.kind === 'ZoneSpawned' && e.actionInstanceId.startsWith('rule:onkill'),
    );
    expect(zones.length).toBeLessThanOrEqual(1);
  });
});
