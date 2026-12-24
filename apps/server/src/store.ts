import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  hashData,
  SIMULATION_VERSION,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type PlayerBuildV1,
  type RunResult,
  type HeroProgression,
  type AuthorChain,
} from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import {
  CRYPT_OF_ASHES_COURTYARD,
  SEED_DUNGEONS,
  TERRACE_REVISIONS,
  WAVE_REVISIONS,
} from '@arpg/game-content';

export interface UserRecord {
  role?: 'player' | 'moderator';
  id: string;
  displayName: string;
  createdAt: string;
}

export interface RatingRecord {
  userId: string;
  stars: number;
  at: string;
}

export interface PublishedRevisionRecord {
  simulationVersion?: string;
  dungeonId: string;
  revision: number;
  revisionHash: string;
  contentHash: string;
  catalogHash: string;
  definition: DungeonDefinitionV1;
  publishedAt: string;
  difficultyTier: string;
  difficultyBudget: number;
  playCount: number;
  uniqueClearUserIds: string[];
  totalCombatTicks: number;
  ratings: Record<string, RatingRecord>;
}

export interface DungeonRecord {
  id: string;
  authorId: string;
  title: string;
  createdAt: string;
  revisions: number[];
  currentRevision: number;
  unlisted: boolean;
}

export interface DraftRecord {
  id: string;
  authorId: string;
  title: string;
  definition: DungeonDefinitionV1;
  updatedAt: string;
  createdAt: string;
  lastPlaytestHash: string | null;
  publishedRevision: number | null;
}

export interface RewardRecord {
  key: string;
  runId: string;
  userId: string;
  dungeonId: string;
  revision: number;
  rewardId: string;
  cosmeticId: string;
  firstClear: boolean;
  grantedAt: string;
}

export interface PlaytestRecord {
  simulationVersion?: string;
  completed?: boolean;
  runId?: string;
  draftId: string;
  userId: string;
  draftHash: string;
  compiledRevisionHash: string;
  at: string;
}

export interface RunMetaRecord {
  simulationVersion?: string;
  catalogHash?: string;
  rulesetVersion?: string;
  rulesetHash?: string;
  inputBatches?: { tick: number; end: number }[];
  progression?: import('@arpg/game-domain').ProgressionGrant;
  playtest?: { draftId: string; draftHash: string };
  commandTrace?: import('@arpg/game-domain').CombatCommand[];
  runId: string;
  userId: string;
  dungeonId: string;
  revision: number;
  revisionHash: string;
  contentHash: string;
  buildHash: string;
  build: PlayerBuildV1;
  seed: number;
  status: 'active' | 'victory' | 'defeat' | 'abandoned';
  startedAt: string;
  finishedAt: string | null;
  result: RunResult | null;
  finalSnapshot: import('@arpg/game-domain').FrameSnapshot | null;
}

export interface SessionRecord {
  expiresAt?: string;
  userId: string;
  createdAt: string;
}

export interface Db {
  assessments: Record<
    string,
    {
      draftHash: string;
      catalogHash: string;
      trials: import('./dynamic-validation').ValidationTrial[];
      valid: boolean;
      confidence: string;
      at: string;
    }
  >;
  credentials: Record<string, { userId: string; salt: string; hash: string }>;
  heroes: Record<string, HeroProgression>;
  catalogs: Record<string, ContentCatalog>;
  chains: Record<string, AuthorChain>;
  reports: Record<
    string,
    {
      id: string;
      dungeonId: string;
      userId: string;
      reason: string;
      status: 'open' | 'resolved';
      at: string;
      decision?: string;
    }
  >;
  version: 1;
  users: Record<string, UserRecord>;
  sessions: Record<string, SessionRecord>;
  dungeons: Record<string, DungeonRecord>;
  revisions: Record<string, PublishedRevisionRecord>;
  drafts: Record<string, DraftRecord>;
  rewards: Record<string, RewardRecord>;
  playtests: Record<string, PlaytestRecord>;
  runs: Record<string, RunMetaRecord>;
}

export function revisionKey(dungeonId: string, revision: number): string {
  return `${dungeonId}:${revision}`;
}

export function emptyDb(): Db {
  return {
    credentials: {},
    heroes: {},
    catalogs: {},
    chains: {},
    reports: {},
    assessments: {},
    version: 1,
    users: {},
    sessions: {},
    dungeons: {},
    revisions: {},
    drafts: {},
    rewards: {},
    playtests: {},
    runs: {},
  };
}

const SEED_USERS: UserRecord[] = [
  {
    id: 'user_001',
    displayName: 'Ashen Cartographer',
    createdAt: '2026-10-01T10:00:00.000Z',
  },
  {
    id: 'user_002',
    displayName: 'Pale Pilgrim',
    createdAt: '2026-10-02T11:00:00.000Z',
  },
  {
    id: 'user_003',
    displayName: 'Lantern Keeper',
    createdAt: '2026-10-03T12:00:00.000Z',
  },
];

function addPublishedRevision(
  db: Db,
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
  now: () => string,
): boolean {
  if (!db.users[definition.authorId]) return false;
  const key = revisionKey(definition.id, definition.revision);
  if (db.revisions[key]) return false;
  const compiled = compileDungeon(definition, catalog);
  const dungeon = db.dungeons[definition.id];
  if (dungeon) {
    dungeon.revisions.push(definition.revision);
    dungeon.currentRevision = definition.revision;
  } else {
    db.dungeons[definition.id] = {
      id: definition.id,
      authorId: definition.authorId,
      title: definition.title,
      createdAt: now(),
      revisions: [definition.revision],
      currentRevision: definition.revision,
      unlisted: false,
    };
  }
  db.revisions[key] = {
    dungeonId: definition.id,
    revision: definition.revision,
    revisionHash: compiled.dungeonRevisionHash,
    contentHash: compiled.contentHash,
    catalogHash: catalog.catalogHash,
    simulationVersion: SIMULATION_VERSION,
    definition: JSON.parse(JSON.stringify(definition)) as DungeonDefinitionV1,
    publishedAt: now(),
    difficultyTier: compiled.difficulty.tier,
    difficultyBudget: compiled.difficulty.budget,
    playCount: 0,
    uniqueClearUserIds: [],
    totalCombatTicks: 0,
    ratings: {},
  };
  return true;
}

