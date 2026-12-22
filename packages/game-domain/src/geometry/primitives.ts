import { clamp, type Vec2 } from '../contracts/core';
import {
  sweepCircleAabb,
  sweepCircleCircle,
  type CircleXZ,
  type SweepContactXZ,
} from '@voxkera/engine-terrain';

/** Pure geometry adapter: returned point is the moving centre, time is in [0,1]. */
export function sweepCircleHit(
  from: Vec2,
  to: Vec2,
  radius: number,
  target: CircleXZ,
): SweepContactXZ | null {
  return sweepCircleCircle(from, to, radius, target);
}

/** Game-side collision primitives (COMBAT_SYSTEM §6.1/§12.1). No rigid body. */
export interface AabbObstacle {
  readonly id: string;
  readonly kind: 'box';
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly height: number;
  readonly blocksNav: boolean;
  readonly blocksProjectiles: boolean;
  readonly blocksLineOfSight: boolean;
  readonly lowCover?: boolean;
  readonly destructible: boolean;
  readonly broken: boolean;
}

export interface CircleObstacle {
  readonly id: string;
  readonly kind: 'circle';
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly blocksNav: boolean;
  readonly blocksProjectiles: boolean;
  readonly blocksLineOfSight: boolean;
  readonly lowCover?: boolean;
  readonly destructible: boolean;
  readonly broken: boolean;
}

export type Obstacle = AabbObstacle | CircleObstacle;

export function circleOverlapsCircle(
  ax: number,
  az: number,
  ar: number,
  bx: number,
  bz: number,
  br: number,
): boolean {
  const dx = ax - bx;
  const dz = az - bz;
  const r = ar + br;
  return dx * dx + dz * dz < r * r;
}

export function circleOverlapsObstacle(
  x: number,
  z: number,
  radius: number,
  obstacle: Obstacle,
): boolean {
  if (obstacle.broken) return false;
  if (obstacle.kind === 'circle') {
    return circleOverlapsCircle(x, z, radius, obstacle.x, obstacle.z, obstacle.radius);
  }
  const closestX = clamp(x, obstacle.minX, obstacle.maxX);
  const closestZ = clamp(z, obstacle.minZ, obstacle.maxZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

export function circleIntersectsObstaclePath(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  radius: number,
  obstacle: Obstacle,
): boolean {
  return sweepObstacleContact({ x: x0, z: z0 }, { x: x1, z: z1 }, radius, obstacle) !== null;
}

export function sweepObstacleContact(
  from: Vec2,
  to: Vec2,
  radius: number,
  obstacle: Obstacle,
): SweepContactXZ | null {
  if (obstacle.broken) return null;
  return obstacle.kind === 'circle'
    ? sweepCircleCircle(from, to, radius, obstacle)
    : sweepCircleAabb(from, to, radius, obstacle);
}

export function segmentPointDistance(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  px: number,
  pz: number,
): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) return Math.hypot(px - x0, pz - z0);
  let t = ((px - x0) * dx + (pz - z0) * dz) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x0 + dx * t), pz - (z0 + dz * t));
}

function segmentIntersectsAabb(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  box: { minX: number; minZ: number; maxX: number; maxZ: number },
): boolean {
  // Liang-Barsky clipping.
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dz = z1 - z0;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  return (
    clip(-dx, x0 - box.minX) &&
    clip(dx, box.maxX - x0) &&
    clip(-dz, z0 - box.minZ) &&
    clip(dz, box.maxZ - z0)
  );
}

