import type { ActionPhase, ResourceKind } from './commands';
import type { DamageType, Faction, Tick, Vec2 } from './core';

export type SecondaryResource = 'essence' | 'primalCharge' | 'focus' | 'resolve';

export type SkillTag =
  | 'spell'
  | 'attack'
  | 'projectile'
  | 'area'
  | 'summon'
  | 'blood'
  | 'abyss'
  | 'nature'
  | 'curse'
  | 'mark'
  | 'movement'
  | 'guard'
  | 'shapeshift';

export type TargetingMode = 'direction' | 'worldPoint' | 'self';

/**
 * How a hit interacts with the 33-tick dodge roll avoid window.
 * Only `dodgeableStrike` / `dodgeableProjectile` are ignored during the window.
 */
export type AvoidanceClass =
  | 'dodgeableStrike'
  | 'dodgeableProjectile'
  | 'groundHazard'
  | 'persistentArea'
  | 'undodgeable';

export type HitShape =
  | {
      readonly kind: 'projectileSphere';
      readonly radius: number;
      readonly speed: number;
      readonly lifetimeTicks: Tick;
      readonly pierce: boolean;
      readonly stopOnWall: boolean;
    }
  | { readonly kind: 'disk'; readonly radius: number }
  | { readonly kind: 'arcSector'; readonly radius: number; readonly angleDeg: number }
  | {
      readonly kind: 'groundZone';
      readonly radius: number;
      readonly durationTicks: Tick;
      readonly intervalTicks: Tick;
      readonly maxTargets: number;
    };

export interface DamageComponent {
  readonly type: DamageType;
  readonly baseAmount: number;
  readonly tags: readonly SkillTag[];
}

export interface Volley {
  readonly count: number;
  readonly spreadDeg: number;
  readonly pattern: 'arc' | 'ring';
}

export interface HitDefinition {
  readonly hitShape: HitShape;
  readonly damage: readonly DamageComponent[];
  readonly avoidance: AvoidanceClass;
  readonly blockable: boolean;
  readonly parryable: boolean;
  readonly staggerPower: number;
  readonly knockbackDistance: number;
  readonly maxHitsPerTargetPerAction: number;
  readonly volley?: Volley;
  readonly maxTargets?: number;
  readonly targetFilter?: 'enemiesOnly' | 'allButSelf';
}

export type EffectOp =
  | { readonly kind: 'transform'; readonly form: 'bear' | 'wolf'; readonly durationTicks: Tick }
  | {
      readonly kind: 'applyStatus';
      readonly statusId: string;
      readonly stacks: number;
      readonly durationTicks: Tick;
      readonly chance?: number;
    }
  | {
      readonly kind: 'consumeStatus';
      readonly statusId: string;
      readonly maxStacks: number;
    }
  | {
      readonly kind: 'spawnProjectile';
      readonly count: number;
      readonly spreadDeg: number;
      readonly pattern: 'arc' | 'ring';
    }
  | {
      readonly kind: 'spawnZone';
      readonly zoneId: string;
      readonly radius: number;
      readonly durationTicks: Tick;
      readonly intervalTicks: Tick;
      readonly damage: readonly DamageComponent[];
      readonly avoidance: AvoidanceClass;
      readonly maxTargets: number;
    }
  | {
      readonly kind: 'spawnSummon';
      readonly summonId: string;
      readonly maxCount: number;
      readonly durationTicks: Tick;
    }
  | {
      readonly kind: 'dealAreaDamage';
      readonly radius: number;
      readonly damage: readonly DamageComponent[];
      readonly maxTargets: number;
    }
  | {
      readonly kind: 'grantResource';
      readonly resource: ResourceKind;
      readonly amount: number;
      readonly oncePerAction: boolean;
    }
  | {
      readonly kind: 'heal';
      readonly flat?: number;
      readonly pctMaxHp?: number;
    };

export interface MovementDuringAction {
  /** 0..1 of walk speed while the action runs. */
  readonly speedMultiplier: number;
  readonly allowRetarget: boolean;
  readonly dodgeCancels: boolean;
}

