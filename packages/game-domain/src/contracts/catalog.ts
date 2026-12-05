import type { AiBehaviorProfileV1, BossAbilityEntryV1, BossAiProfileV1 } from './ai';
import type { ResourceKind } from './commands';
import type { SkillDefinitionV1 } from './skills';
import type { CombatantStats } from './stats';
import type { DamageType, Tick } from './core';
import type { ExplorationLayout } from './dungeon';

export type RewardTier = 'standard' | 'greater' | 'cosmetic';

export interface StatusDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly category: 'dot' | 'control' | 'mark' | 'debuff' | 'buff';
  readonly applicationRule:
    | 'refreshDuration'
    | 'addStacks'
    | 'replaceIfStronger'
    | 'independentInstances';
  readonly maxStacks: number;
  readonly maxDurationTicks: Tick;
  readonly dispelType: 'none' | 'cleanse' | 'curse';
  readonly immunityAfterRemoveTicks: Tick;
  readonly tickInterval?: Tick;
  readonly dot?: {
    readonly damagePerStack: number;
    readonly type: DamageType;
  };
  readonly modifiers?: {
    readonly movementMultiplier?: number;
    readonly actionLock?: boolean;
    readonly incomingDamageMultiplier?: number;
    readonly resistanceDelta?: Partial<Record<DamageType, number>>;
    readonly heavyControl?: boolean;
  };
  readonly canApplyToBoss: boolean;
}

export interface ComboRuleV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly sourceSkillId: string;
  readonly requiresStatusId: string;
  readonly consumeMaxStacks: number;
  readonly radius: number;
  readonly damagePerStack: readonly {
    readonly type: DamageType;
    readonly baseAmount: number;
  }[];
  readonly maxStacksScaled: number;
  readonly maxTriggerDepth: 3;
  readonly maxTriggeredEffectsPerTick: number;
  readonly oncePerActionTarget: boolean;
  readonly internalCooldownTicks: Tick;
}

export interface MobDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly characterId: string;
  readonly role: 'melee' | 'ranged';
  readonly radius: number;
  readonly visualScale: number;
  readonly stats: {
    readonly maxHp: number;
    readonly armor: number;
    readonly energyShieldMax: number;
    readonly resistances: Readonly<Record<DamageType, number>>;
    readonly critChance: number;
    readonly critMultiplier: number;
  };
  readonly xp: number;
  readonly ai: AiBehaviorProfileV1;
  readonly skillIds: readonly string[];
  readonly hitReactionTicks: Tick;
  readonly staggerResistance: number;
}

export interface BossArchetypeV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly characterId: string;
  readonly radius: number;
  readonly visualScale: number;
  readonly stats: {
    readonly maxHp: number;
    readonly armor: number;
    readonly energyShieldMax: number;
    readonly resistances: Readonly<Record<DamageType, number>>;
    readonly critChance: number;
    readonly critMultiplier: number;
  };
  readonly phaseThresholds: readonly [number, number];
  readonly abilities: readonly BossAbilityEntryV1[];
  readonly stagger: {
    readonly threshold: number;
    readonly durationTicks: Tick;
    readonly immunityTicks: Tick;
    readonly thresholdGrowth: number;
    readonly maxThresholdMultiplier: number;
  };
  readonly ai: BossAiProfileV1;
}

export interface SummonDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly characterId: string;
  readonly radius: number;
  readonly maxHp: number;
  readonly damage: readonly { readonly type: DamageType; readonly baseAmount: number }[];
  readonly attackRange: number;
  readonly attackCooldownTicks: Tick;
  readonly projectileSpeed: number;
  readonly lifetimeTicksDefault: Tick;
}

export interface PrefabCollider {
  readonly shape: 'box' | 'circle';
  readonly width: number;
  readonly depth: number;
  readonly radius: number;
  readonly height: number;
}

export interface PrefabDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly kind: 'obstacle' | 'destructible' | 'cover' | 'decor';
  readonly collider: PrefabCollider;
  readonly blocksNav: boolean;
  readonly blocksProjectiles: boolean;
  readonly blocksLineOfSight: boolean;
  readonly destructible?: {
    readonly maxHealth: number;
    readonly debrisPresetId: string;
    readonly navOccupancyPolicy: 'solid' | 'passableWhenBroken';
  };
  readonly budgetCost: number;
  readonly allowedInUGC: boolean;
  readonly themeIds: readonly string[];
  /** Building RecipeV3 JSON (existing Voxkera contract), compiled game-side. */
  readonly buildingRecipe: unknown;
  /** Small prebuilt thumbnail; catalogs render only this, never the model. */
  readonly thumbnail: { readonly kind: 'svg'; readonly dataUri: string };
}

