import type { TemplateDefinitionV1 } from '@arpg/game-domain';
import { ASH_COURTYARD_TEMPLATE } from './ash-courtyard';
import { CAMPAIGN_TEMPLATES } from './campaign-dungeons';

/**
 * Templates are approved level shells: bounds, fixed geometry, spawn zones and
 * boss arenas. The author composes inside the shell; they cannot add geometry
 * that the validator has never seen.
 */
export const TEMPLATES: Record<string, TemplateDefinitionV1> = {
  'crypt-small-v1': {
    schemaVersion: 1,
    id: 'crypt-small-v1',
    title: 'Small Crypt',
    themeId: 'crypt',
    bounds: { minX: -22, minZ: -16, maxX: 22, maxZ: 16 },
    floorY: 0,
    startPoint: { x: -18, z: 0 },
    exitPoint: { x: 20, z: 0 },
    spawnZones: [
      { id: 'zone-1', x: -11, z: 0, radius: 4 },
      { id: 'zone-2', x: 2, z: 0, radius: 4.5 },
      { id: 'zone-3', x: 6.5, z: 0, radius: 4 },
    ],
    arenas: [{ id: 'arena-1', x: 17, z: 0, radius: 5 }],
    arenaGates: [{ arenaId: 'arena-1', x: 11.6, z: 0, width: 0.8, depth: 6, height: 3 }],
    fixedWalls: [
      {
        id: 'wall-north',
        prefabId: 'crypt-wall-01',
        x: 0,
        z: -16.5,
        width: 44,
        depth: 1,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'wall-south',
        prefabId: 'crypt-wall-01',
        x: 0,
        z: 16.5,
        width: 44,
        depth: 1,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'wall-west',
        prefabId: 'crypt-wall-01',
        x: -22.5,
        z: 0,
        width: 1,
        depth: 33,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'wall-east',
        prefabId: 'crypt-wall-01',
        x: 22.5,
        z: 0,
        width: 1,
        depth: 33,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'divider-a-north',
        prefabId: 'crypt-wall-01',
        x: -5,
        z: -9.5,
        width: 1,
        depth: 13,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'divider-a-south',
        prefabId: 'crypt-wall-01',
        x: -5,
        z: 9.5,
        width: 1,
        depth: 13,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'divider-b-north',
        prefabId: 'crypt-wall-01',
        x: 11,
        z: -9.5,
        width: 1,
        depth: 13,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
      {
        id: 'divider-b-south',
        prefabId: 'crypt-wall-01',
        x: 11,
        z: 9.5,
        width: 1,
        depth: 13,
        height: 3,
        blocksNav: true,
        blocksLineOfSight: true,
      },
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
    maxEncounters: 4,
    maxMobs: 25,
    maxAliveMobs: 12,
    perimeterWalls: true,
  },
};

for (const [id, title, scale] of [
  ['crypt-wide-v1', 'Широкий склеп', 1.25],
  ['crypt-long-v1', 'Длинный склеп', 1.5],
] as const) {
  const base = TEMPLATES['crypt-small-v1']!;
  TEMPLATES[id] = {
    ...base,
    id,
    title,
    bounds: { ...base.bounds, minX: base.bounds.minX * scale, maxX: base.bounds.maxX * scale },
    startPoint: { x: base.startPoint.x * scale, z: 0 },
    exitPoint: { x: base.exitPoint.x * scale, z: 0 },
    spawnZones: base.spawnZones.map((z) => ({ ...z, x: z.x * scale })),
    arenas: base.arenas.map((a) => ({ ...a, x: a.x * scale })),
    arenaGates: base.arenaGates.map((g) => ({ ...g, x: g.x * scale })),
    fixedWalls: base.fixedWalls.map((w) => ({
      ...w,
      x: w.x * scale,
      width: w.width > 2 ? w.width * scale : w.width,
    })),
    maxPlacements: scale === 1.5 ? 72 : 60,
    maxEncounters: 6,
    maxAliveMobs: 25,
  };
}

TEMPLATES[ASH_COURTYARD_TEMPLATE.id] = ASH_COURTYARD_TEMPLATE;

for (const template of CAMPAIGN_TEMPLATES) TEMPLATES[template.id] = template;
