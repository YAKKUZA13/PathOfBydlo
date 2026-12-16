import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import {
  defaultBuildFor,
  resolveBuild,
  type ContentCatalog,
  type DamageType,
  type PlayerBuildV1,
  type ResolvedBuild,
} from '@arpg/game-domain';

export const CATALOG: ContentCatalog = CONTENT_CATALOG;

export { CHARACTER_RECIPES } from '@arpg/game-content';

export const CLASS_IDS = Object.keys(CATALOG.classes);
export const DEFAULT_CLASS = 'witch';

export function buildForClass(
  classId: string,
  level = 10,
): {
  build: PlayerBuildV1;
  resolved: ResolvedBuild;
} {
  const build = defaultBuildFor(CATALOG, classId);
  const withLevel: PlayerBuildV1 = { ...build, level };
  return { build: withLevel, resolved: resolveBuild(CATALOG, withLevel) };
}

export const DAMAGE_HEX: Record<DamageType, string> = {
  physical: '#cbb9a0',
  fire: '#ff7a2a',
  cold: '#7fd4ff',
  lightning: '#ffe066',
  chaos: '#b06cff',
  blood: '#d43a3a',
  abyss: '#4fd6c8',
  nature: '#7bd45a',
};

export const SECONDARY_LABEL: Record<string, string> = {
  essence: 'Essence',
  primalCharge: 'Primal Charge',
  focus: 'Focus',
  resolve: 'Resolve',
};

export function skillName(id: string): string {
  return CATALOG.skills[id]?.title ?? id;
}

export function skillCost(id: string): string {
  const skill = CATALOG.skills[id];
  if (!skill) return '';
  const parts: string[] = [];
  if (skill.cost.mana) parts.push(`${skill.cost.mana} mana`);
  if (skill.cost.secondary) {
    parts.push(`${skill.cost.secondary} secondary`);
  }
  return parts.join(' · ') || 'free';
}

export function skillTags(id: string): string[] {
  return [...(CATALOG.skills[id]?.tags ?? [])];
}

export function templateOf(templateId: string) {
  return CATALOG.templates[templateId];
}

export function prefabThumb(prefabId: string): string {
  return CATALOG.prefabs[prefabId]?.thumbnail.dataUri ?? '';
}

/** The shipped sample map doubles as the editor's "copy the test level" source. */
export const SAMPLE_DUNGEON = CRYPT_OF_ASHES;

export const ATLAS_THEMES = ['crypt'] as const;
