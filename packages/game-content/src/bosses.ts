import {
  emptyResistances,
  type BossArchetypeV1,
  type BossAbilityEntryV1,
  type DamageType,
  type SkillDefinitionV1,
} from '@arpg/game-domain';
import { BOSS_MECHANIC_SKILLS } from './skills/boss';
export const BOSS_ARCHETYPE_SKILLS: Record<string, SkillDefinitionV1> = {};

interface AbilitySpec {
  readonly suffix: string;
  readonly title: string;
  readonly skillId: string;
  readonly allowed: readonly DamageType[];
  readonly cooldown: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly threat: number;
  readonly damageBudget: number;
  readonly projectileBudget: number;
  readonly tags: readonly string[];
  readonly weights: readonly [number, number, number];
}

const MECHANICS: readonly AbilitySpec[] = [
  {
    suffix: 'arc_slam',
    title: 'Arc Slam',
    skillId: 'boss.mech.sector_slam',
    allowed: ['physical', 'blood'],
    cooldown: 300,
    minRange: 0,
    maxRange: 4,
    threat: 12,
    damageBudget: 3,
    projectileBudget: 0,
    tags: ['melee', 'strike', 'parryable'],
    weights: [1.0, 0.9, 0.8],
  },
  {
    suffix: 'void_burst',
    title: 'Void Burst',
    skillId: 'boss.mech.void_burst',
    allowed: ['abyss', 'chaos'],
    cooldown: 360,
    minRange: 3,
    maxRange: 12,
    threat: 14,
    damageBudget: 4,
    projectileBudget: 0,
    tags: ['hazard', 'zone', 'unparryable'],
    weights: [0.6, 1.0, 1.1],
  },
  {
    suffix: 'radial_shards',
    title: 'Radial Shards',
    skillId: 'boss.mech.radial_shards',
    allowed: ['chaos', 'lightning'],
    cooldown: 420,
    minRange: 0,
    maxRange: 12,
    threat: 12,
    damageBudget: 3,
    projectileBudget: 12,
    tags: ['projectile', 'ring'],
    weights: [0.8, 1.0, 1.2],
  },
  {
    suffix: 'miasma',
    title: 'Miasma',
    skillId: 'boss.mech.miasma',
    allowed: ['nature', 'abyss'],
    cooldown: 540,
    minRange: 3,
    maxRange: 12,
    threat: 10,
    damageBudget: 2,
    projectileBudget: 0,
    tags: ['hazard', 'zone', 'persistent'],
    weights: [0.4, 0.9, 1.0],
  },
  {
    suffix: 'beam_sweep',
    title: 'Beam Sweep',
    skillId: 'boss.mech.beam_sweep',
    allowed: ['lightning', 'chaos'],
    cooldown: 480,
    minRange: 2,
    maxRange: 12,
    threat: 12,
    damageBudget: 3,
    projectileBudget: 0,
    tags: ['beam', 'strike'],
    weights: [0.5, 0.8, 1.1],
  },
  {
    suffix: 'aimed_volley',
    title: 'Aimed Volley',
    skillId: 'boss.mech.aimed_volley',
    allowed: ['fire', 'chaos'],
    cooldown: 330,
    minRange: 3,
    maxRange: 14,
    threat: 8,
    damageBudget: 2,
    projectileBudget: 3,
    tags: ['projectile', 'fan'],
    weights: [0.9, 0.8, 0.7],
  },
  {
    suffix: 'crush',
    title: 'Gravity Crush',
    skillId: 'boss.mech.crush',
    allowed: ['physical', 'abyss'],
    cooldown: 600,
    minRange: 2,
    maxRange: 12,
    threat: 16,
    damageBudget: 4,
    projectileBudget: 0,
    tags: ['hazard', 'burst'],
    weights: [0.3, 0.7, 1.0],
  },
  {
    suffix: 'nova',
    title: 'Chaos Nova',
    skillId: 'boss.mech.nova',
    allowed: ['cold', 'nature', 'chaos'],
    cooldown: 510,
    minRange: 0,
    maxRange: 6,
    threat: 12,
    damageBudget: 3,
    projectileBudget: 0,
    tags: ['hazard', 'zone', 'proximity'],
    weights: [0.2, 0.6, 1.0],
  },
  {
    suffix: 'rupture',
    title: 'Rupture',
    skillId: 'boss.mech.rupture',
    allowed: ['blood', 'abyss'],
    cooldown: 270,
    minRange: 0,
    maxRange: 3.5,
    threat: 10,
    damageBudget: 3,
    projectileBudget: 0,
    tags: ['melee', 'strike', 'parryable'],
    weights: [0.7, 0.9, 0.8],
  },
];

