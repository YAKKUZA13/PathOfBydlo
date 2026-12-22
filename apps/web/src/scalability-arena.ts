import { HOLLOW_VESTIBULE } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import { hashData, type ContentCatalog, type CompiledDungeon, type Vec2 } from '@arpg/game-domain';

export function createArena(
  catalog: ContentCatalog,
  config: { enemies: number; visible: number },
  endurance: boolean,
): CompiledDungeon {
  const crypt = compileDungeon(HOLLOW_VESTIBULE, catalog);
  const positions: Vec2[][] = crypt.encounters.map(() => []);
  const visible = Math.ceil((config.enemies * config.visible) / 100);
  const columns = Math.ceil(Math.sqrt(visible));
  for (let i = 0; i < config.enemies; i++) {
    const position =
      i < visible
        ? {
            x: -12 + (((i % columns) + 0.5) / columns - 0.5) * 12,
            z: ((Math.floor(i / columns) + 0.5) / columns - 0.5) * 12,
          }
        : { x: 70 + (i % 80) * 1.1, z: (Math.floor(i / 80) - 25) * 1.1 };
    positions[i % positions.length]!.push(position);
  }
  return {
    ...crypt,
    title: 'Hollow Vestibule · scalability',
    maxAliveMobs: config.enemies,
    bounds: { ...crypt.bounds, maxX: 165, minZ: -45, maxZ: 45 },
    exploration: {
      bossApproach: { x: 18, z: 0 },
      noticeDistance: 12,
      optionalSpawnZoneIds: [],
      floorSections: [{ kind: 'court', x: -4, z: 0, width: 48, depth: 24 }],
    },
    dungeonRevisionHash: hashData({
      arena: crypt.dungeonRevisionHash,
      positions,
      ...(endurance ? { endurance } : {}),
    }),
    encounters: crypt.encounters.map((entry, i) => ({
      ...entry,
      count: positions[i]!.length,
      initialPositions: positions[i]!,
      damageMultiplier: 0.001,
      healthMultiplier: endurance ? entry.healthMultiplier * 1000 : entry.healthMultiplier,
    })),
  };
}
