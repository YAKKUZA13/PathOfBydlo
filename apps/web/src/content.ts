import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import {
  defaultBuildFor,
  resolveBuild,
  type ContentCatalog,
  type DamageType,
  type PlayerBuildV1,
  type ResolvedBuild,
} from '@arpg/game-domain';
import witchRaw from '../../../assets/characters/witch.json?raw';
import stalkerRaw from '../../../assets/characters/ash-stalker.json?raw';
import channelerRaw from '../../../assets/characters/crypt-channeler.json?raw';
import constructRaw from '../../../assets/characters/chaos-construct.json?raw';
import tyrantRaw from '../../../assets/characters/bone-tyrant.json?raw';
import wardenRaw from '../../../assets/characters/frost-warden.json?raw';
import widowRaw from '../../../assets/characters/ember-widow.json?raw';
import druidRaw from '../../../assets/characters/druid.json?raw';
import bearRaw from '../../../assets/characters/druid-bear.json?raw';
import wolfRaw from '../../../assets/characters/druid-wolf.json?raw';
import rangerRaw from '../../../assets/characters/ranger.json?raw';
import wispRaw from '../../../assets/characters/abyss-wisp.json?raw';

export const CATALOG: ContentCatalog = CONTENT_CATALOG;

function parse(raw: string): unknown {
  return JSON.parse(raw) as unknown;
}

export const CHARACTER_RECIPES: Record<string, unknown> = {
  witch: parse(witchRaw),
  'ash-stalker': parse(stalkerRaw),
  'crypt-channeler': parse(channelerRaw),
  'chaos-construct': parse(constructRaw),
  'bone-tyrant': parse(tyrantRaw),
  'frost-warden': parse(wardenRaw),
  'ember-widow': parse(widowRaw),
  druid: parse(druidRaw),
  'druid-bear': parse(bearRaw),
  'druid-wolf': parse(wolfRaw),
  ranger: parse(rangerRaw),
  'abyss-wisp': parse(wispRaw),
};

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
