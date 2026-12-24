import { describe, expect, it, vi } from 'vitest';
import { CONTENT_CATALOG, SEED_DUNGEONS } from '@arpg/game-content';
import { defaultBuildFor, type CombatEvent } from '@arpg/game-domain';
import { spawnMobEntity, startAction, type Simulation } from '../src';
import { makeSim, stepFor } from './helpers';

const widow = 'ember-widow.skill.aimed_volley';
const ranger = 'ranger.shrapnel_volley';
function collect(sim: Simulation, ticks: number) {
  const events: CombatEvent[] = [];
  for (let t = 0; t < ticks; t++) events.push(...sim.step({ checksum: false }).events);
  return events;
}
function fixture(skill: string, dist: number, seed = 42) {
  const boss = skill === widow;
  const sim = makeSim({
    seed,
    runId: 'test',
    dungeon: SEED_DUNGEONS.find((d) => d.id === (boss ? 'ember-vault' : 'crypt-of-ashes'))!,
    build: defaultBuildFor(
      CONTENT_CATALOG,
      boss ? 'knight' : skill === 'witch.blood_sigil' ? 'witch' : 'ranger',
    ),
  });
  const world = sim.debug.world(),
    hero = sim.debug.player();
  let source = hero,
    target = hero;
  if (boss) {
    sim.debug.spawnBossNow();
    source = sim.debug.entities().find((e) => e.kind === 'boss')!;
    source.boss!.nextDecisionTick = 900;
    sim.debug.teleportPlayer(source.x - dist, source.z);
    source.aim = { kind: 'worldPoint', value: { x: hero.x, z: hero.z } };
    hero.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  } else {
    world.obstacles = [];
    sim.debug.teleportPlayer(0, 0);
    target = spawnMobEntity(world, 'ash-stalker', 'test', dist, 0);
    target.ai = null;
    hero.secondary = 50;
    hero.aim = { kind: 'worldPoint', value: { x: dist, z: 0 } };
  }
  expect(startAction(world, source, skill)).toBe(true);
  const id = source.action!.instanceId;
  const direct = (events: CombatEvent[], instance = id) =>
    events.filter(
      (e) =>
        e.kind === 'DamageDealt' && e.actionInstanceId === instance && e.targetId === target.id,
    );
  return { sim, world, source, target, id, direct };
}