export interface SpawnZoneDefinition {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface FixedWallDefinition {
  readonly id: string;
  readonly prefabId: string;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly blocksNav: boolean;
  readonly blocksLineOfSight: boolean;
}

export interface ArenaGateDefinition {
  readonly arenaId: string;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export interface TemplateDefinitionV1 {
  readonly exploration?: ExplorationLayout;
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly themeId: string;
  readonly bounds: {
    readonly minX: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxZ: number;
  };
  readonly floorY: number;
  readonly startPoint: { readonly x: number; readonly z: number };
  readonly exitPoint: { readonly x: number; readonly z: number };
  readonly spawnZones: readonly SpawnZoneDefinition[];
  readonly arenas: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
  readonly arenaGates: readonly ArenaGateDefinition[];
  readonly fixedWalls: readonly FixedWallDefinition[];
  readonly allowedPrefabIds: readonly string[];
  readonly maxPlacements: number;
  readonly maxEncounters: number;
  readonly maxMobs: number;
  readonly maxAliveMobs: number;
  readonly perimeterWalls: boolean;
}

export interface RuleParamSpec {
  readonly name: string;
  readonly kind: 'int' | 'float';
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
}

export interface MapRuleDefinitionV1 {
  readonly schemaVersion: 1;
  readonly ruleId: string;
  readonly version: number;
  readonly title: string;
  readonly description: string;
  readonly params: readonly RuleParamSpec[];
  readonly budgetCost: number;
  readonly repeatable: boolean;
}

export interface MapRuleInstance {
  readonly ruleId: string;
  readonly version: number;
  readonly parameters: Readonly<Record<string, number>>;
}

export type ModifiableStat =
  | 'maxHp'
  | 'maxMana'
  | 'maxSecondary'
  | 'armor'
  | 'energyShieldMax'
  | 'critChance'
  | 'critMultiplier'
  | 'moveSpeed'
  | 'damagePct'
  | 'guardReduction'
  | 'healCharges'
  | 'penetration'
  | 'armorPenetration';

export type ModifierOp =
  | { readonly op: 'addStat'; readonly stat: ModifiableStat; readonly value: number }
  | { readonly op: 'multiplyStat'; readonly stat: ModifiableStat; readonly value: number }
  | { readonly op: 'addTag'; readonly tag: string }
  | { readonly op: 'changeProjectileCount'; readonly value: number }
  | {
      readonly op: 'changePhaseTicks';
      readonly phase: 'windupTicks' | 'activeTicks' | 'recoveryTicks';
      readonly value: number;
    }
  | { readonly op: 'changeCooldown'; readonly value: number }
  | {
      readonly op: 'changeCost';
      readonly resource: ResourceKind;
      readonly value: number;
    };

export interface ModifierDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly kind: 'passive' | 'skill' | 'run';
  readonly ops: readonly ModifierOp[];
  readonly budgetCost: number;
  readonly maxStacks: number;
}

export interface PassiveNodeV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: 'small' | 'notable' | 'crossClass';
  readonly position: { readonly x: number; readonly y: number };
  readonly connections: readonly string[];
  readonly modifierId: string;
  readonly cost: number;
  readonly classAffinity?: string;
}

export interface PlayerClassDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly characterId: string;
  readonly secondaryResource: 'essence' | 'primalCharge' | 'focus';
  readonly baseStats: CombatantStats;
  readonly basicSkillId: string;
  readonly defaultSkillIds: readonly string[];
  readonly startingPassiveIds: readonly string[];
  readonly resourceOnBasicHit: { readonly mana: number; readonly secondary: number };
  /** S1 debug token: shield/parry access is a build property, never a class lock. */
  readonly canGuard: boolean;
  readonly canParry: boolean;
}

export interface RewardDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly tier: RewardTier;
  readonly kind: 'cosmetic';
  readonly cosmeticId: string;
}

export interface ContentCatalog {
  readonly dodgeTravelProfile?: 'roll';
  readonly rulesetHash?: string;
  readonly assetManifestHash?: string;
  readonly items?: Readonly<Record<string, import('./progression').ItemDefinition>>;
  readonly version: string;
  readonly combatRulesetVersion: string;
  readonly skills: Readonly<Record<string, SkillDefinitionV1>>;
  readonly statuses: Readonly<Record<string, StatusDefinitionV1>>;
  readonly combos: readonly ComboRuleV1[];
  readonly mobs: Readonly<Record<string, MobDefinitionV1>>;
  readonly bosses: Readonly<Record<string, BossArchetypeV1>>;
  readonly summons: Readonly<Record<string, SummonDefinitionV1>>;
  readonly prefabs: Readonly<Record<string, PrefabDefinitionV1>>;
  readonly templates: Readonly<Record<string, TemplateDefinitionV1>>;
  readonly mapRules: Readonly<Record<string, MapRuleDefinitionV1>>;
  readonly modifiers: Readonly<Record<string, ModifierDefinitionV1>>;
  readonly passives: Readonly<Record<string, PassiveNodeV1>>;
  readonly classes: Readonly<Record<string, PlayerClassDefinitionV1>>;
  readonly rewards: Readonly<Record<string, RewardDefinitionV1>>;
  readonly catalogHash: string;
}

export interface PlayerBuildV1 {
  readonly equipmentIds?: readonly string[];
  readonly schemaVersion: 1;
  readonly classId: string;
  readonly level: number;
  readonly skillIds: readonly [string, string, string];
  readonly passiveIds: readonly string[];
  readonly modifierIds: readonly string[];
  readonly artifactIds: readonly string[];
}

export interface ResolvedBuild {
  readonly convertsResources?: boolean;
  readonly penetration?: number;
  readonly armorPenetration?: number;
  readonly build: PlayerBuildV1;
  readonly hash: string;
  readonly classId: string;
  readonly stats: CombatantStats;
  readonly moveSpeed: number;
  readonly damagePct: number;
  readonly guardReduction: number;
  readonly healCharges: number;
  readonly basicSkillId: string;
  readonly basicSkill: SkillDefinitionV1;
  readonly skills: readonly SkillDefinitionV1[];
  readonly skillDamageMultipliers: Readonly<Record<string, number>>;
  readonly resourceOnBasicHit: { readonly mana: number; readonly secondary: number };
  readonly secondaryResource: 'essence' | 'primalCharge' | 'focus';
  readonly canGuard: boolean;
  readonly canParry: boolean;
}
