import type { BossAbilityEntryV1, BossAiProfileV1 } from './ai';
import type { RewardTier } from './catalog';
import type { DamageType, Tick, Vec2 } from './core';

export type DungeonLifecycleState =
  | 'draft'
  | 'validation_failed'
  | 'private_test'
  | 'published_revision'
  | 'deprecated'
  | 'unlisted';

export interface PlacementV1 {
  readonly id: string;
  readonly prefabId: string;
  readonly position: readonly [number, number, number];
  readonly rotationY: 0 | 90 | 180 | 270;
}

export interface EncounterBatch {
  readonly mobId: string;
  readonly count: number;
  /** Offset from encounter activation. Zero joins the opening group. */
  readonly delayTicks: number;
}

export interface EncounterDefinitionV1 {
  readonly reinforcements?: readonly EncounterBatch[];
  readonly id: string;
  readonly mobId: string;
  readonly count: number;
  readonly spawnZoneId: string;
  readonly healthMultiplier?: number;
  readonly damageMultiplier?: number;
  readonly speedMultiplier?: number;
}

export interface BossSelectionV1 {
  readonly resistanceDelta?: Partial<Record<DamageType, number>>;
  readonly archetypeId: string;
  readonly arenaId: string;
  readonly selectedAbilityIds: readonly [string, string, string];
  readonly damageOverrides: Readonly<Record<string, DamageType>>;
  readonly healthMultiplier?: number;
  readonly damageMultiplier?: number;
  readonly speedMultiplier?: number;
}

export interface DungeonCombatRulesV1 {
  readonly schemaVersion: 1;
  readonly combatRulesetVersion: string;
  readonly boss: BossSelectionV1;
  readonly enemyOverrides: Readonly<
    Record<
      string,
      {
        readonly healthMultiplier?: number;
        readonly damageType?: DamageType;
        readonly damageMultiplier?: number;
        readonly speedMultiplier?: number;
        readonly resistanceDelta?: Partial<Record<DamageType, number>>;
      }
    >
  >;
  readonly mapRules: readonly {
    readonly ruleId: string;
    readonly version: number;
    readonly parameters: Readonly<Record<string, number>>;
  }[];
  readonly rewardProposalId?: string;
}

/** The ARPG's own dungeon contract (SPEC §5.1). Not a Voxkera contract. */
export interface DungeonDefinitionV1 {
  readonly spawnZones?: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
  readonly schemaVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly title: string;
  readonly authorId: string;
  readonly templateId: string;
  readonly environment: { readonly seed: number; readonly themeId: string };
  readonly placements: readonly PlacementV1[];
  readonly spawn: { readonly position: readonly [number, number, number] };
  readonly exit: { readonly position: readonly [number, number, number] };
  readonly encounters: readonly EncounterDefinitionV1[];
  readonly boss: BossSelectionV1;
  readonly rewardTier: RewardTier;
  readonly combat?: DungeonCombatRulesV1;
}

export interface ValidationDiagnostic {
  readonly code: string;
  readonly jsonPointer: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly suggestedFix?: string;
}

export interface ReachabilityReport {
  readonly exitReachable: boolean;
  readonly arenaReachable: boolean;
  readonly spawnZonesReachable: Readonly<Record<string, boolean>>;
  readonly checkedCells: number;
}

export interface HazardCoverageReport {
  readonly arenaArea: number;
  readonly safeAreaPct: number;
  readonly maxSimultaneousHazards: number;
}

export interface DifficultyAssessment {
  readonly tier: 'trivial' | 'standard' | 'hard' | 'extreme';
  readonly budget: number;
  readonly maxBudget: number;
  readonly warnings: readonly ValidationDiagnostic[];
  readonly validity: 'valid' | 'invalid';
  readonly confidence: 'static' | 'simulated';
  readonly catalogHash: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly diagnostics: readonly ValidationDiagnostic[];
  readonly reachability?: ReachabilityReport;
  readonly hazards?: HazardCoverageReport;
  readonly difficulty?: DifficultyAssessment;
}

