import type { FixedWallDefinition, PlacementV1, TemplateDefinitionV1 } from '@arpg/game-domain';

function wall(
  id: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height = 2.8,
): FixedWallDefinition {
  return {
    id,
    prefabId: 'crypt-wall-01',
    x,
    z,
    width,
    depth,
    height,
    blocksNav: true,
    blocksLineOfSight: true,
  };
}

/**
 * West landing → open court or north gallery → forecourt → gate and arena.
 * The south ossuary opens off the east end of the court. Its north wall
 * screens the optional group from both main approaches.
 */
export const ASH_COURTYARD_TEMPLATE: TemplateDefinitionV1 = {
  schemaVersion: 1,
  id: 'ash-courtyard-v1',
  title: 'Пепельный двор',
  themeId: 'crypt',
  bounds: { minX: -22, minZ: -14, maxX: 30, maxZ: 14 },
  floorY: 0,
  startPoint: { x: -18, z: 0 },
  exitPoint: { x: 27, z: 0 },
  spawnZones: [
    { id: 'court-watch', x: -7, z: 0, radius: 2 },
    { id: 'forecourt', x: 7, z: 0, radius: 2.6 },
    { id: 'ossuary', x: 1, z: 9.5, radius: 2.4 },
  ],
  arenas: [{ id: 'arena-1', x: 23, z: 0, radius: 6.3 }],
  arenaGates: [{ arenaId: 'arena-1', x: 16, z: 0, width: 0.9, depth: 6.4, height: 3 }],
  fixedWalls: [
    wall('boundary-north', 4, -14.4, 52, 0.8, 2.15),
    wall('boundary-south', 4, 14.4, 52, 0.8, 2.65),
    wall('boundary-west', -22.4, 0, 0.8, 28.8),
    wall('boundary-east', 30.4, 0, 0.8, 28.8),
    wall('gallery-parapet', -4.5, -4.65, 17, 1.15, 1.55),
    wall('gallery-west-pier', -13, -4.65, 1.65, 1.65, 2.6),
    wall('gallery-east-pier', 4, -4.65, 1.65, 1.65, 2.6),
    wall('ossuary-north', -0.5, 6, 9.8, 1),
    wall('ossuary-west', -5.3, 10.1, 0.9, 8.2, 2.35),
    wall('ossuary-east-pier', 4.4, 6, 1.35, 1.35, 2.45),
    wall('arena-front-north', 16, -5.6, 1.1, 4.8, 3.35),
    wall('arena-front-south', 16, 5.6, 1.1, 4.8, 3.35),
    wall('arena-side-north', 23, -8, 14, 1.2, 3.1),
    wall('arena-side-south', 23, 8, 14, 1.2, 3.1),
  ],
  allowedPrefabIds: [
    'crypt-wall-01',
    'crypt-pillar-01',
    'crypt-pillar-cracked',
    'stone-barricade',
    'crypt-brazier',
    'crypt-rubble',
  ],
  maxPlacements: 48,
  maxEncounters: 6,
  maxMobs: 12,
  maxAliveMobs: 12,
  perimeterWalls: true,
  exploration: {
    bossApproach: { x: 13.3, z: 0 },
    noticeDistance: 8.5,
    optionalSpawnZoneIds: ['ossuary'],
    floorSections: [
      { kind: 'court', x: -7.5, z: 0.4, width: 24, depth: 10 },
      { kind: 'passage', x: -5.5, z: -9.25, width: 28, depth: 5.5 },
      { kind: 'passage', x: -17.5, z: -5.55, width: 4, depth: 1.9 },
      { kind: 'passage', x: 6.5, z: -5.55, width: 4, depth: 1.9 },
      { kind: 'court', x: 10.4, z: 0.4, width: 11.8, depth: 10 },
      { kind: 'passage', x: -12, z: 9.5, width: 11.5, depth: 6.5 },
      { kind: 'chamber', x: -0.4, z: 10, width: 8.9, depth: 7 },
      { kind: 'chamber', x: 23, z: 0, width: 13, depth: 14.6 },
    ],
  },
};

function prop(
  id: string,
  prefabId: string,
  x: number,
  z: number,
  rotationY: PlacementV1['rotationY'] = 0,
): PlacementV1 {
  return { id, prefabId, position: [x, 0, z], rotationY };
}

export const ASH_COURTYARD_PLACEMENTS: readonly PlacementV1[] = [
  prop('landing-brazier-north', 'crypt-brazier', -19, -2.35),
  prop('landing-brazier-south', 'crypt-brazier', -19, 2.35),
  prop('court-column-southwest', 'crypt-pillar-01', -13.1, 3.35),
  prop('court-column-southeast', 'crypt-pillar-cracked', -7.4, 4),
  prop('cloister-column-west', 'crypt-pillar-01', -16.5, 6.6),
  prop('cloister-column-east', 'crypt-pillar-cracked', -8.7, 6.6),
  prop('cloister-ruins', 'crypt-rubble', -16.1, 10.2),
  prop('cloister-ruins-east', 'crypt-rubble', -9, 11.6),
  prop('broken-bench', 'stone-barricade', -1.5, 3.1, 90),
  prop('gallery-cover-west', 'crypt-pillar-cracked', -9, -10.6),
  prop('gallery-cover-east', 'crypt-pillar-01', 1.25, -8.7),
  prop('gallery-lamp-west', 'crypt-brazier', -13, -7.2),
  prop('gallery-lamp-east', 'crypt-brazier', 4, -7.2),
  prop('gallery-stones-west', 'crypt-rubble', -11.9, -12),
  prop('gallery-stones-east', 'crypt-rubble', 2, -11.65),
  prop('ossuary-door-lamp', 'crypt-brazier', 5.6, 7.7),
  prop('ossuary-grave-stones', 'crypt-rubble', -3.1, 10.8),
  prop('arena-lamp-north', 'crypt-brazier', 14.7, -3.6),
  prop('arena-lamp-south', 'crypt-brazier', 14.7, 3.6),
  prop('arena-column-north', 'crypt-pillar-01', 25.8, -5.5),
  prop('arena-column-south', 'crypt-pillar-cracked', 25.8, 5.5),
];
