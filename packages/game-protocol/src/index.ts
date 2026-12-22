/**
 * @arpg/game-protocol — DTOs shared by the web client and the API server.
 * No engine imports; all payloads are JSON-serializable.
 */
import type {
  CombatCommand,
  CombatEvent,
  DamageType,
  DungeonDefinitionV1,
  FrameSnapshot,
  PlayerBuildV1,
  RunOutcome,
  TelemetryCounters,
  ValidationDiagnostic,
} from '@arpg/game-domain';

export interface UserDto {
  readonly role?: 'player' | 'moderator';
  readonly id: string;
  readonly displayName: string;
  readonly createdAt: string;
}

export interface AuthRequest {
  readonly userId: string;
}

export interface AuthResponse {
  readonly token: string;
  readonly user: UserDto;
}

export interface ApiError {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
  };
}

export interface DungeonSummaryDto {
  readonly id: string;
  readonly revision: number;
  readonly title: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly templateId: string;
  readonly themeId: string;
  readonly rewardTier: string;
  readonly firstClearReward?: { readonly id: string; readonly title: string };
  readonly difficultyTier: string;
  readonly revisionHash: string;
  readonly publishedAt: string;
  readonly plays: number;
  readonly uniqueClears: number;
  readonly ratingAverage: number;
  readonly ratingCount: number;
  readonly thumbnail: string;
}

export interface AtlasNodeDto {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly size: 'small' | 'medium' | 'large';
  readonly dungeon: DungeonSummaryDto;
}

export interface AtlasResponse {
  readonly nodes: readonly AtlasNodeDto[];
  readonly total: number;
}

export interface DungeonDetailResponse {
  readonly simulationVersion?: string;
  readonly catalogHash?: string;
  readonly summary: DungeonSummaryDto;
  readonly definition: DungeonDefinitionV1;
  readonly diagnostics: readonly ValidationDiagnostic[];
  readonly publishedRevisions: readonly number[];
}

export interface RevisionResponse {
  readonly simulationVersion?: string;
  readonly dungeonId: string;
  readonly revision: number;
  readonly revisionHash: string;
  readonly catalogHash: string;
  readonly publishedAt: string;
  readonly definition: DungeonDefinitionV1;
}

export interface DraftDto {
  readonly id: string;
  readonly authorId: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly definition: DungeonDefinitionV1;
  readonly lastPlaytestHash: string | null;
  readonly publishedRevision: number | null;
}

export interface CreateDraftRequest {
  readonly sourceDungeonId?: string;
  readonly title?: string;
}

export interface SaveDraftRequest {
  readonly definition: unknown;
}

export interface SaveDraftResponse {
  readonly draft: DraftDto;
  readonly valid: boolean;
  readonly diagnostics: readonly ValidationDiagnostic[];
}

export interface ValidateDraftResponse {
  readonly valid: boolean;
  readonly diagnostics: readonly ValidationDiagnostic[];
  readonly difficulty: {
    readonly tier: string;
    readonly budget: number;
    readonly confidence: string;
  } | null;
  readonly reachability: {
    readonly exitReachable: boolean;
    readonly arenaReachable: boolean;
    readonly spawnZonesReachable: Readonly<Record<string, boolean>>;
  } | null;
  readonly hazards: {
    readonly safeAreaPct: number;
    readonly maxSimultaneousHazards: number;
  } | null;
}

export interface PlaytestRequest {
  readonly draftHash: string;
}

export interface PlaytestResponse {
  readonly run?: StartRunResponse;
  readonly draftHash: string;
  readonly compiledRevisionHash: string;
  readonly contentHash: string;
  readonly seeds: readonly number[];
}

export interface PublishRequest {
  readonly playtestHash: string;
}

export interface PublishResponse {
  readonly dungeonId: string;
  readonly revision: number;
  readonly revisionHash: string;
  readonly catalogHash: string;
}

export interface StartRunRequest {
  readonly chainId?: string;
  readonly dungeonId: string;
  readonly revision?: number;
  readonly build?: PlayerBuildV1;
}

export interface StartRunResponse {
  readonly build?: PlayerBuildV1;
  readonly catalogHash?: string;
  readonly runId: string;
  readonly seed: number;
  readonly dungeonId: string;
  readonly dungeonRevision: number;
  readonly dungeonRevisionHash: string;
  readonly contentHash: string;
  readonly buildHash: string;
  readonly serverTick: number;
  readonly snapshot: FrameSnapshot;
  readonly attemptsRemaining: number;
}

export interface RunStepRequest {
  readonly expectedTick: number;
  readonly steps: number;
  readonly commands: readonly CombatCommand[];
}

export interface RunStepResponse {
  readonly serverTick: number;
  readonly stateHash: string;
  readonly snapshot: FrameSnapshot;
  readonly events: readonly CombatEvent[];
  readonly finished: boolean;
  readonly result?: RunResultDto;
}

export interface RewardGrantDto {
  readonly rewardId: string;
  readonly title: string;
  readonly cosmeticId: string;
  readonly grantedAt: string;
  readonly firstClear: boolean;
}

export interface RunResultDto {
  readonly defeatSource?: import('@arpg/game-domain').DefeatSource;
  readonly progression?: import('@arpg/game-domain').ProgressionGrant;
  readonly clearedSideRooms?: readonly string[];
  readonly runId: string;
  readonly dungeonId: string;
  readonly dungeonRevision: number;
  readonly dungeonRevisionHash: string;
  readonly outcome: Exclude<RunOutcome, 'abandoned'>;
  readonly durationTicks: number;
  readonly attemptsUsed: number;
  readonly stateHash: string;
  readonly telemetry: TelemetryCounters;
  readonly rewards: readonly RewardGrantDto[];
}

export interface RunStatusResponse {
  readonly runId: string;
  readonly status: 'active' | 'victory' | 'defeat' | 'abandoned';
  readonly serverTick: number;
  readonly snapshot: FrameSnapshot;
  readonly result?: RunResultDto;
}

export interface CreatorStatsResponse {
  readonly userId: string;
  readonly displayName: string;
  readonly dungeonCount: number;
  readonly totalPlays: number;
  readonly uniqueClears: number;
  readonly averageRating: number;
  readonly ratingCount: number;
  readonly dungeons: readonly {
    readonly dungeonId: string;
    readonly title: string;
    readonly revision: number;
    readonly plays: number;
    readonly uniqueClears: number;
    readonly ratingAverage: number;
  }[];
}

export interface RateDungeonRequest {
  readonly stars: number;
}

export interface RateDungeonResponse {
  readonly dungeonId: string;
  readonly ratingAverage: number;
  readonly ratingCount: number;
}

export interface LeaderboardResponse {
  readonly players?: readonly {
    userId: string;
    displayName: string;
    uniqueClears: number;
    level: number;
  }[];
  readonly authors: readonly {
    readonly userId: string;
    readonly displayName: string;
    readonly uniqueClears: number;
    readonly dungeonCount: number;
  }[];
  readonly dungeons: readonly {
    readonly dungeonId: string;
    readonly title: string;
    readonly authorName: string;
    readonly ratingAverage: number;
    readonly uniqueClears: number;
  }[];
}

export interface DamageTypesInfo {
  readonly types: readonly DamageType[];
}

export interface ProfileResponse {
  readonly user: UserDto;
  readonly rewards: readonly RewardGrantDto[];
  readonly dungeons: readonly DungeonSummaryDto[];
}
