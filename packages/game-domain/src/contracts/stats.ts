import type { ActionInstance, AimTarget, LocomotionState, ResourceKind } from './commands';
import type { DamageType, EntityId, EntityKind, Faction, Tick, Vec2, Vec3 } from './core';
import type { AvoidanceClass, DamageComponent, HitDefinition } from './skills';

export interface CombatantStats {
  readonly level: number;
  readonly maxHp: number;
  readonly maxMana: number;
  readonly maxSecondary: number;
  readonly armor: number;
  readonly energyShieldMax: number;
  readonly critChance: number;
  readonly critMultiplier: number;
  readonly resistances: Readonly<Record<DamageType, number>>;
}

export interface EntityPose {
  readonly position: Vec3;
  /** Normalized XZ facing; not an animation Euler. */
  readonly facing: Vec2;
}

export interface BossSnapshot {
  readonly staggerCurrent: number;
  readonly staggerThreshold: number;
  readonly shieldBreakTick?: Tick;
  readonly staggeredTicksRemaining: Tick;
  readonly phase: 1 | 2 | 3;
  readonly phaseChangedAtTick: Tick;
}

export interface EntitySnapshot {
  readonly form?: 'bear' | 'wolf';
  readonly formUntilTick?: Tick;
  readonly id: EntityId;
  readonly kind: EntityKind;
  readonly faction: Faction;
  readonly archetypeId: string;
  readonly pose: EntityPose;
  readonly radius: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly mana: number;
  readonly maxMana: number;
  readonly secondary: number;
  readonly maxSecondary: number;
  readonly energyShield: number;
  readonly energyShieldMax: number;
  readonly locomotion: LocomotionState;
  readonly counterUntilTick?: Tick;
  readonly dodgeStartTick?: Tick;
  readonly action?: Readonly<ActionInstance>;
  readonly statusIds: readonly string[];
  readonly statusStacks: Readonly<Record<string, number>>;
  /** Remaining cooldown ticks per skill id (authoritative, UI renders seconds). */
  readonly cooldowns?: Readonly<Record<string, number>>;
  readonly aim?: Readonly<AimTarget>;
  readonly groundAim?: { readonly point: Vec2; readonly reason?: 'out-of-range' | 'blocked' };
  readonly healCharges?: number;
  readonly boss?: Readonly<BossSnapshot>;
  readonly summonOwnerId?: EntityId;
  readonly summonRemainingTicks?: Tick;
  readonly zone?: {
    readonly damageType?: DamageType;
    readonly radius: number;
    readonly remainingTicks: Tick;
    readonly intervalTicks: Tick;
    readonly nextPulseTick?: Tick;
    readonly danger: boolean;
    readonly avoidance: AvoidanceClass;
  };
  readonly projectile?: {
    readonly damageType?: DamageType;
    readonly radius: number;
    readonly remainingTicks: Tick;
  };
  readonly destructible?: {
    readonly broken: boolean;
    readonly maxHp: number;
  };
  readonly encounterId?: string;
}

export interface FrameSnapshot {
  readonly nextWaveId?: string;
  readonly arenaGateClosed?: boolean;
  readonly exploration?: {
    readonly arenaGateClosed: boolean;
    readonly requiredGroupsRemaining: number;
  };
  readonly expedition?: {
    readonly activeRooms?: readonly string[];
    readonly roomsRemaining: readonly string[];
    readonly exitUnlocked: boolean;
  };
  readonly tick: Tick;
  readonly runId: string;
  readonly rngStateHash: string;
  readonly contentHash: string;
  readonly dungeonRevisionHash: string;
  readonly eventSequence: number;
  readonly entities: readonly Readonly<EntitySnapshot>[];
  readonly attemptsRemaining: number;
  readonly runBonuses?: readonly string[];
  readonly outcome: RunOutcome | null;
  readonly bossHp?: number;
  readonly bossMaxHp?: number;
}

export type RunOutcome = 'victory' | 'defeat' | 'abandoned';

export type HitResolution =
  | { readonly result: 'miss'; readonly reason: 'outOfRange' | 'noLineOfSight' | 'noCollision' }
  | { readonly result: 'avoided'; readonly reason: 'dodgeWindow' }
  | { readonly result: 'parried'; readonly parryId: string }
  | { readonly result: 'blocked'; readonly damageToShield: number; readonly damageToHp: number }
  | { readonly result: 'hit'; readonly damageToShield: number; readonly damageToHp: number };