describe('per-action projectile contacts', () => {
  for (const skill of [widow, ranger]) {
    it.each([3, 5, 7])(`${skill} resolves one contact at distance %i`, (dist) => {
      const { sim, id, direct } = fixture(skill, dist);
      try {
        const events = collect(sim, 90);
        expect(
          events.filter((e) => e.kind === 'ProjectileSpawned' && e.actionInstanceId === id),
        ).toHaveLength(skill === widow ? 5 : 4);
        expect(direct(events)).toHaveLength(1);
        expect(
          events.filter((e) => e.kind === 'HitResolved' && e.actionInstanceId === id),
        ).toHaveLength(1);
      } finally {
        sim.dispose();
      }
    });
  }
  it('does not reroll burning on the other projectiles and keeps periodic damage', () => {
    const { sim, direct, world } = fixture(widow, 3);
    const burn = vi.spyOn(world.rng, 'chance').mockReturnValueOnce(true);
    try {
      const events = collect(sim, 115);
      expect(burn).toHaveBeenCalledTimes(1);
      expect(direct(events)).toHaveLength(1);
      expect(
        events.filter(
          (e) => e.kind === 'StatusApplied' && e.statusId === 'burning' && e.targetId === 'player',
        ),
      ).toHaveLength(1);
      expect(
        events.filter(
          (e) =>
            e.kind === 'DamageDealt' &&
            e.actionInstanceId === 'dot:burning' &&
            e.targetId === 'player',
        ),
      ).toHaveLength(2);
    } finally {
      burn.mockRestore();
      sim.dispose();
    }
  });
  it.each(['blocked', 'avoided'] as const)(
    '%s first contact protects against later arrows after defense ends',
    (defense) => {
      const { sim, target, id, direct } = fixture(widow, 3);
      try {
        stepFor(sim, 39);
        if (defense === 'blocked')
          sim.enqueue({ kind: 'guard', actorId: 'player', tick: 39, enabled: true });
        else {
          // Isolate one tick of avoidance without moving out of the other trajectories.
          target.dodge = {
            startTick: 36,
            avoidStartTick: 39,
            avoidEndTick: 40,
            endTick: 69,
            startX: target.x,
            startZ: target.z,
            direction: { x: 0, z: 0 },
            blocked: false,
            distanceTravelled: 0,
          };
        }
        const first = collect(sim, 1);
        expect(
          first.find((e) => e.kind === 'HitResolved' && e.actionInstanceId === id),
        ).toMatchObject({ resolution: { result: defense } });
        target.dodge = null;
        sim.enqueue({ kind: 'guard', actorId: 'player', tick: 40, enabled: false });
        const rest = collect(sim, 32);
        expect(direct(rest)).toHaveLength(0);
        expect(rest.some((e) => e.kind === 'HitResolved' && e.actionInstanceId === id)).toBe(false);
      } finally {
        sim.dispose();
      }
    },
  );
  it('lets a volley hit separate targets and a new cast hit the same target again', () => {
    const { sim, source, target, id, world, direct } = fixture(ranger, 5);
    try {
      const second = spawnMobEntity(world, 'ash-stalker', 'test', 5, 1.1);
      second.ai = null;
      const events = collect(sim, 60);
      expect(direct(events)).toHaveLength(1);
      expect(
        events.filter(
          (e) => e.kind === 'DamageDealt' && e.actionInstanceId === id && e.targetId === second.id,
        ),
      ).toHaveLength(1);
      stepFor(sim, 260);
      source.aim = { kind: 'worldPoint', value: { x: target.x, z: target.z } };
      expect(startAction(world, source, ranger)).toBe(true);
      const next = source.action!.instanceId;
      expect(next).not.toBe(id);
      expect(direct(collect(sim, 60), next)).toHaveLength(1);
    } finally {
      sim.dispose();
    }
  });
  it('keeps piercing through three distinct targets', () => {
    const { sim, world, id, target } = fixture('basic', 3);
    try {
      const targets = [
        target,
        ...[5, 7].map((x) => spawnMobEntity(world, 'ash-stalker', 'test', x, 0)),
      ];
      for (const mob of targets) mob.ai = null;
      const events = collect(sim, 60);
      for (const mob of targets)
        expect(
          events.filter(
            (e) => e.kind === 'DamageDealt' && e.actionInstanceId === id && e.targetId === mob.id,
          ),
        ).toHaveLength(1);
    } finally {
      sim.dispose();
    }
  });
  it('still applies the independent pulse limit of a blood sigil', () => {
    const { sim, direct } = fixture('witch.blood_sigil', 3);
    try {
      // Pulses begin one interval after activation. The zone expires before the sixth.
      expect(direct(collect(sim, 210)).map((e) => e.tick)).toEqual([47, 77, 107, 137, 167]);
    } finally {
      sim.dispose();
    }
  });

  it('enforces a smaller zone cap independently of its duration', () => {
    const { sim, source, direct } = fixture('witch.blood_sigil', 3);
    try {
      const action = source.action!;
      action.skill = {
        ...action.skill,
        hit: { ...action.skill.hit!, maxHitsPerTargetPerAction: 2 },
      };
      expect(direct(collect(sim, 210)).map((e) => e.tick)).toEqual([47, 77]);
    } finally {
      sim.dispose();
    }
  });
  it('takes the limit from the actual cast and not from a hardcoded single-hit rule', () => {
    const { sim, source, direct } = fixture(ranger, 3);
    try {
      const action = source.action!;
      action.skill = {
        ...action.skill,
        hit: { ...action.skill.hit!, maxHitsPerTargetPerAction: 2 },
      };
      expect(direct(collect(sim, 60))).toHaveLength(2);
    } finally {
      sim.dispose();
    }
  });
  it('does not spend the volley on immunity or reroll an unsuccessful burn', () => {
    const { sim, target, direct, world } = fixture(widow, 3);
    const burn = vi.spyOn(world.rng, 'chance').mockReturnValueOnce(false);
    try {
      target.immuneUntilTick = 40;
      const events = collect(sim, 100);
      expect(burn).toHaveBeenCalledTimes(1);
      expect(direct(events).map((e) => e.tick)).toEqual([40]);
      expect(
        events.filter(
          (e) => e.kind === 'StatusApplied' && e.statusId === 'burning' && e.targetId === 'player',
        ),
      ).toHaveLength(0);
    } finally {
      burn.mockRestore();
      sim.dispose();
    }
  });
});
