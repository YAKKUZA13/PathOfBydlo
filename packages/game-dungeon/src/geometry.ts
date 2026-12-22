import { templateForDungeon, encounterBatches, encounterCount } from '@arpg/game-domain';
import {
  circleOverlapsObstacle,
  resolveCircle,
  type AabbObstacle,
  type CircleObstacle,
  type CompiledObstacle,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type Obstacle,
  type SpawnZoneDefinition,
  type Vec2,
} from '@arpg/game-domain';

export interface ObstacleSource {
  readonly obstacle: Obstacle;
  readonly compiled: CompiledObstacle;
}

/** Give each resident a clear, stable position, including groups sharing a zone. */
export function placeResidents(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
  zones: readonly SpawnZoneDefinition[],
  obstacles: readonly Obstacle[],
): ReadonlyMap<string, readonly Vec2[]> {
  const positions = new Map<string, Vec2[]>();
  const occupied: (Vec2 & { radius: number })[] = [];
  const spacing = 0.55;
  for (const encounter of definition.encounters) {
    const zone = zones.find((candidate) => candidate.id === encounter.spawnZoneId);
    const count = encounterCount(encounter);
    // Reserve clearance for the largest member, including reinforcements.
    const radius = Math.max(
      ...encounterBatches(encounter).map((b) => catalog.mobs[b.mobId]?.radius ?? 0),
    );
    if (!zone || !radius) continue;

    const points: Vec2[] = [];
    const maxOffset = Math.floor(zone.radius / spacing);
    for (let row = -maxOffset; row <= maxOffset; row++) {
      for (let col = -maxOffset; col <= maxOffset; col++) {
        const x = col * spacing;
        const z = row * spacing;
        if (Math.hypot(x, z) + radius <= zone.radius) points.push({ x, z });
      }
    }
    points.sort((a, b) => a.x ** 2 + a.z ** 2 - (b.x ** 2 + b.z ** 2));
    const selected: Vec2[] = [];
    for (const offset of points) {
      if (selected.length >= count) break;
      const { x, z } = { x: zone.x + offset.x, z: zone.z + offset.z };
      if (obstacles.some((o) => o.blocksNav && circleOverlapsObstacle(x, z, radius + 0.1, o)))
        continue;
      if (
        occupied.some((other) => Math.hypot(x - other.x, z - other.z) < radius + other.radius + 0.1)
      )
        continue;
      selected.push({ x, z });
      occupied.push({ x, z, radius });
    }
    positions.set(encounter.id, selected);
  }
  return positions;
}

/**
 * Converts authored fixed geometry + placements into gameplay obstacles.
 * Buildings stay RecipeV3 visuals; gameplay uses these declared colliders.
 */
export function buildObstacleSources(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): ObstacleSource[] {
  const template = templateForDungeon(definition, catalog);
  if (!template) return [];
  const sources: ObstacleSource[] = [];

  for (const wall of template.fixedWalls) {
    const minX = wall.x - wall.width / 2;
    const maxX = wall.x + wall.width / 2;
    const minZ = wall.z - wall.depth / 2;
    const maxZ = wall.z + wall.depth / 2;
    const obstacle: AabbObstacle = {
      id: `fixed:${wall.id}`,
      kind: 'box',
      minX,
      minZ,
      maxX,
      maxZ,
      height: wall.height,
      blocksNav: wall.blocksNav,
      blocksProjectiles: true,
      blocksLineOfSight: wall.blocksLineOfSight,
      destructible: false,
      broken: false,
    };
    sources.push({
      obstacle,
      compiled: {
        id: `fixed:${wall.id}`,
        placementId: `fixed:${wall.id}`,
        prefabId: wall.prefabId,
        shape: 'box',
        x: wall.x,
        z: wall.z,
        width: wall.width,
        depth: wall.depth,
        radius: 0,
        height: wall.height,
        rotationY: 0,
        blocksNav: wall.blocksNav,
        blocksProjectiles: true,
        blocksLineOfSight: wall.blocksLineOfSight,
      },
    });
  }

  for (const placement of definition.placements) {
    const prefab = catalog.prefabs[placement.prefabId];
    if (!prefab) continue;
    const rotation = ((Math.round(placement.rotationY / 90) % 4) + 4) % 4;
    const swapped = rotation % 2 === 1;
    const width = swapped ? prefab.collider.depth : prefab.collider.width;
    const depth = swapped ? prefab.collider.width : prefab.collider.depth;
    const x = placement.position[0];
    const z = placement.position[2];
    const destructible = prefab.destructible;
    const compiledBase = {
      id: `placement:${placement.id}`,
      placementId: placement.id,
      prefabId: placement.prefabId,
      height: prefab.collider.height,
      rotationY: placement.rotationY,
      blocksNav: prefab.blocksNav,
      blocksProjectiles: prefab.blocksProjectiles,
      blocksLineOfSight: prefab.blocksLineOfSight,
      destructible,
    };

    if (prefab.collider.shape === 'circle') {
      const radius = swapped ? prefab.collider.radius : prefab.collider.radius;
      const obstacle: CircleObstacle = {
        id: `placement:${placement.id}`,
        kind: 'circle',
        x,
        z,
        radius,
        height: prefab.collider.height,
        blocksNav: prefab.blocksNav,
        blocksProjectiles: prefab.blocksProjectiles,
        blocksLineOfSight: prefab.blocksLineOfSight,
        destructible: Boolean(destructible),
        broken: false,
      };
      sources.push({
        obstacle,
        compiled: {
          ...compiledBase,
          shape: 'circle',
          x,
          z,
          width: radius * 2,
          depth: radius * 2,
          radius,
        },
      });
    } else {
      const obstacle: AabbObstacle = {
        id: `placement:${placement.id}`,
        kind: 'box',
        minX: x - width / 2,
        minZ: z - depth / 2,
        maxX: x + width / 2,
        maxZ: z + depth / 2,
        height: prefab.collider.height,
        blocksNav: prefab.blocksNav,
        blocksProjectiles: prefab.blocksProjectiles,
        blocksLineOfSight: prefab.blocksLineOfSight,
        destructible: Boolean(destructible),
        broken: false,
      };
      sources.push({
        obstacle,
        compiled: {
          ...compiledBase,
          shape: 'box',
          x,
          z,
          width,
          depth,
          radius: 0,
        },
      });
    }
  }

  return sources;
}

export function obstaclesOf(
  sources: readonly ObstacleSource[],
  brokenIds?: ReadonlySet<string>,
): Obstacle[] {
  return sources.map((source) => {
    if (!source.obstacle.destructible || !brokenIds?.has(source.obstacle.id))
      return source.obstacle;
    return { ...source.obstacle, broken: true };
  });
}

export function placedFootprintInside(
  x: number,
  z: number,
  width: number,
  depth: number,
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
): boolean {
  return (
    x - width / 2 >= bounds.minX &&
    x + width / 2 <= bounds.maxX &&
    z - depth / 2 >= bounds.minZ &&
    z + depth / 2 <= bounds.maxZ
  );
}

/** Push a spawn point out of solid geometry (used only for diagnostics). */
export function safeSpawn(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly Obstacle[],
): { x: number; z: number } {
  return resolveCircle(x, z, radius, obstacles);
}
