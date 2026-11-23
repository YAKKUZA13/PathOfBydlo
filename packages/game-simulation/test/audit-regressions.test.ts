import { describe, it, expect } from 'vitest';
import { makeSim, stepFor } from './helpers';
import { startAction } from '../src/actions';
import { applyStatusEffect } from '../src/status';
import { spawnMobEntity } from '../src/state';
import { resolveHitAttempt, type HitAttempt } from '../src/combat';
import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import { defaultBuildFor, resolveBuild, validateBuild } from '@arpg/game-domain';

describe('audit behavioral regressions', () => {
  it('expires control before actions and observes reapplication immunity', () => {
    const sim = makeSim();
    const w = sim.debug.world();
    const p = sim.debug.player();
    applyStatusEffect(w, null, p, { statusId: 'frozen', stacks: 1, durationTicks: 3 });
    stepFor(sim, 4);
    expect(p.statuses).toHaveLength(0);
    expect(applyStatusEffect(w, null, p, { statusId: 'frozen', stacks: 1, durationTicks: 3 })).toBe(
      false,
    );
    sim.dispose();
  });
  it('retargets a projectile during windup and removes warning on dodge', () => {
    const sim = makeSim();
    const w = sim.debug.world();
    const p = sim.debug.player();
    w.obstacles = [];
    p.x = 0;
    p.z = 0;
    p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
    startAction(w, p, 'basic');
    p.aim = { kind: 'direction', value: { x: 0, z: 1 } };
    stepFor(sim, 10);
    expect(sim.debug.entities().find((e) => e.projectile)?.projectile?.direction.z).toBeGreaterThan(
      0.99,
    );
    stepFor(sim, 12);
    startAction(w, p, 'witch.blood_sigil');
    sim.enqueue({ kind: 'dodge', tick: sim.currentTick, actorId: 'player', dir: { x: 1, z: 0 } });
    expect(sim.step().events.some((e) => e.kind === 'TelegraphEnded')).toBe(true);
    expect(w.telegraphsActive.size).toBe(0);
    sim.dispose();
  });
  it('explodes at the marked group and pushes targets away', () => {
    const sim = makeSim();
    const w = sim.debug.world();
    const p = sim.debug.player();
    p.x = 0;
    p.z = 0;
    p.critChance = 0;
    w.obstacles = [];
    const a = spawnMobEntity(w, 'ash-stalker', 'test', 6, 0),
      b = spawnMobEntity(w, 'ash-stalker', 'test', 6.5, 0);
    a.hp = 500;
    a.maxHp = 500;
    b.hp = 500;
    b.maxHp = 500;
    applyStatusEffect(w, p, a, { statusId: 'bloodMark', stacks: 3, durationTicks: 100 });
    w.actionRecords.set('test', {
      instanceId: 'test',
      sourceId: p.id,
      skillId: 'witch.abyss_detonation',
      damageMultiplier: 1,
      grantsApplied: new Set(),
      comboTargets: new Set(),
    });
    const hit: HitAttempt = {
      sourceId: p.id,
      targetId: a.id,
      actionInstanceId: 'test',
      skillId: 'witch.abyss_detonation',
      hitSequence: 0,
      damage: [{ type: 'abyss', baseAmount: 1, tags: [] }],
      avoidance: 'undodgeable',
      blockable: false,
      parryable: false,
      staggerPower: 0,
      knockbackDistance: 1,
      hitPoint: { x: 6, z: 0 },
      damageMultiplier: 1,
      critChance: 0,
      critMultiplier: 1.5,
    };
    resolveHitAttempt(w, hit);
    expect(b.hp).toBeLessThan(500);
    expect(a.knockback?.dir.x).toBe(1);
    expect(w.telemetry.comboDamageContribution).toBeGreaterThan(0);
    sim.dispose();
  });
  it('rejects repeated passives, forged schemas, enemy skills and grants split bolt', () => {
    const base = defaultBuildFor(CONTENT_CATALOG, 'witch');
    expect(
      validateBuild(CONTENT_CATALOG, { ...base, passiveIds: ['w.start', 'w.start'] }).some(
        (d) => d.severity === 'error',
      ),
    ).toBe(true);
    expect(validateBuild(CONTENT_CATALOG, {} as never)[0]?.code).toBe('BUILD_SCHEMA');
    expect(
      validateBuild(CONTENT_CATALOG, {
        ...base,
        skillIds: ['boss.mech.sector_slam', 'boss.mech.void_burst', 'boss.mech.radial_shards'],
      }).some((d) => d.code === 'SKILL_NOT_PLAYER'),
    ).toBe(true);
    expect(
      resolveBuild(CONTENT_CATALOG, { ...base, modifierIds: ['mod.skill.split_bolt'] }).basicSkill
        .hit?.volley?.count,
    ).toBe(2);
  });
  it('changes checksum on future-driving intent and accepts catalog fixtures', () => {
    const sim = makeSim();
    const before = sim.getStateHash();
    sim.debug.player().moveIntent = { x: 1, z: 0 };
    expect(sim.getStateHash()).not.toBe(before);
    expect(compileDungeon(CRYPT_OF_ASHES, CONTENT_CATALOG).catalogHash).toBe(
      CONTENT_CATALOG.catalogHash,
    );
    sim.dispose();
  });
});
