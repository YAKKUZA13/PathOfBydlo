import type { DamageType, EntityId, Tick, Vec2 } from './core';

export interface AiBehaviorProfileV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly preferredRange: { readonly min: number; readonly max: number };
  readonly decisionIntervalTicks: Tick;
  readonly maxReactionTicks: Tick;
  readonly enabledDecisions: readonly ('approach' | 'kite' | 'flank' | 'dodge' | 'attack')[];
  readonly abilityIds: readonly string[];
  readonly weights: Readonly<Record<string, number>>;
  readonly aggroRadius: number;
  readonly disengageRadius: number;
}

export interface ThreatZone {
  readonly id: EntityId;
  readonly center: Vec2;
  readonly radius: number;
  readonly endTick: Tick;
  readonly avoidance: 'groundHazard' | 'persistentArea' | 'undodgeable';
}

/** Everything AI is allowed to know on a tick. No future commands, no cursor. */
export interface PerceptionSnapshot {
  readonly tick: Tick;
  readonly selfId: EntityId;
  readonly selfPosition: Vec2;
  readonly selfHpPct: number;
  readonly targetId: EntityId | null;
  readonly targetPosition: Vec2 | null;
  readonly distanceToTarget: number;
  readonly hasLineOfSight: boolean;
  readonly threats: readonly ThreatZone[];
  readonly cooldowns: Readonly<Record<string, Tick>>;
  readonly lastDamageTick: Tick;
  readonly allyCount: number;
  readonly arena: { readonly center: Vec2; readonly radius: number } | null;
}

export interface BossAiProfileV1 {
  readonly decisionIntervalTicks: Tick;
  readonly approachSpeedMultiplier: number;
  readonly preferredRange: { readonly min: number; readonly max: number };
  /** Relative chance to pick each ability per phase; ids must match abilities. */
  readonly phaseWeights: Readonly<
    Record<'phase1' | 'phase2' | 'phase3', Readonly<Record<string, number>>>
  >;
  /** Minimum telegraph ticks regardless of phase. */
  readonly telegraphMinTicks: Tick;
}

export interface BossAbilityEntryV1 {
  readonly abilityId: string;
  readonly title: string;
  readonly skillId: string;
  readonly allowedDamageTypes: readonly DamageType[];
  readonly baseCooldownTicks: Tick;
  readonly telegraphMinTicks: Tick;
  readonly minRange: number;
  readonly maxRange: number;
  readonly threatBudgetCost: number;
  readonly damageBudgetCost: number;
  readonly projectileBudgetCost: number;
  readonly compatibilityTags: readonly string[];
}