const eclipseMoves: Record<string, string> = {
  arc_slam: 'Удар когтей',
  radial_shards: 'Осколки венца',
  beam_sweep: 'Луч затмения',
  void_burst: 'Разрыв Бездны',
  miasma: 'Тёмная завеса',
  aimed_volley: 'Залп осколков',
  crush: 'Гравитационный удар',
  nova: 'Вспышка затмения',
  rupture: 'Разлом',
};

const griefMoves: Record<string, string> = {
  arc_slam: 'Когти мёртвых',
  radial_shards: 'Шипы короны',
  beam_sweep: 'Взгляд короля',
  void_burst: 'Разрыв Бездны',
  miasma: 'Могильный туман',
  aimed_volley: 'Погребальный огонь',
  crush: 'Длань скорби',
  nova: 'Плач Бездны',
  rupture: 'Кровавая печать',
};

interface ArchetypeSpec {
  readonly moveNames?: Readonly<Record<string, string>>;
  readonly id: string;
  readonly title: string;
  readonly characterId: string;
  readonly maxHp: number;
  readonly armor: number;
  readonly energyShieldMax: number;
  readonly critChance: number;
  readonly scale: number;
  readonly radius: number;
  readonly cooldownFactor: number;
  readonly resistances: Partial<Record<DamageType, number>>;
  readonly allowedOverrides?: Partial<Record<string, readonly DamageType[]>>;
}

