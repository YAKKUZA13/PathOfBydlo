import type { ContentCatalog } from '../contracts/catalog';
import type { DungeonDefinitionV1 } from '../contracts/dungeon';
export function templateForDungeon(definition: DungeonDefinitionV1, catalog: ContentCatalog) {
  const template = catalog.templates[definition.templateId];
  return template
    ? { ...template, spawnZones: definition.spawnZones ?? template.spawnZones }
    : undefined;
}