/** Per-stage overrides; documented defaults live in `balance/actions.ts`. */
export interface StageRules {
  readonly moveMultiplier: number;
  readonly allowRetarget: boolean;
  readonly dodgeCancel: boolean;
  readonly guardCancel: boolean;
  readonly parryCancel: boolean;
  readonly canStartOtherAction: boolean;
}

export interface ResourceCost {
  readonly mana?: number;
  readonly secondary?: number;
}

export interface TelegraphDefinition {
  readonly kind: 'sector' | 'circle' | 'ring' | 'line';
  readonly radius: number;
  readonly angleDeg?: number;
  readonly innerRadius?: number;
  readonly followCaster: boolean;
  /** Warning starts `offsetTicks` after action start; defaults to 0. */
  readonly offsetTicks?: Tick;
  readonly warningTicks?: Tick;
  readonly colorKey: DamageType;
}

export interface SkillVisual {
  readonly animationIntentId: string;
  readonly vfxPresetId: string;
  readonly telegraphPresetId?: string;
}

export interface SkillDefinitionV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly tags: readonly SkillTag[];
  readonly slot: 'basic' | 'active' | 'utility';
  readonly targeting: TargetingMode;
  readonly phases: {
    readonly windupTicks: Tick;
    readonly activeTicks: Tick;
    readonly recoveryTicks: Tick;
  };
  readonly movement: MovementDuringAction;
  readonly stageOverrides?: Partial<Record<ActionPhase, Partial<StageRules>>>;
  readonly cooldownTicks: Tick;
  readonly retryLockoutTicks?: Tick;
  readonly costPolicy: 'onStart' | 'atActive' | 'perTick';
  readonly cost: ResourceCost;
  readonly hit?: HitDefinition;
  readonly effects: readonly EffectOp[];
  readonly telegraph?: TelegraphDefinition;
  readonly visual: SkillVisual;
  /** Dodge is implemented natively but exposed through the same action contract. */
  readonly native?: 'dodge' | 'heal';
  readonly playerAvailable?: boolean;
  readonly secondaryResource?: SecondaryResource;
}

export interface ResolvedSkill {
  readonly skill: SkillDefinitionV1;
  readonly hash: string;
  readonly cooldownTicks: Tick;
  readonly cost: ResourceCost;
  readonly damageMultiplier: number;
  readonly extraProjectiles: number;
  readonly addedTags: readonly SkillTag[];
}

export interface ActiveDefenseRules {
  readonly guardAngleDeg: number;
  readonly guardReduction: number;
  readonly guardMoveMultiplier: number;
  readonly parryActiveTicks: Tick;
  readonly parryRecoveryTicks: Tick;
  readonly parryLockoutTicks: Tick;
}

export interface DodgeRules {
  readonly durationTicks: Tick;
  readonly distance: number;
  readonly avoidStartOffset: Tick;
  readonly avoidEndOffsetExclusive: Tick;
  readonly fastPhaseTicks: Tick;
  readonly canInterruptAnotherRoll: false;
  readonly canRollThroughWalls: false;
}

export interface DamageScaling {
  readonly increasedPct: number;
  readonly reducedPct: number;
  readonly moreMultipliers: readonly number[];
  readonly perTypeIncreasedPct?: Partial<Record<DamageType, number>>;
  readonly critChance: number;
  readonly critMultiplier: number;
  readonly penetration: Partial<Record<DamageType, number>>;
}

export interface HitInstance {
  readonly tick: Tick;
  readonly sourceId: string;
  readonly actionInstanceId: string;
  readonly hitSequence: number;
  readonly targetId: string;
  readonly damage: readonly DamageComponent[];
  readonly avoidance: AvoidanceClass;
  readonly blockable: boolean;
  readonly parryable: boolean;
  readonly staggerPower: number;
  readonly knockbackDistance: number;
  readonly hitPoint: Vec2;
}

export interface HitTargetRef {
  readonly id: string;
  readonly faction: Faction;
  readonly alive: boolean;
  readonly position: Vec2;
  readonly radius: number;
}