function makeArchetype(spec: ArchetypeSpec): BossArchetypeV1 {
  const abilities: BossAbilityEntryV1[] = MECHANICS.map((m) => {
    const allowed = spec.allowedOverrides?.[m.suffix] ?? m.allowed;
    const skillId = `${spec.id}.skill.${m.suffix}`;
    const base = structuredClone(BOSS_MECHANIC_SKILLS[m.skillId]!);
    const identity =
      spec.id === 'bone-tyrant'
        ? 'Bone'
        : spec.id === 'frost-warden'
          ? 'Frost'
          : spec.id === 'ember-widow'
            ? 'Ember'
            : 'Chaos';
    const title = spec.moveNames?.[m.suffix] ?? `${identity} ${m.title}`;
    const factor =
      spec.id === 'bone-tyrant'
        ? 1.12
        : spec.id === 'frost-warden'
          ? 0.88
          : spec.id === 'ember-widow'
            ? 1.05
            : 1;
    const hit = base.hit!;
    const shape = hit.hitShape;
    const radiusFactor = spec.id === 'frost-warden' ? 1.12 : spec.id === 'bone-tyrant' ? 0.9 : 1;
    const type = allowed[0]!;
    const status =
      spec.id === 'frost-warden'
        ? 'chilled'
        : spec.id === 'ember-widow'
          ? 'burning'
          : spec.id === 'bone-tyrant'
            ? 'bleeding'
            : 'voidExposure';
    BOSS_ARCHETYPE_SKILLS[skillId] = {
      ...base,
      id: skillId,
      title,
      phases: {
        ...base.phases,
        windupTicks: Math.max(
          24,
          Math.round(
            base.phases.windupTicks *
              (spec.id === 'bone-tyrant' ? 1.15 : spec.id === 'frost-warden' ? 0.9 : 1),
          ),
        ),
      },
      hit: {
        ...hit,
        hitShape: 'radius' in shape ? { ...shape, radius: shape.radius * radiusFactor } : shape,
        damage: hit.damage.map((d) => ({
          ...d,
          type,
          baseAmount: Math.round(d.baseAmount * factor),
        })),
        volley: hit.volley
          ? {
              ...hit.volley,
              count:
                spec.id === 'bone-tyrant'
                  ? Math.max(2, Math.round(hit.volley.count * 0.65))
                  : spec.id === 'ember-widow'
                    ? Math.min(20, hit.volley.count + 2)
                    : hit.volley.count,
            }
          : undefined,
      },
      effects: [
        {
          kind: 'applyStatus',
          statusId: status,
          stacks: 1,
          durationTicks: spec.id === 'frost-warden' ? 90 : 150,
          chance: 0.65,
        },
      ],
      telegraph: base.telegraph
        ? { ...base.telegraph, radius: base.telegraph.radius * radiusFactor, colorKey: type }
        : undefined,
    };
    return {
      abilityId: `${spec.id}.${m.suffix}`,
      title,
      skillId,
      allowedDamageTypes: allowed,
      baseCooldownTicks: Math.round(m.cooldown * spec.cooldownFactor),
      telegraphMinTicks: 18,
      minRange: m.minRange,
      maxRange: m.maxRange,
      threatBudgetCost: m.threat,
      damageBudgetCost: m.damageBudget,
      projectileBudgetCost: m.projectileBudget,
      compatibilityTags: m.tags,
    };
  });

  const phaseWeights: Record<string, Record<string, number>> = {
    phase1: {},
    phase2: {},
    phase3: {},
  };
  MECHANICS.forEach((m) => {
    phaseWeights.phase1![`${spec.id}.${m.suffix}`] = m.weights[0];
    phaseWeights.phase2![`${spec.id}.${m.suffix}`] = m.weights[1];
    phaseWeights.phase3![`${spec.id}.${m.suffix}`] = m.weights[2];
  });

  return {
    schemaVersion: 1,
    id: spec.id,
    title: spec.title,
    characterId: spec.characterId,
    radius: spec.radius,
    visualScale: spec.scale,
    stats: {
      maxHp: spec.maxHp,
      armor: spec.armor,
      energyShieldMax: spec.energyShieldMax,
      critChance: spec.critChance,
      critMultiplier: 1.5,
      resistances: { ...emptyResistances(0), ...spec.resistances },
    },
    phaseThresholds: [0.6, 0.25],
    abilities,
    stagger: {
      threshold: 100,
      durationTicks: 120,
      immunityTicks: 240,
      thresholdGrowth: 1.25,
      maxThresholdMultiplier: 2,
    },
    ai: {
      decisionIntervalTicks: 14,
      approachSpeedMultiplier: 0.75,
      preferredRange: { min: 2, max: 6 },
      telegraphMinTicks: 18,
      phaseWeights: phaseWeights as BossArchetypeV1['ai']['phaseWeights'],
    },
  };
}

