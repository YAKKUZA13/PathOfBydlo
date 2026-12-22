import { describe, expect, it } from 'vitest';
import { pursuitTrials } from '../../scripts/gameplay-pursuit';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { defaultBuildFor } from '@arpg/game-domain';
import { ValidationPlayer, spawnMobEntity, updateAi, updateMovement } from '@arpg/game-simulation';

describe('ranged pursuit', () => {
  it('gives both melee classes actual hits against both shooters in five layouts', () => {
    const trials = [...pursuitTrials()];
    expect(trials).toHaveLength(20);
    for (const row of trials) {
      const context = JSON.stringify(row);
      expect(row.firstReach, context).not.toBeNull();
      expect(row.firstHit, context).not.toBeNull();
      expect(row.firstHit!, context).toBeGreaterThanOrEqual(row.firstReach!);
      expect(row.blindShots, context).toBe(0);
      expect(row.movingWindupTicks, context).toBe(0);
      expect(row.maxTravel, context).toBeLessThanOrEqual(5.001);
      expect(row.maxStuck, context).toBeLessThan(60);
      if (row.scene === 'corner') expect(row.side, context).toBeGreaterThan(0.1);
      if (row.scene === 'return') expect(row.returnTick!, context).toBeLessThan(240);
    }
  });
  it.each(['knight', 'druid'] as const)(
    'keeps %s in reach against a stationary target',
    (classId) => {
      const s = makeSim({ build: defaultBuildFor(catalog, classId) });
      s.debug.teleportPlayer(0, 0);
      const m = spawnMobEntity(s.debug.world(), 'crypt-channeler', 'test', 1.5, 0);
      const { dungeon, build } = s.setUp;
      const current = new ValidationPlayer(dungeon, build);
      const control = new ValidationPlayer(dungeon, build, 'control');
      const movement = (bot: ValidationPlayer) =>
        bot.commands(s.getSnapshot(), 0).find((c) => c.kind === 'move')!.dir;
      expect(movement(control).x).toBeLessThan(0);
      expect(movement(current)).toEqual({ x: 0, z: 0 });
      m.x = 4;
      expect(movement(current).x).toBeGreaterThan(0);
      s.dispose();
    },
  );
  it('anchors a wave shooter to its group rather than the current target', () => {
    const s = makeSim(),
      w = s.debug.world();
    const group = w.dungeon.encounters[0]!;
    const { x, z, radius } = group.spawnZone;
    const m = spawnMobEntity(w, 'crypt-channeler', group.encounterId, x + 1, z);
    expect(m.ai!.post).toMatchObject({
      home: { x: x + 1, z },
      center: { x, z },
      radius: Math.max(5, radius + 2),
    });
    s.dispose();
  });
  it('cancels a committed windup when cover breaks sight and reacquires after emergence', () => {
    const s = makeSim(),
      w = s.debug.world();
    s.debug.teleportPlayer(-3, 0);
    const m = spawnMobEntity(w, 'crypt-channeler', 'test', 4, 0);
    m.ai!.nextDecisionTick = 0;
    m.vx = 2;
    s.step();
    expect(m.action?.skillId).toBe('mob.crypt_channeler_bolt');
    expect(m.x).toBe(4);
    const id = m.action!.instanceId;
    w.obstacles.push({
      id: 'screen',
      kind: 'box',
      minX: 0,
      maxX: 1,
      minZ: -2,
      maxZ: 2,
      height: 3,
      broken: false,
      blocksLineOfSight: true,
      blocksProjectiles: true,
      blocksNav: true,
      destructible: false,
    });
    expect(s.step().events).toContainEqual(
      expect.objectContaining({
        kind: 'ActionCancelled',
        reason: 'lost-sight',
        actionInstanceId: id,
      }),
    );
    for (let i = 0; i < 40; i++) s.step();
    expect(m.action).toBeNull();
    expect(s.debug.entities().some((e) => e.kind === 'projectile')).toBe(false);
    w.obstacles.pop();
    let resumed = false;
    for (let i = 0; i < 160 && !resumed; i++)
      resumed = s.step().events.some((e) => e.kind === 'ActionStarted' && e.actorId === m.id);
    expect(resumed).toBe(true);
    s.dispose();
  });
  it('bounds voluntary movement even between decisions without teleporting after knockback', () => {
    const s = makeSim(),
      w = s.debug.world();
    const m = spawnMobEntity(w, 'rime-sentry', 'test', 0, 0);
    const post = m.ai!.post!;
    m.x = post.radius - 0.005;
    m.vx = 4;
    m.moveIntent = { x: 1, z: 0 };
    updateMovement(w);
    expect(m.x).toBeCloseTo(post.radius);
    m.x = post.radius + 2;
    updateAi(w);
    updateMovement(w);
    expect(m.x).toBeGreaterThan(post.radius + 1.8);
    expect(m.moveIntent.x).toBeLessThan(0);
    s.dispose();
  });
});
