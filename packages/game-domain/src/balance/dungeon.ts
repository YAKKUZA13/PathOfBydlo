import type { ContentCatalog } from '../contracts/catalog';
import type {
  EncounterDefinitionV1,
  EncounterBatch,
  DungeonDefinitionV1,
} from '../contracts/dungeon';
export function templateForDungeon(definition: DungeonDefinitionV1, catalog: ContentCatalog) {
  const template = catalog.templates[definition.templateId];
  return template
    ? { ...template, spawnZones: definition.spawnZones ?? template.spawnZones }
    : undefined;
}

export const MAX_REINFORCEMENTS = 8;
export const MAX_REINFORCEMENT_DELAY = 600;
export function encounterBatches(group: EncounterDefinitionV1): EncounterBatch[] {
  return [
    { mobId: group.mobId, count: group.count, delayTicks: 0 },
    ...(group.reinforcements ?? []),
  ];
}
export function encounterCount(group: EncounterDefinitionV1) {
  return group.count + (group.reinforcements?.reduce((n, b) => n + b.count, 0) ?? 0);
}
