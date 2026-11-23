import { describe, expect, it } from 'vitest';
import {
  firstObstacleHit,
  firstObstacleContact,
  NavGrid,
  circleIntersectsObstaclePath,
  SpatialHash,
  type AabbObstacle,
} from '../src/index';
import { moveWithCollision } from '../../game-simulation/src/world';
import type { SimWorld } from '../../game-simulation/src/state';

const box = (id: string, minX: number, maxX: number, minZ = -1, maxZ = 1): AabbObstacle => ({
  id,
  kind: 'box',
  minX,
  maxX,
  minZ,
  maxZ,
  height: 2,
  blocksNav: true,
  blocksProjectiles: true,
  blocksLineOfSight: true,
  destructible: false,
  broken: false,
});
const world = (obstacles: AabbObstacle[]) =>
  ({ obstacles, bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 } }) as unknown as SimWorld;

describe('surface-ordered swept collision', () => {
  it('chooses first surface rather than nearest obstacle centre', () => {
    const obstacles = [box('first-surface', 2, 9), box('nearer-centre', 4, 4.2)];
    expect(firstObstacleHit({ x: 0, z: 0 }, { x: 10, z: 0 }, 0, obstacles)?.id).toBe(
      'first-surface',
    );
    expect(firstObstacleContact({ x: 0, z: 0 }, { x: 10, z: 0 }, 0, obstacles)?.time).toBeCloseTo(
      0.2,
    );
  });
  it('resolves exact-time ties by id independent of obstacle insertion order', () => {
    const obstacles = [box('b', 2, 3), box('a', 2, 4)];
    expect(firstObstacleHit({ x: 0, z: 0 }, { x: 10, z: 0 }, 0.1, obstacles)?.id).toBe('a');
    expect(firstObstacleHit({ x: 0, z: 0 }, { x: 10, z: 0 }, 0.1, obstacles.reverse())?.id).toBe(
      'a',
    );
  });
  it('does not invent contacts at expanded-box corners', () => {
    expect(circleIntersectsObstaclePath(-0.9, -0.9, -0.8, -0.8, 1, box('corner', 0, 1, 0, 1))).toBe(
      false,
    );
  });
  it('prevents crossing a thin wall and preserves sliding along it', () => {
    const actor = { x: 0, z: 0, radius: 0.2 };
    const result = moveWithCollision(world([box('thin', 0.9, 1.1, -10, 10)]), actor, 2, 1);
    expect(result.blocked).toBe(true);
    expect(actor.x).toBeCloseTo(0.7, 5);
    expect(actor.z).toBeCloseTo(1, 5);
  });
  it('allows movement away from contact and ignores nonblocking geometry', () => {
    const actor = { x: 0.7, z: 0, radius: 0.2 };
    moveWithCollision(world([box('thin', 0.9, 1.1)]), actor, -1, 0);
    expect(actor.x).toBeCloseTo(-0.3);
    const passable = { ...box('decoration', 0.9, 1.1), blocksNav: false };
    const free = { x: 0, z: 0, radius: 0.2 };
    expect(moveWithCollision(world([passable]), free, 2, 0).blocked).toBe(false);
    expect(free.x).toBe(2);
  });
  it('stops at two-wall corners regardless of obstacle order', () => {
    const obstacles = [box('vertical', 0.9, 1.1, -10, 10), box('horizontal', -10, 10, 0.9, 1.1)];
    const a = { x: 0, z: 0, radius: 0.2 },
      b = { ...a };
    moveWithCollision(world(obstacles), a, 3, 3);
    moveWithCollision(world([...obstacles].reverse()), b, 3, 3);
    expect(a).toEqual(b);
    expect(a.x).toBeCloseTo(0.7, 5);
    expect(a.z).toBeCloseTo(0.7, 5);
  });
});

describe('overlapping dynamic navigation occupancy', () => {
  it('removing one obstacle leaves overlapping obstacle cells blocked', () => {
    const a = box('removed', 1, 3, 1, 3),
      b = box('retained', 2, 4, 1, 3);
    const nav = NavGrid.build({ minX: 0, minZ: 0, maxX: 5, maxZ: 5 }, 1, [a, b], 0.2);
    expect(nav.isBlockedCell(2, 1)).toBe(true);
    nav.setObstacleBlocked(a, false, 0.2);
    expect(nav.isBlockedCell(2, 1)).toBe(true);
    expect(nav.isBlockedCell(1, 1)).toBe(false);
    nav.setObstacleBlocked(b, false, 0.2);
    expect(nav.isBlockedCell(2, 1)).toBe(false);
  });
  it('preserves static occupancy and handles duplicate updates atomically', () => {
    const a = box('one', 1, 3, 1, 3);
    const nav = NavGrid.build(
      { minX: 0, minZ: 0, maxX: 5, maxZ: 5 },
      1,
      [a],
      0.2,
      (x, z) => x < 2 && z < 2,
    );
    nav.setObstacleBlocked(a, true, 0.2);
    nav.setObstacleBlocked(a, false, 0.2);
    nav.setObstacleBlocked(a, false, 0.2);
    expect(nav.isBlockedCell(1, 1)).toBe(true);
    expect(nav.isBlockedCell(2, 2)).toBe(false);
  });
});

it('uses a deterministic bounded shared broadphase', () => {
  const hash = new SpatialHash();
  hash.insert({ id: 'b', x: 0, z: 0, radius: 1 });
  hash.insert({ id: 'a', x: 1, z: 0, radius: 1 });
  expect(hash.query(0, 0, 1).map((item) => item.id)).toEqual(['a', 'b']);
  expect(() => hash.insert({ id: 'invalid', x: NaN, z: 0, radius: 1 })).toThrow();
});
