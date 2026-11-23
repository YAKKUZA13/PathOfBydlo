import { emptyResistances, type MobDefinitionV1, type SummonDefinitionV1 } from '@arpg/game-domain';

export const MOBS: Record<string, MobDefinitionV1> = {
  'ash-stalker': {
    schemaVersion: 1,
    id: 'ash-stalker',
    title: 'Ash Stalker',
    characterId: 'ash-stalker',
    role: 'melee',
    radius: 0.5,
    visualScale: 1,
    stats: {
      maxHp: 90,
      armor: 30,
      energyShieldMax: 0,
      critChance: 0.03,
      critMultiplier: 1.5,
      resistances: { ...emptyResistances(0), physical: 0.1, blood: 0.15 },
    },
    xp: 6,
    hitReactionTicks: 6,
    staggerResistance: 0,
    skillIds: ['mob.ash_stalker_claw'],
    ai: {
      schemaVersion: 1,
      id: 'ash-stalker-ai',
      preferredRange: { min: 0, max: 1.5 },
      decisionIntervalTicks: 8,
      maxReactionTicks: 10,
      enabledDecisions: ['approach', 'flank', 'dodge', 'attack'],
      abilityIds: ['mob.ash_stalker_claw'],
      weights: { approach: 1.0, attack: 1.0, flank: 0.35, dodge: 0.8 },
      aggroRadius: 13,
      disengageRadius: 26,
    },
  },
  'crypt-channeler': {
    schemaVersion: 1,
    id: 'crypt-channeler',
    title: 'Crypt Channeler',
    characterId: 'crypt-channeler',
    role: 'ranged',
    radius: 0.48,
    visualScale: 1,
    stats: {
      maxHp: 70,
      armor: 10,
      energyShieldMax: 20,
      critChance: 0.04,
      critMultiplier: 1.5,
      resistances: { ...emptyResistances(0), chaos: 0.2, abyss: 0.2 },
    },
    xp: 8,
    hitReactionTicks: 5,
    staggerResistance: 0,
    skillIds: ['mob.crypt_channeler_bolt'],
    ai: {
      schemaVersion: 1,
      id: 'crypt-channeler-ai',
      preferredRange: { min: 6, max: 9 },
      decisionIntervalTicks: 12,
      maxReactionTicks: 14,
      enabledDecisions: ['approach', 'kite', 'dodge', 'attack'],
      abilityIds: ['mob.crypt_channeler_bolt'],
      weights: { approach: 0.8, kite: 1.2, attack: 1.0, dodge: 1.0 },
      aggroRadius: 15,
      disengageRadius: 30,
    },
  },
};

const stalker = MOBS['ash-stalker']!;
const channeler = MOBS['crypt-channeler']!;

function variant(
  base: MobDefinitionV1,
  id: string,
  title: string,
  characterId: string,
  visualScale: number,
  skill: string,
  stats: MobDefinitionV1['stats'],
): MobDefinitionV1 {
  return {
    ...base,
    id,
    title,
    characterId,
    visualScale,
    stats,
    skillIds: [skill],
    ai: { ...base.ai, id: `${id}-ai`, abilityIds: [skill] },
  };
}

MOBS['rime-sentry'] = variant(
  channeler,
  'rime-sentry',
  'Инейный дозорный',
  'frost-warden',
  0.61,
  'mob.rime_shard',
  {
    ...channeler.stats,
    maxHp: 80,
    resistances: { ...emptyResistances(0), cold: 0.38, fire: -0.12 },
  },
);
MOBS['cinder-spider'] = variant(
  stalker,
  'cinder-spider',
  'Пепельный паук',
  'ember-widow',
  0.73,
  'mob.ember_bite',
  {
    ...stalker.stats,
    maxHp: 67,
    armor: 15,
    resistances: { ...emptyResistances(0), fire: 0.32 },
  },
);
MOBS['grove-guardian'] = variant(
  stalker,
  'grove-guardian',
  'Страж рощи',
  'chaos-construct',
  0.59,
  'mob.root_slam',
  {
    ...stalker.stats,
    maxHp: 135,
    armor: 57,
    resistances: { ...emptyResistances(0), nature: 0.28, physical: 0.14 },
  },
);

export const SUMMONS: Record<string, SummonDefinitionV1> = {
  'summon.wisp': {
    schemaVersion: 1,
    id: 'summon.wisp',
    title: 'Abyss Wisp',
    characterId: 'abyss-wisp',
    radius: 0.25,
    maxHp: 40,
    damage: [{ type: 'abyss', baseAmount: 6 }],
    attackRange: 8,
    attackCooldownTicks: 45,
    projectileSpeed: 12,
    lifetimeTicksDefault: 900,
  },
};