export const BOSSES: Record<string, BossArchetypeV1> = {
  'grief-king': makeArchetype({
    id: 'grief-king',
    title: 'Король скорби',
    characterId: 'grief-king',
    moveNames: griefMoves,
    maxHp: 2400,
    armor: 90,
    energyShieldMax: 225,
    critChance: 0.04,
    scale: 1,
    radius: 1.18,
    cooldownFactor: 1.05,
    resistances: { blood: 0.2, abyss: 0.32, chaos: 0.12, fire: -0.12 },
    allowedOverrides: {
      aimed_volley: ['abyss', 'fire'],
      crush: ['blood', 'physical'],
      nova: ['abyss', 'chaos'],
    },
  }),
  'eclipse-lord': makeArchetype({
    id: 'eclipse-lord',
    title: 'Владыка затмения',
    moveNames: eclipseMoves,
    characterId: 'eclipse-lord',
    maxHp: 2750,
    armor: 145,
    energyShieldMax: 180,
    critChance: 0.04,
    scale: 1,
    radius: 1.45,
    cooldownFactor: 1.08,
    resistances: { physical: 0.18, abyss: 0.3, lightning: 0.12, cold: -0.1 },
    allowedOverrides: {
      arc_slam: ['physical', 'abyss'],
      radial_shards: ['abyss', 'lightning'],
      beam_sweep: ['lightning', 'abyss'],
    },
  }),
  'chaos-construct': makeArchetype({
    id: 'chaos-construct',
    title: 'Chaos Construct',
    characterId: 'chaos-construct',
    maxHp: 2600,
    armor: 120,
    energyShieldMax: 0,
    critChance: 0.05,
    scale: 1,
    radius: 1.25,
    cooldownFactor: 1,
    resistances: { physical: 0.15, chaos: 0.2, abyss: 0.15, blood: 0.1 },
  }),
  'bone-tyrant': makeArchetype({
    id: 'bone-tyrant',
    title: 'Bone Tyrant',
    characterId: 'bone-tyrant',
    maxHp: 2900,
    armor: 180,
    energyShieldMax: 0,
    critChance: 0.04,
    scale: 1,
    radius: 1.3,
    cooldownFactor: 1.15,
    resistances: { physical: 0.25, blood: 0.2, nature: 0.1 },
    allowedOverrides: {
      arc_slam: ['physical', 'blood'],
      void_burst: ['blood', 'nature'],
      radial_shards: ['physical', 'blood'],
      miasma: ['nature', 'blood'],
      beam_sweep: ['blood', 'physical'],
      aimed_volley: ['physical', 'nature'],
      crush: ['physical', 'blood'],
      nova: ['nature', 'blood'],
      rupture: ['blood', 'physical'],
    },
  }),
  'frost-warden': makeArchetype({
    id: 'frost-warden',
    title: 'Frost Warden',
    characterId: 'frost-warden',
    maxHp: 2400,
    armor: 90,
    energyShieldMax: 250,
    critChance: 0.06,
    scale: 1,
    radius: 1.2,
    cooldownFactor: 0.85,
    resistances: { cold: 0.35, lightning: 0.2, fire: -0.1 },
    allowedOverrides: {
      arc_slam: ['cold', 'physical'],
      void_burst: ['cold', 'lightning'],
      radial_shards: ['cold', 'lightning'],
      miasma: ['nature', 'cold'],
      beam_sweep: ['lightning', 'cold'],
      aimed_volley: ['cold', 'physical'],
      crush: ['physical', 'cold'],
      nova: ['cold', 'nature'],
      rupture: ['cold', 'lightning'],
    },
  }),
  'ember-widow': makeArchetype({
    id: 'ember-widow',
    title: 'Ember Widow',
    characterId: 'ember-widow',
    maxHp: 2300,
    armor: 70,
    energyShieldMax: 120,
    critChance: 0.08,
    scale: 1,
    radius: 1.15,
    cooldownFactor: 0.95,
    resistances: { fire: 0.4, chaos: 0.15, cold: -0.15 },
    allowedOverrides: {
      arc_slam: ['fire', 'physical'],
      void_burst: ['fire', 'chaos'],
      radial_shards: ['fire', 'chaos'],
      miasma: ['nature', 'fire'],
      beam_sweep: ['lightning', 'fire'],
      aimed_volley: ['fire', 'chaos'],
      crush: ['fire', 'physical'],
      nova: ['fire', 'chaos'],
      rupture: ['chaos', 'fire'],
    },
  }),
};

export const BOSS_MECHANIC_IDS = MECHANICS.map((m) => m.skillId);
