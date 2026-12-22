import {
  circleOverlapsObstacle,
  resolveCircle,
  sweepObstacleContact,
  type AabbObstacle,
  type CircleObstacle,
  type CompiledObstacle,
  type ContentCatalog,
  type CompiledDungeon,
  type Obstacle,
} from '@arpg/game-domain';
import type { SimWorld } from './state';

/** Runtime obstacle list: compiled geometry + dynamic gates + broken destructibles. */
export function buildRuntimeObstacles(
  dungeon: CompiledDungeon,
  catalog: ContentCatalog,
): Obstacle[] {
  return dungeon.obstacles.map((compiled) => {
    const obstacle = compiledToObstacle(compiled);
    // Only authored low cover, never short walls, gates or breakable pillars.
    return !obstacle.destructible &&
      compiled.height <= 1.4 &&
      catalog.prefabs[compiled.prefabId]?.kind === 'cover'
      ? { ...obstacle, lowCover: true }
      : obstacle;
  });
}

export function compiledToObstacle(compiled: CompiledObstacle): Obstacle {
  if (compiled.shape === 'circle') {
    const circle: CircleObstacle = {
      id: compiled.id,
      kind: 'circle',
      x: compiled.x,
      z: compiled.z,
      radius: compiled.radius,
      height: compiled.height,
      blocksNav: compiled.blocksNav,
      blocksProjectiles: compiled.blocksProjectiles,
      blocksLineOfSight: compiled.blocksLineOfSight,
      destructible: Boolean(compiled.destructible),
      broken: false,
    };
    return circle;
  }
  const box: AabbObstacle = {
    id: compiled.id,
    kind: 'box',
    minX: compiled.x - compiled.width / 2,
    minZ: compiled.z - compiled.depth / 2,
    maxX: compiled.x + compiled.width / 2,
    maxZ: compiled.z + compiled.depth / 2,
    height: compiled.height,
    blocksNav: compiled.blocksNav,
    blocksProjectiles: compiled.blocksProjectiles,
    blocksLineOfSight: compiled.blocksLineOfSight,
    destructible: Boolean(compiled.destructible),
    broken: false,
  };
  return box;
}

export function clampToBounds(
  world: SimWorld,
  x: number,
  z: number,
  radius: number,
): { x: number; z: number } {
  return {
    x: Math.min(Math.max(x, world.bounds.minX + radius), world.bounds.maxX - radius),
    z: Math.min(Math.max(z, world.bounds.minZ + radius), world.bounds.maxZ - radius),
  };
}

export function moveWithCollision(
  world: SimWorld,
  entity: { x: number; z: number; radius: number },
  dx: number,
  dz: number,
): { movedX: number; movedZ: number; blocked: boolean } {
  const startX = entity.x;
  const startZ = entity.z;
  // Depenetrate only the starting configuration; endpoint-only resolution tunnels
  // through thin walls. Remaining displacement is projected along contact tangents.
  const obstacles = world.obstacles.filter((obstacle) => obstacle.blocksNav && !obstacle.broken);
  let position = resolveCircle(entity.x, entity.z, entity.radius, obstacles);
  let remaining = { x: dx, z: dz };
  for (let iteration = 0; iteration < 4; iteration++) {
    if (Math.hypot(remaining.x, remaining.z) < 1e-10) break;
    const to = { x: position.x + remaining.x, z: position.z + remaining.z };
    let first: {
      obstacle: Obstacle;
      contact: NonNullable<ReturnType<typeof sweepObstacleContact>>;
    } | null = null;
    for (const obstacle of obstacles) {
      const contact = sweepObstacleContact(position, to, entity.radius, obstacle);
      if (!contact) continue;
      const inward = remaining.x * contact.normal.x + remaining.z * contact.normal.z;
      // A touching body may slide tangentially or leave a surface freely.
      if (contact.time <= 1e-10 && inward >= -1e-10 && !contact.overlap) continue;
      if (
        !first ||
        contact.time < first.contact.time ||
        (contact.time === first.contact.time && obstacle.id < first.obstacle.id)
      )
        first = { obstacle, contact };
    }
    if (!first) {
      position = to;
      break;
    }
    const { time, point, normal } = first.contact;
    position = { x: point.x + normal.x * 1e-7, z: point.z + normal.z * 1e-7 };
    remaining = { x: remaining.x * (1 - time), z: remaining.z * (1 - time) };
    const inward = remaining.x * normal.x + remaining.z * normal.z;
    if (inward < 0) {
      remaining.x -= normal.x * inward;
      remaining.z -= normal.z * inward;
    }
  }
  const clamped = clampToBounds(world, position.x, position.z, entity.radius);
  entity.x = clamped.x;
  entity.z = clamped.z;
  const movedX = entity.x - startX;
  const movedZ = entity.z - startZ;
  const blocked = Math.hypot(movedX - dx, movedZ - dz) > 1e-4;
  return { movedX, movedZ, blocked };
}