export interface CompiledObstacle {
  readonly id: string;
  readonly placementId: string;
  readonly prefabId: string;
  readonly shape: 'box' | 'circle';
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly radius: number;
  readonly height: number;
  readonly rotationY: number;
  readonly blocksNav: boolean;
  readonly blocksProjectiles: boolean;
  readonly blocksLineOfSight: boolean;
  readonly destructible?: {
    readonly maxHealth: number;
    readonly debrisPresetId: string;
    readonly navOccupancyPolicy: 'solid' | 'passableWhenBroken';
  };
}

export interface CompiledMobTuning {
  readonly damageType?: DamageType;
  readonly healthMultiplier: number;
  readonly damageMultiplier: number;
  readonly speedMultiplier: number;
  readonly resistanceDelta: Partial<Record<DamageType, number>>;
}

export interface CompiledEncounter extends CompiledMobTuning {
  /** Includes the opening batch, ordered by arrival. Absent on legacy maps. */
  readonly batches?: readonly (EncounterBatch & CompiledMobTuning)[];
  readonly encounterId: string;
  readonly mobId: string;
  /** Total across all batches, including delayed arrivals. */
  readonly count: number;
  readonly spawnZoneId: string;
  readonly spawnZone: { readonly x: number; readonly z: number; readonly radius: number };
  readonly initialPositions?: readonly Vec2[];
  readonly optional?: boolean;
}

export interface CompiledBossAbility {
  readonly abilityId: string;
  readonly skillId: string;
  readonly damageType: DamageType;
  readonly entry: BossAbilityEntryV1;
}

export interface CompiledBoss {
  readonly archetypeId: string;
  readonly arenaId: string;
  readonly abilityIds: readonly [string, string, string];
  readonly abilities: readonly CompiledBossAbility[];
  readonly healthMultiplier: number;
  readonly damageMultiplier: number;
  readonly speedMultiplier: number;
  readonly resistanceDelta: Partial<Record<DamageType, number>>;
  readonly ai: BossAiProfileV1;
  /** Additional ability ids are available in the archetype pool (S3 target). */
  readonly poolAbilityIds: readonly string[];
}

export interface CompiledDungeon {
  readonly exploration?: ExplorationLayout;
  readonly expedition?: {
    readonly seed: number;
    readonly rooms: readonly ExpeditionRoom[];
    readonly floor: readonly DungeonFloorSection[];
    readonly alternate: readonly Vec2[];
  };
  readonly schemaVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly title: string;
  readonly authorId: string;
  readonly templateId: string;
  readonly themeId: string;
  readonly floorY: number;
  readonly bounds: {
    readonly minX: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxZ: number;
  };
  readonly spawn: { readonly x: number; readonly z: number };
  readonly exit: { readonly x: number; readonly z: number };
  readonly obstacles: readonly CompiledObstacle[];
  readonly spawnZones: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
  readonly arenas: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
  readonly encounters: readonly CompiledEncounter[];
  readonly boss: CompiledBoss;
  readonly mapRules: readonly {
    readonly ruleId: string;
    readonly version: number;
    readonly parameters: Readonly<Record<string, number>>;
  }[];
  readonly rewardTier: RewardTier;
  readonly catalogHash: string;
  readonly contentHash: string;
  /** Immutable revision hash over the canonical definition + catalog hash. */
  readonly dungeonRevisionHash: string;
  readonly difficulty: DifficultyAssessment;
  readonly attemptsPerRun: number;
  readonly maxAliveMobs: number;
}

export interface DungeonFloorSection {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

export interface ExplorationLayout {
  readonly bossApproach: Vec2;
  readonly noticeDistance: number;
  readonly optionalSpawnZoneIds: readonly string[];
  readonly floorSections: readonly (DungeonFloorSection & {
    readonly kind: 'court' | 'passage' | 'chamber';
  })[];
}

export interface ExpeditionRoom extends DungeonFloorSection {
  readonly id: string;
  readonly kind: 'entrance' | 'combat' | 'exit';
  readonly landmark?: Vec2;
}

export interface EncounterProgress {
  readonly encounterId: string;
  readonly status: 'pending' | 'active' | 'cleared';
  readonly startedAtTick?: Tick;
}