export interface DamageDealtEvent {
  readonly kind: 'DamageDealt';
  readonly tick: Tick;
  readonly sourceId: EntityId;
  readonly targetId: EntityId;
  readonly actionInstanceId: string;
  readonly amount: number;
  readonly toShield: number;
  readonly shieldBroken?: true;
  readonly toHp: number;
  readonly critical: boolean;
  readonly damageTypes: readonly DamageType[];
}

export type CombatEvent =
  | {
      readonly kind: 'FormChanged';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly form: 'bear' | 'wolf' | null;
      readonly center: Vec2;
    }
  | {
      readonly kind: 'AttackMissed';
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly actionInstanceId: string;
    }
  | {
      readonly kind: 'HealingUsed';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly amount: number;
      readonly charges: number;
    }
  | {
      readonly kind: 'ActionStarted';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly actionInstanceId: string;
      readonly actionId: string;
    }
  | {
      readonly kind: 'ActionCancelled';
      readonly spent?: {
        readonly mana: number;
        readonly secondary: number;
        readonly healCharges: number;
      };
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly actionInstanceId: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'ActionActivated';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly actionInstanceId: string;
    }
  | {
      readonly kind: 'HitResolved';
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly targetId: EntityId;
      readonly actionInstanceId: string;
      readonly resolution: HitResolution;
      readonly damageTypes: readonly DamageType[];
      readonly critical: boolean;
    }
  | {
      readonly kind: 'StatusApplied';
      readonly skillId?: string;
      readonly tick: Tick;
      readonly targetId: EntityId;
      readonly statusId: string;
      readonly stacks: number;
      readonly sourceId?: EntityId;
    }
  | {
      readonly kind: 'ComboTriggered';
      readonly consumedStacks?: number;
      readonly radius?: number;
      readonly center: Vec2;
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly comboId: string;
      readonly chainDepth: number;
      readonly targetId?: EntityId;
    }
  | {
      readonly kind: 'BossStaggered';
      readonly tick: Tick;
      readonly bossId: EntityId;
      readonly durationTicks: Tick;
    }
  | { readonly kind: 'BossStaggerEnded'; readonly tick: Tick; readonly bossId: EntityId }
  | {
      readonly kind: 'BossPhaseChanged';
      readonly tick: Tick;
      readonly bossId: EntityId;
      readonly phase: 1 | 2 | 3;
    }
  | {
      readonly kind: 'TelegraphStarted';
      readonly walkOut?: boolean;
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly actionInstanceId: string;
      readonly telegraphId: string;
      readonly followCaster?: boolean;
      readonly direction?: Vec2;
      readonly shape: 'sector' | 'circle' | 'ring' | 'line';
      readonly center: Vec2;
      readonly radius: number;
      readonly angleDeg: number;
      readonly endTick: Tick;
      readonly colorKey: DamageType;
    }
  | {
      readonly kind: 'TelegraphEnded';
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly actionInstanceId: string;
    }
  | {
      readonly kind: 'DodgeStarted';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly direction: Vec2;
      readonly avoidStartTick: Tick;
      readonly avoidEndTick: Tick;
    }
  | {
      readonly kind: 'DodgeEnded';
      readonly tick: Tick;
      readonly actorId: EntityId;
    }
  | {
      readonly kind: 'ParrySucceeded';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly sourceId: EntityId;
      readonly counterWindowTicks: Tick;
    }
  | {
      readonly kind: 'GuardBroken';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly sourceId: EntityId;
    }
  | {
      readonly kind: 'ProjectileSpawned';
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly projectileId: EntityId;
      readonly actionInstanceId: string;
    }
  | {
      readonly kind: 'ZoneSpawned';
      readonly tick: Tick;
      readonly sourceId: EntityId;
      readonly zoneId: EntityId;
      readonly actionInstanceId: string;
      readonly center: Vec2;
      readonly radius: number;
      readonly danger: boolean;
    }
  | {
      readonly kind: 'ZoneDespawned';
      readonly tick: Tick;
      readonly zoneId: EntityId;
    }
  | {
      readonly kind: 'SummonSpawned';
      readonly tick: Tick;
      readonly summonId: EntityId;
      readonly ownerId: EntityId;
    }
  | {
      readonly kind: 'SummonDespawned';
      readonly tick: Tick;
      readonly summonId: EntityId;
    }
  | {
      readonly kind: 'ObjectDestroyed';
      readonly tick: Tick;
      readonly entityId: EntityId;
      readonly sourceId?: EntityId;
    }
  | {
      readonly kind: 'EntityDied';
      readonly tick: Tick;
      readonly entityId: EntityId;
      readonly sourceId?: EntityId;
    }
  | {
      readonly kind: 'EntityDespawned';
      readonly tick: Tick;
      readonly entityId: EntityId;
      readonly reason: 'died' | 'expired' | 'left' | 'encounterReset' | 'broken';
    }
  | {
      readonly kind: 'PlayerDied';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly attemptsRemaining: number;
    }
  | {
      readonly kind: 'AttemptConsumed';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly attemptsRemaining: number;
    }
  | {
      readonly kind: 'EncounterStarted';
      readonly tick: Tick;
      readonly encounterId: string;
    }
  | {
      readonly kind: 'EncounterCleared';
      readonly tick: Tick;
      readonly encounterId: string;
    }
  | {
      readonly kind: 'CheckpointReset';
      readonly tick: Tick;
      readonly attempt: number;
    }
  | {
      readonly kind: 'RunCompleted';
      readonly tick: Tick;
      readonly runId: string;
      readonly outcome: 'victory' | 'defeat';
    }
  | DamageDealtEvent;

