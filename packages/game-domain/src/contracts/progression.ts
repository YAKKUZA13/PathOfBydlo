import type { ModifierOp, PlayerBuildV1 } from './catalog';

export interface ItemDefinition {
  readonly id: string;
  readonly title: string;
  readonly slot: 'weapon' | 'armor' | 'charm';
  readonly requiredLevel: number;
  readonly description: string;
  readonly ops: readonly ModifierOp[];
  readonly basicSkillId?: string;
}
export interface HeroProgression {
  xp: number;
  level: number;
  builds: Record<string, PlayerBuildV1>;
  inventory: string[];
  keys: string[];
  completedDungeons: string[];
  rewardedRuns: string[];
  /** One successful detour per map, shared by all classes and revisions. */
  rewardedDetours?: string[];
  equippedCosmetic?: string;
}
export interface ProgressionGrant {
  readonly baseXp: number;
  readonly detourXp: number;
  readonly key?: string;
  readonly firstClear: boolean;
}

export const detourXpFor = (enemyCount: number) => 15 * Math.min(2, enemyCount);

export const levelFromXp = (xp: number): number =>
  Math.min(50, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 100)));
export const xpForLevel = (level: number): number => Math.max(0, (level - 1) ** 2 * 100);

export interface AuthorChain {
  id: string;
  authorId: string;
  title: string;
  dungeonIds: string[];
  publishedAt: string;
}
