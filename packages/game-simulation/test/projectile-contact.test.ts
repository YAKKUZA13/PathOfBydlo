import { describe, it, expect } from 'vitest';
import type { AabbObstacle } from '@arpg/game-domain';
import { updateProjectiles, segmentCircleHit } from '../src/combat';
import { spawnMobEntity, spawnProjectileEntity } from '../src/state';
import { makeSim } from './helpers';

function setup(wallX: number, targetX: number, stopOnWall = true, pierce = false) {
  const sim = makeSim(),
    world = sim.debug.world(),
    player = sim.debug.player();
  player.x = 0;
  player.z = 0;
  world.entities.clear();
  world.entities.set(player.id, player);
  const obstacle: AabbObstacle = {
    id: 'wall',
    kind: 'box',
    minX: wallX,
    maxX: wallX + 0.2,
    minZ: -2,
    maxZ: 2,
    height: 2,
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    destructible: false,
    broken: false,
  };
  world.obstacles = [obstacle];
  const target = spawnMobEntity(world, 'ash-stalker', 'test', targetX, 0);
  const projectile = spawnProjectileEntity(world, player, {
    actionInstanceId: 'test-shot',
    skillId: 'witch.basic',
    direction: { x: 1, z: 0 },
    speed: 600,
    radius: 0.1,
    lifetimeTicks: 60,
    damage: [{ type: 'physical', baseAmount: 20, tags: [] }],
    avoidance: 'dodgeableProjectile',
    blockable: false,
    parryable: false,
    staggerPower: 0,
    knockbackDistance: 0,
    hitSequence: 1,
    pierce,
    stopOnWall,
    maxTargets: pierce ? 10 : 1,
  });
  projectile.x = 0;
  projectile.z = 0;
  return { sim, world, target, projectile };
}

describe('continuous projectile contact ordering', () => {
  it('uses circle entry time rather than closest approach', () => {
    expect(segmentCircleHit(0, 0, 10, 0, 5, 0, 1)).toBeCloseTo(0.4);
    expect(segmentCircleHit(0, 0, 10, 0, 5, 2, 1)).toBeNull();
  });
  it('hits a target before a later wall in the same tick', () => {
    const { sim, world, target, projectile } = setup(5, 2);
    try {
      const hp = target.hp;
      updateProjectiles(world);
      expect(target.hp).toBeLessThan(hp);
      expect(projectile.removed).toBe(true);
    } finally {
      sim.dispose();
    }
  });
  it('does not hit a target behind a wall and stops at actual contact', () => {
    const { sim, world, target, projectile } = setup(2, 5);
    try {
      const hp = target.hp;
      updateProjectiles(world);
      expect(target.hp).toBe(hp);
      expect(projectile.removed).toBe(true);
      expect(projectile.x).toBeCloseTo(1.9);
    } finally {
      sim.dispose();
    }
  });
  it('honors explicit wall traversal and clips piercing hits at a blocking wall', () => {
    const pass = setup(2, 5, false);
    try {
      const hp = pass.target.hp;
      updateProjectiles(pass.world);
      expect(pass.target.hp).toBeLessThan(hp);
    } finally {
      pass.sim.dispose();
    }
    const shot = setup(5, 2, true, true);
    try {
      const behind = spawnMobEntity(shot.world, 'ash-stalker', 'test', 7, 0);
      const hpFront = shot.target.hp,
        hpBehind = behind.hp;
      updateProjectiles(shot.world);
      expect(shot.target.hp).toBeLessThan(hpFront);
      expect(behind.hp).toBe(hpBehind);
      expect(shot.projectile.x).toBeCloseTo(4.9);
    } finally {
      shot.sim.dispose();
    }
  });
});