export function positionBlocked(world: SimWorld, x: number, z: number, radius: number): boolean {
  for (const obstacle of world.obstacles) {
    if (obstacle.broken || !obstacle.blocksNav) continue;
    if (circleOverlapsObstacle(x, z, radius, obstacle)) return true;
  }
  return false;
}

export function activateArenaGate(world: SimWorld): void {
  if (world.gateObstacle || !world.gateSpec) return;
  const gate: AabbObstacle = {
    id: 'arena-gate',
    kind: 'box',
    minX: world.gateSpec.x - world.gateSpec.width / 2,
    minZ: world.gateSpec.z - world.gateSpec.depth / 2,
    maxX: world.gateSpec.x + world.gateSpec.width / 2,
    maxZ: world.gateSpec.z + world.gateSpec.depth / 2,
    height: world.gateSpec.height,
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    destructible: false,
    broken: false,
  };
  world.gateObstacle = gate;
  world.obstacles.push(gate);
}

export function deactivateArenaGate(world: SimWorld): void {
  if (!world.gateObstacle) return;
  world.obstacles = world.obstacles.filter((o) => o.id !== 'arena-gate');
  world.gateObstacle = null;
}

export function breakDestructibleObstacle(world: SimWorld, obstacleId: string): void {
  let changed: Obstacle | null = null;
  world.obstacles = world.obstacles.map((obstacle) => {
    if (obstacle.id !== obstacleId) return obstacle;
    changed = { ...obstacle, broken: true };
    return changed;
  });
  if (changed) {
    const start = performance.now();
    world.nav.setObstacleBlocked(changed, false, 0.42);
    world.profile.navUpdateMs = performance.now() - start;
  }
}

/** Continuous steering helper: tries direct direction, then ±45°, ±90°. */
export function chooseSteeringDirection(
  world: SimWorld,
  fromX: number,
  fromZ: number,
  radius: number,
  desired: { x: number; z: number },
  probe = 0.9,
): { x: number; z: number } {
  const angles = [0, 0.785, -0.785, 1.571, -1.571];
  const baseAngle = Math.atan2(desired.x, desired.z);
  for (const offset of angles) {
    const angle = baseAngle + offset;
    const dir = { x: Math.sin(angle), z: Math.cos(angle) };
    const px = fromX + dir.x * probe;
    const pz = fromZ + dir.z * probe;
    if (!positionBlocked(world, px, pz, radius)) return dir;
  }
  return desired;
}

export function distanceToArenaCenter(world: SimWorld, x: number, z: number): number {
  return Math.hypot(x - world.arena.x, z - world.arena.z);
}

export function insideArena(world: SimWorld, x: number, z: number, margin = 0): boolean {
  return distanceToArenaCenter(world, x, z) <= world.arena.radius - margin;
}

export function clampToArena(
  world: SimWorld,
  x: number,
  z: number,
  radius: number,
): { x: number; z: number } {
  const dx = x - world.arena.x;
  const dz = z - world.arena.z;
  const dist = Math.hypot(dx, dz);
  const maxDist = Math.max(0, world.arena.radius - radius);
  if (dist <= maxDist || dist < 1e-6) return { x, z };
  return {
    x: world.arena.x + (dx / dist) * maxDist,
    z: world.arena.z + (dz / dist) * maxDist,
  };
}