/** Seed the published atlas with the approved maps from the content package. */
export function seedDb(catalog: ContentCatalog, now = () => new Date().toISOString()): Db {
  const db = emptyDb();
  for (const user of SEED_USERS) db.users[user.id] = { ...user };
  mergeSeedDungeons(db, catalog, now);
  return db;
}

/** Adds seed revisions that are missing from an existing store (safe upsell on upgrade). */
export function mergeSeedDungeons(
  db: Db,
  catalog: ContentCatalog,
  now = () => new Date().toISOString(),
): boolean {
  let changed = false;
  for (const definition of SEED_DUNGEONS) {
    // Older pinned catalogs may predate a published template or its boss.
    if (!catalog.templates[definition.templateId] || !catalog.bosses[definition.boss.archetypeId]) continue;
    if (!db.dungeons[definition.id] && addPublishedRevision(db, definition, catalog, now))
      changed = true;
  }
  // Stores can carry the original under a higher revision after a rules update.
  // Only append to an unchanged official map. Player drafts and forks stay pinned.
  const upgrades = [...WAVE_REVISIONS, ...TERRACE_REVISIONS];
  if (catalog.templates[CRYPT_OF_ASHES_COURTYARD.templateId]?.exploration)
    upgrades.push(CRYPT_OF_ASHES_COURTYARD);
  for (const upgrade of upgrades) {
    const original = SEED_DUNGEONS.find((d) => d.id === upgrade.id);
    const dungeon = db.dungeons[upgrade.id];
    if (!original || !dungeon || dungeon.authorId !== original.authorId) continue;
    const current = db.revisions[revisionKey(dungeon.id, dungeon.currentRevision)];
    if (
      !current ||
      hashData({ ...current.definition, revision: original.revision }) !== hashData(original)
    )
      continue;
    const revision = Math.max(...dungeon.revisions) + 1;
    if (addPublishedRevision(db, { ...upgrade, revision }, catalog, now)) changed = true;
  }
  return changed;
}

/**
 * Transactional JSON document store. A single-process server writes atomically
 * (temp file + rename); the repository interface keeps a PostgreSQL adapter a
 * drop-in replacement later (see ADR-002).
 */
export class JsonStore {
  private db: Db;

  constructor(
    readonly filePath: string,
    catalog: ContentCatalog,
    seed = true,
  ) {
    let changed = false;
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Db;
      this.db = { ...emptyDb(), ...parsed };
      changed = seed && mergeSeedDungeons(this.db, catalog);
    } else {
      this.db = seed ? seedDb(catalog) : emptyDb();
      changed = true;
    }
    if (!this.db.catalogs[catalog.catalogHash]) {
      this.db.catalogs[catalog.catalogHash] = structuredClone(catalog);
      changed = true;
    }
    // Official maps need a new pinned revision when the roster expands.
    // Preserve the original revisions and never upgrade an author's edited map.
    if (seed)
      for (const definition of [
        ...SEED_DUNGEONS,
        CRYPT_OF_ASHES_COURTYARD,
        ...WAVE_REVISIONS,
        ...TERRACE_REVISIONS,
      ]) {
        const dungeon = this.db.dungeons[definition.id];
        if (!dungeon || dungeon.authorId !== definition.authorId) continue;
        const current = this.db.revisions[revisionKey(dungeon.id, dungeon.currentRevision)];
        const pinned = current && this.db.catalogs[current.catalogHash];
        if (
          !current ||
          (current.simulationVersion === SIMULATION_VERSION &&
            pinned?.combatRulesetVersion === catalog.combatRulesetVersion &&
            pinned.rulesetHash === catalog.rulesetHash &&
            Object.keys(catalog.classes).every((id) => pinned.classes[id])) ||
          hashData({ ...current.definition, revision: 1 }) !==
            hashData({ ...definition, revision: 1 })
        )
          continue;
        const revision = Math.max(...dungeon.revisions) + 1,
          locked = { ...definition, revision },
          compiled = compileDungeon(locked, catalog);
        this.db.revisions[revisionKey(dungeon.id, revision)] = {
          ...structuredClone(current),
          definition: structuredClone(locked),
          revision,
          revisionHash: compiled.dungeonRevisionHash,
          contentHash: compiled.contentHash,
          catalogHash: catalog.catalogHash,
          simulationVersion: SIMULATION_VERSION,
          playCount: 0,
          uniqueClearUserIds: [],
          ratings: {},
          totalCombatTicks: 0,
          publishedAt: new Date().toISOString(),
        };
        dungeon.revisions.push(revision);
        dungeon.currentRevision = revision;
        changed = true;
      }
    if (changed) this.flush();
  }

  data(): Db {
    return this.db;
  }

  transaction<T>(mutate: (db: Db) => T): T {
    const before = structuredClone(this.db);
    try {
      const result = mutate(this.db);
      this.flush();
      return result;
    } catch (error) {
      this.db = before;
      throw error;
    }
  }

  private flush(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db), 'utf8');
    renameSync(tmp, this.filePath);
  }
}

export function findDraftHash(definition: DungeonDefinitionV1): string {
  return hashData(definition);
}