export type CombatEventKind = CombatEvent['kind'];

export interface TelemetryCounters {
  readonly secondaryOverflow: number;
  readonly timeToKillMobTicks: number[];
  readonly timeToKillBossTicks: number | null;
  readonly bossPhaseDurationTicks: Record<string, number>;
  readonly damageTakenBySource: Record<string, number>;
  readonly deathReason: string | null;

  readonly durationTicks: number;
  readonly hitAttempts: number;
  readonly hits: number;
  readonly misses: number;
  readonly dodgeAvoids: number;
  readonly dodgeFailed: number;
  readonly parrySuccess: number;
  readonly guardBlockedDamage: number;
  readonly basicUsage: number;
  readonly skillUsage: Readonly<Record<string, number>>;
  readonly skillCancelledByDodge: number;
  readonly manaStarvationTicks: number;
  readonly comboTriggerRate: number;
  readonly comboDamageContribution: number;
  readonly bossStaggerCount: number;
  readonly damageTakenByType: Readonly<Record<DamageType, number>>;
  readonly attemptsUsed: number;
  readonly projectilesAlivePeak: number;
  readonly hitChecks: number;
  readonly kills: number;
}

/** Captured at contact, independent of the remaining actors and client event history. */
export interface DefeatSource {
  readonly archetypeId: string;
  readonly skillId: string;
  readonly avoidance: AvoidanceClass;
  readonly statusId?: string;
}

export interface RunResult {
  readonly defeatSource?: DefeatSource;
  readonly clearedSideRooms?: readonly string[];
  readonly runId: string;
  readonly dungeonId: string;
  readonly dungeonRevision: number;
  readonly dungeonRevisionHash: string;
  readonly contentHash: string;
  readonly buildHash: string;
  readonly seed: number;
  readonly outcome: 'victory' | 'defeat';
  readonly durationTicks: number;
  readonly attemptsUsed: number;
  readonly stateHash: string;
  readonly telemetry: TelemetryCounters;
}

export interface HitDamageSummary {
  readonly components: readonly {
    readonly type: DamageType;
    readonly beforeMitigation: number;
    readonly afterMitigation: number;
  }[];
  readonly totalBeforeBlock: number;
  readonly totalAfterBlock: number;
  readonly damageToShield: number;
  readonly damageToHp: number;
  readonly blocked: boolean;
  readonly parried: boolean;
  readonly critical: boolean;
}

export interface DamageRequest {
  readonly tick: Tick;
  readonly sourceId: EntityId;
  readonly targetId: EntityId;
  readonly actionInstanceId: string;
  readonly hitSequence: number;
  readonly components: readonly DamageComponent[];
  readonly avoidance: AvoidanceClass;
  readonly blockable: boolean;
  readonly parryable: boolean;
  readonly staggerPower: number;
}

export interface ResourcePool {
  mana: number;
  secondary: number;
  energyShield: number;
}

export interface CooldownEntry {
  readonly readyAtTick: Tick;
}
