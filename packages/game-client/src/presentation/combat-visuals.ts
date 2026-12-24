import type { ActionInstance, EntitySnapshot, SkillDefinitionV1 } from '@arpg/game-domain';

export type WeaponKind = 'bow' | 'crossbow' | 'spear' | 'wand' | 'staff' | 'greatsword';
export type MissileKind = 'arrow' | 'bolt' | 'shard' | 'wisp' | 'ember' | 'frost';

export function weaponForSkill(id: string | undefined): WeaponKind | undefined {
  if (id?.startsWith('knight.')) return 'greatsword';
  switch (id) {
    case 'ranger.basic_crossbow':
      return 'crossbow';
    case 'ranger.basic_piercing_shot':
    case 'ranger.pinning_arrow':
    case 'ranger.shrapnel_volley':
      return 'bow';
    case 'ranger.basic_spear':
    case 'ranger.spear_sweep':
      return 'spear';
    case 'druid.basic_primal_swipe':
    case 'druid.entangling_roots':
    case 'druid.form_wolf':
    case 'druid.form_bear':
      return 'staff';
    default:
      return id?.startsWith('witch.') ? 'wand' : undefined;
  }
}

export function missileKind(id: string, type: string | undefined): MissileKind {
  if (id === 'ranger.basic_crossbow') return 'bolt';
  if (weaponForSkill(id) === 'bow') return 'arrow';
  if (type === 'physical') return 'shard';
  if (type === 'cold') return 'frost';
  if (type === 'fire') return 'ember';
  return 'wisp';
}

export function combatClip(
  entity: Pick<EntitySnapshot, 'kind' | 'form' | 'archetypeId'>,
  characterId: string,
  skill: SkillDefinitionV1 | undefined,
  id: string,
): string | undefined {
  const shape = skill?.hit?.hitShape;
  if (characterId === 'knight') {
    if (!id.startsWith('knight.')) return 'cast';
    return id === 'knight.basic_cut' ? 'knight-cut' : id.replace('.', '-');
  }
  if (!entity.form && characterId !== 'knight' && id.startsWith('knight.')) return 'spear-sweep';
  if (entity.form) {
    if (shape?.kind === 'arcSector') return entity.form === 'bear' ? 'bear-maul' : 'wolf-pounce';
    return 'beast-cast';
  }
  if (entity.kind === 'boss') {
    if (id === 'grief-king.skill.crush') return 'boss-slam';
    if (id === 'grief-king.skill.nova') return 'boss-ring';
    if (id === 'eclipse-lord.skill.beam_sweep') return 'boss-channel';
    if (shape?.kind === 'arcSector') return shape.angleDeg >= 125 ? 'boss-sweep' : 'boss-slam';
    if (skill?.visual.animationIntentId === 'attack-heavy') return 'boss-slam';
    if (shape?.kind === 'projectileSphere' && skill?.hit?.volley?.pattern === 'ring')
      return 'boss-ring';
    return 'boss-channel';
  }
  if (characterId === 'rime-sentry') return 'boss-channel';
  if (characterId === 'grove-guardian') return 'boss-slam';
  if (characterId === 'cinder-spider') return 'boss-sweep';
  if (characterId === 'ash-stalker') return 'claw-rake';
  if (characterId === 'crypt-channeler') return 'censer-cast';
  if (characterId === 'abyss-wisp') return 'wisp-pulse';
  switch (weaponForSkill(id)) {
    case 'bow':
      return 'bow-draw';
    case 'crossbow':
      return 'crossbow-fire';
    case 'spear':
      return id === 'ranger.spear_sweep' ? 'spear-sweep' : 'spear-thrust';
    case 'wand':
      return shape?.kind === 'projectileSphere' ? 'witch-release' : 'witch-ritual';
    case 'staff':
      return shape?.kind === 'arcSector' ? 'druid-strike' : 'druid-roots';
    default:
      return skill?.visual.animationIntentId;
  }
}

/** Every authored combat clip puts contact/release at the halfway pose. */
export function combatClipTime(action: ActionInstance, tick: number): number {
  const section = (start: number, end: number) =>
    Math.min(1, Math.max(0, (tick - start) / Math.max(1, end - start)));
  if (tick < action.activeStartTick) return 0.5 * section(action.startTick, action.activeStartTick);
  if (tick < action.activeEndTick)
    return 0.5 + 0.16 * section(action.activeStartTick, action.activeEndTick);
  return 0.66 + 0.34 * section(action.activeEndTick, action.endTick);
}
