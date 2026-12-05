import {
  hashData,
  Rng,
  type CompiledDungeon,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type DungeonFloorSection,
  type ExpeditionRoom,
  type FixedWallDefinition,
  type TemplateDefinitionV1,
} from '@arpg/game-domain';
import { compileDungeon } from './compile';
import { createExpeditionLayout } from './expedition-layout';

export const EXPEDITION_THEMES = {
  glacier: {
    title: 'Ледяные галереи',
    boss: 'frost-warden',
    mobs: ['rime-sentry', 'ash-stalker', 'crypt-channeler'],
    wideCorridors: true,
  },
  furnace: {
    title: 'Пепельные тоннели',
    boss: 'ember-widow',
    mobs: ['cinder-spider', 'crypt-channeler', 'ash-stalker'],
    wideCorridors: false,
  },
  grove: {
    title: 'Заросшее святилище',
    boss: 'bone-tyrant',
    mobs: ['grove-guardian', 'ash-stalker', 'cinder-spider'],
    wideCorridors: true,
  },
} as const;
export type ExpeditionTheme = keyof typeof EXPEDITION_THEMES;
const themes = Object.keys(EXPEDITION_THEMES) as ExpeditionTheme[];
const tile = 2;

export function generateExpedition(
  seed: number,
  baseCatalog: ContentCatalog,
  requestedTheme?: ExpeditionTheme,
): { catalog: ContentCatalog; dungeon: CompiledDungeon } {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new RangeError('Expedition seed must be a 32-bit unsigned integer');
  const rng = new Rng(seed);
  const themeId = requestedTheme ?? rng.pick(themes)!;
  const theme = EXPEDITION_THEMES[themeId];
  const layout = createExpeditionLayout(seed, theme.wideCorridors);
  const { columns, rows } = layout;
  const bounds = {
    minX: (-columns * tile) / 2,
    maxX: (columns * tile) / 2,
    minZ: (-rows * tile) / 2,
    maxZ: (rows * tile) / 2,
  };
  const point = (x: number, z: number) => ({
    x: bounds.minX + x * tile,
    z: bounds.minZ + z * tile,
  });
  const rooms = layout.rooms.map(
    (room, i): ExpeditionRoom => ({
      id: `chamber-${i}`,
      ...point(room.x + 0.5, room.z + 0.5),
      width: room.width * tile,
      depth: room.depth * tile,
      kind: i === 0 ? 'entrance' : i === layout.rooms.length - 1 ? 'exit' : 'combat',
    }),
  );
  const start = rooms[0]!;
  const finalRoom = rooms[rooms.length - 1]!;
  const exit = { x: finalRoom.x + finalRoom.width * 0.32, z: finalRoom.z };
  const spawnZones = rooms.flatMap((room) =>
    room.kind === 'combat'
      ? [
          {
            id: room.id,
            x: room.x,
            z: room.z,
            radius: Math.min(5, Math.min(room.width, room.depth) * 0.32),
          },
        ]
      : [],
  );
  const encounters = spawnZones.map((zone, i) => ({
    id: `pack-${i}`,
    spawnZoneId: zone.id,
    mobId: theme.mobs[i % theme.mobs.length]!,
    count: (i % theme.mobs.length === 0 ? 2 : 3) + rng.int(2),
    speedMultiplier: themeId === 'grove' && i % theme.mobs.length === 0 ? 0.8 : 1,
  }));

  const walkable = (x: number, z: number) =>
    x >= 0 && x < columns && z >= 0 && z < rows && Boolean(layout.floor[z * columns + x]);
  const floor: DungeonFloorSection[] = [];
  const walls: FixedWallDefinition[] = [];
  const wall = (section: DungeonFloorSection) =>
    walls.push({
      ...section,
      id: `boundary-${walls.length}`,
      prefabId: 'crypt-wall-01',
      height: themeId === 'grove' ? 1.25 : 1.75,
      blocksNav: true,
      blocksLineOfSight: true,
    });
  const runs = (
    count: number,
    value: (i: number) => number,
    add: (from: number, to: number) => void,
  ) => {
    let start = 0;
    while (start < count) {
      const kind = value(start);
      let end = start + 1;
      while (end < count && value(end) === kind) end++;
      if (kind) add(start, end);
      start = end;
    }
  };
  for (let z = 0; z < rows; z++) {
    runs(
      columns,
      (x) => Number(walkable(x, z)),
      (a, b) =>
        floor.push({
          ...point((a + b) / 2, z + 0.5),
          width: (b - a) * tile,
          depth: tile,
        }),
    );
  }
  for (let z = 0; z <= rows; z++) {
    runs(
      columns,
      (x) => Number(walkable(x, z)) - Number(walkable(x, z - 1)),
      (a, b) => wall({ ...point((a + b) / 2, z), width: (b - a) * tile + 0.24, depth: 0.28 }),
    );
  }
  for (let x = 0; x <= columns; x++) {
    runs(
      rows,
      (z) => Number(walkable(x, z)) - Number(walkable(x - 1, z)),
      (a, b) => wall({ ...point(x, (a + b) / 2), width: 0.28, depth: (b - a) * tile + 0.24 }),
    );
  }
  const travelLane = [...layout.corridorCells].map((cell) =>
    point((cell % columns) + 0.5, Math.floor(cell / columns) + 0.5),
  );
  const corners = [
    [-1, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
  ] as const;
  const featureSize = themeId === 'furnace' ? 1.6 : 1.25;
  const landmarks = new Map<string, { x: number; z: number }>();
  for (const room of rooms) {
    const offset = rng.int(corners.length);
    const count = room.kind === 'combat' && rng.chance(0.65) ? 2 : 1;
    let placed = 0;
    for (let i = 0; i < corners.length && placed < count; i++) {
      const [dx, dz] = corners[(i + offset) % corners.length]!;
      const x = room.x + dx * (room.width / 2 - 2.15);
      const z = room.z + dz * (room.depth / 2 - 1.8);
      const clearance = featureSize / 2 + 1.1;
      if (travelLane.some((p) => Math.abs(p.x - x) < clearance && Math.abs(p.z - z) < clearance))
        continue;
      if (placed === 0) landmarks.set(room.id, { x, z });
      walls.push({
        id: `feature-${room.id}-${placed++}`,
        prefabId: 'crypt-wall-01',
        x,
        z,
        width: featureSize,
        depth: featureSize,
        height: themeId === 'grove' ? 3.2 : themeId === 'glacier' ? 3.4 : 2.6,
        blocksNav: true,
        blocksLineOfSight: true,
      });
    }
  }
  const id = `expedition-v3-${themeId}-${seed}`;
  const template: TemplateDefinitionV1 = {
    schemaVersion: 1,
    id,
    title: theme.title,
    themeId,
    bounds,
    floorY: 0,
    startPoint: start,
    exitPoint: exit,
    spawnZones,
    arenas: [
      {
        id: 'final-room',
        x: finalRoom.x,
        z: finalRoom.z,
        radius: Math.min(6, finalRoom.depth / 2 - 0.6),
      },
    ],
    arenaGates: [],
    fixedWalls: walls,
    allowedPrefabIds: [],
    maxPlacements: 0,
    maxEncounters: 7,
    maxMobs: 28,
    maxAliveMobs: 28,
    perimeterWalls: true,
  };
  const boss = baseCatalog.bosses[theme.boss]!;
  const definition: DungeonDefinitionV1 = {
    schemaVersion: 1,
    id,
    revision: 1,
    title: theme.title,
    authorId: 'expedition',
    templateId: id,
    environment: { seed, themeId },
    placements: [],
    spawn: { position: [start.x, 0, start.z] },
    exit: { position: [exit.x, 0, exit.z] },
    encounters,
    rewardTier: 'standard',
    boss: {
      archetypeId: theme.boss,
      arenaId: 'final-room',
      healthMultiplier: 0.7,
      selectedAbilityIds: [
        boss.abilities[0]!.abilityId,
        boss.abilities[2]!.abilityId,
        boss.abilities[3]!.abilityId,
      ],
      damageOverrides: {},
    },
  };
  const catalog: ContentCatalog = {
    ...baseCatalog,
    templates: { ...baseCatalog.templates, [id]: template },
    catalogHash: hashData({ base: baseCatalog.catalogHash, template }),
  };
  return {
    catalog,
    dungeon: {
      ...compileDungeon(definition, catalog),
      expedition: {
        seed,
        rooms: rooms.map((room) => ({ ...room, landmark: landmarks.get(room.id) })),
        floor,
        alternate: [...layout.alternate]
          .reverse()
          .map((cell) => point((cell % columns) + 0.5, Math.floor(cell / columns) + 0.5)),
      },
    },
  };
}