/** Push a circle out of every overlapping obstacle deterministically (small iterations). */
export function resolveCircle(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly Obstacle[],
): Vec2 {
  let px = x;
  let pz = z;
  for (let iteration = 0; iteration < 3; iteration++) {
    let moved = false;
    for (const obstacle of obstacles) {
      if (obstacle.broken || !obstacle.blocksNav) continue;
      if (obstacle.kind === 'circle') {
        const dx = px - obstacle.x;
        const dz = pz - obstacle.z;
        const minDist = radius + obstacle.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq);
        if (dist < 1e-6) {
          px = obstacle.x + minDist;
          pz = obstacle.z;
        } else {
          px = obstacle.x + (dx / dist) * minDist;
          pz = obstacle.z + (dz / dist) * minDist;
        }
        moved = true;
        continue;
      }
      const closestX = clamp(px, obstacle.minX, obstacle.maxX);
      const closestZ = clamp(pz, obstacle.minZ, obstacle.maxZ);
      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radius * radius) continue;
      if (distSq > 1e-9) {
        const dist = Math.sqrt(distSq);
        px = closestX + (dx / dist) * radius;
        pz = closestZ + (dz / dist) * radius;
      } else {
        // Center inside the box: eject along the shallowest axis.
        const toLeft = px - obstacle.minX;
        const toRight = obstacle.maxX - px;
        const toTop = pz - obstacle.minZ;
        const toBottom = obstacle.maxZ - pz;
        const min = Math.min(toLeft, toRight, toTop, toBottom);
        if (min === toLeft) px = obstacle.minX - radius;
        else if (min === toRight) px = obstacle.maxX + radius;
        else if (min === toTop) pz = obstacle.minZ - radius;
        else pz = obstacle.maxZ + radius;
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x: px, z: pz };
}

export function hasLineOfSight(
  from: Vec2,
  to: Vec2,
  obstacles: readonly Obstacle[],
  options?: { overLowCover?: boolean; ignoreId?: string },
): boolean {
  for (const obstacle of obstacles) {
    if (obstacle.broken || !obstacle.blocksLineOfSight) continue;
    if ((options?.overLowCover && obstacle.lowCover) || obstacle.id === options?.ignoreId) continue;
    if (obstacle.kind === 'circle') {
      if (
        segmentPointDistance(from.x, from.z, to.x, to.z, obstacle.x, obstacle.z) < obstacle.radius
      ) {
        return false;
      }
    } else if (
      segmentIntersectsAabb(from.x, from.z, to.x, to.z, {
        minX: obstacle.minX,
        minZ: obstacle.minZ,
        maxX: obstacle.maxX,
        maxZ: obstacle.maxZ,
      })
    ) {
      return false;
    }
  }
  return true;
}

export function firstObstacleHit(
  from: Vec2,
  to: Vec2,
  radius: number,
  obstacles: readonly Obstacle[],
): Obstacle | null {
  return firstObstacleContact(from, to, radius, obstacles)?.obstacle ?? null;
}

export interface ObstacleContact extends SweepContactXZ {
  readonly obstacle: Obstacle;
}

/** Earliest surface contact, with lexicographic obstacle ID for exact ties. */
export function firstObstacleContact(
  from: Vec2,
  to: Vec2,
  radius: number,
  obstacles: readonly Obstacle[],
): ObstacleContact | null {
  let nearest: ObstacleContact | null = null;
  for (const obstacle of obstacles) {
    if (obstacle.broken || !obstacle.blocksProjectiles) continue;
    const contact = sweepObstacleContact(from, to, radius, obstacle);
    if (
      contact &&
      (!nearest ||
        contact.time < nearest.time ||
        (contact.time === nearest.time && obstacle.id < nearest.obstacle.id))
    )
      nearest = { ...contact, obstacle };
  }
  return nearest;
}

export function obstacleCenter(obstacle: Obstacle): Vec2 {
  if (obstacle.kind === 'circle') return { x: obstacle.x, z: obstacle.z };
  return { x: (obstacle.minX + obstacle.maxX) / 2, z: (obstacle.minZ + obstacle.maxZ) / 2 };
}

/** Deterministic axis swap for 0/90/180/270 placement rotation. */
export function rotatedFootprint(
  width: number,
  depth: number,
  rotationY: number,
): { width: number; depth: number } {
  const normalized = ((Math.round(rotationY / 90) % 4) + 4) % 4;
  return normalized % 2 === 0 ? { width, depth } : { width: depth, depth: width };
}
