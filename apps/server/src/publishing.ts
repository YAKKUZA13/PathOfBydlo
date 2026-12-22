import {
  hashData,
  SIMULATION_VERSION,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type ValidationResult,
} from '@arpg/game-domain';
import { compileDungeon, parseDungeon, validateDungeon } from '@arpg/game-dungeon';
import { copyDraft, createStarterDraft } from '@arpg/game-editor';
import type {
  CreateDraftRequest,
  DraftDto,
  PublishResponse,
  ValidateDraftResponse,
} from '@arpg/game-protocol';
import { notFound, forbidden, unprocessable, badRequest } from './errors';
import { revisionKey, type DraftRecord, type JsonStore, type UserRecord } from './store';

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base.length >= 2 ? base : 'dungeon';
}

function uniqueDraftId(store: JsonStore, title: string): string {
  const db = store.data();
  const base = `${slugify(title)}-draft`;
  let index = 1;
  let id = base;
  while (db.drafts[id] || db.dungeons[id]) {
    index += 1;
    id = `${base}-${index}`;
  }
  return id;
}

export function draftToDto(draft: DraftRecord): DraftDto {
  return {
    id: draft.id,
    authorId: draft.authorId,
    title: draft.title,
    updatedAt: draft.updatedAt,
    definition: draft.definition,
    lastPlaytestHash: draft.lastPlaytestHash,
    publishedRevision: draft.publishedRevision,
  };
}

export function createDraft(
  store: JsonStore,
  catalog: ContentCatalog,
  user: UserRecord,
  request: CreateDraftRequest,
  now: () => string,
): DraftRecord {
  if (Object.values(store.data().drafts).filter((d) => d.authorId === user.id).length >= 50)
    throw unprocessable('DRAFT_LIMIT', 'Maximum 50 drafts per author.');
  const title = (request.title ?? 'Untitled Crypt').slice(0, 80) || 'Untitled Crypt';
  const id = uniqueDraftId(store, title);
  let definition: DungeonDefinitionV1;
  if (request.sourceDungeonId) {
    const db = store.data();
    const dungeon = db.dungeons[request.sourceDungeonId];
    if (!dungeon || dungeon.unlisted) throw notFound('Source dungeon not found');
    const revision = db.revisions[revisionKey(dungeon.id, dungeon.currentRevision)];
    if (!revision) throw notFound('Published revision not found');
    definition = copyDraft(
      revision.definition,
      user.id,
      id,
      `Copy of ${revision.definition.title}`,
    );
  } else {
    definition = createStarterDraft(catalog, user.id, id, title);
  }
  // Copies are new drafts. The source revision remains pinned to its own catalog.
  if (definition.combat)
    definition = {
      ...definition,
      combat: { ...definition.combat, combatRulesetVersion: catalog.combatRulesetVersion },
    };
  const draft: DraftRecord = {
    id,
    authorId: user.id,
    title,
    definition: JSON.parse(JSON.stringify(definition)) as DungeonDefinitionV1,
    updatedAt: now(),
    createdAt: now(),
    lastPlaytestHash: null,
    publishedRevision: null,
  };
  store.transaction((db) => {
    db.drafts[id] = draft;
  });
  return draft;
}

export function loadOwnDraft(store: JsonStore, userId: string, draftId: string): DraftRecord {
  const draft = store.data().drafts[draftId];
  if (!draft) throw notFound('Draft not found');
  if (draft.authorId !== userId) throw forbidden('This draft belongs to another author');
  return draft;
}

export function saveDraftDefinition(
  store: JsonStore,
  catalog: ContentCatalog,
  user: UserRecord,
  draftId: string,
  untrustedDefinition: unknown,
  now: () => string,
): { draft: DraftRecord; validation: ValidationResult } {
  const draft = loadOwnDraft(store, user.id, draftId);
  const parsed = parseDungeon(untrustedDefinition);
  if (!parsed.ok || !parsed.definition) {
    const error = badRequest(
      'SCHEMA_INVALID',
      'Draft JSON does not match DungeonDefinitionV1',
      parsed.diagnostics,
    );
    throw error;
  }
  const definition = parsed.definition;
  // Server-owned fields are never accepted from the client payload.
  const normalized: DungeonDefinitionV1 = {
    ...definition,
    id: draft.id,
    authorId: user.id,
    revision: 1,
    title: (definition.title || draft.title).slice(0, 80),
  };
  const validation = validateDungeon(normalized, catalog);
  const updated: DraftRecord = {
    ...draft,
    title: normalized.title,
    definition: JSON.parse(JSON.stringify(normalized)) as DungeonDefinitionV1,
    updatedAt: now(),
    lastPlaytestHash: draft.lastPlaytestHash,
  };
  store.transaction((db) => {
    db.drafts[draftId] = updated;
  });
  return { draft: updated, validation };
}

export function validateDraft(
  store: JsonStore,
  catalog: ContentCatalog,
  user: UserRecord,
  draftId: string,
): ValidateDraftResponse {
  const draft = loadOwnDraft(store, user.id, draftId);
  const validation = validateDungeon(draft.definition, catalog);
  return {
    valid: validation.valid,
    diagnostics: validation.diagnostics,
    difficulty: validation.difficulty
      ? {
          tier: validation.difficulty.tier,
          budget: validation.difficulty.budget,
          confidence: validation.difficulty.confidence,
        }
      : null,
    reachability: validation.reachability
      ? {
          exitReachable: validation.reachability.exitReachable,
          arenaReachable: validation.reachability.arenaReachable,
          spawnZonesReachable: validation.reachability.spawnZonesReachable,
        }
      : null,
    hazards: validation.hazards
      ? {
          safeAreaPct: validation.hazards.safeAreaPct,
          maxSimultaneousHazards: validation.hazards.maxSimultaneousHazards,
        }
      : null,
  };
}

export function registerPlaytest(
  store: JsonStore,
  catalog: ContentCatalog,
  user: UserRecord,
  draftId: string,
  draftHash: string,
  now: () => string,
): {
  draftHash: string;
  compiledRevisionHash: string;
  contentHash: string;
  seeds: readonly number[];
} {
  const draft = loadOwnDraft(store, user.id, draftId);
  const actualHash = hashData(draft.definition);
  if (actualHash !== draftHash) {
    throw unprocessable(
      'DRAFT_HASH_MISMATCH',
      'The playtested JSON differs from the saved draft. Save and playtest the same revision.',
    );
  }
  const validation = validateDungeon(draft.definition, catalog);
  if (!validation.valid) {
    throw unprocessable(
      'DRAFT_INVALID',
      'Invalid drafts cannot be playtested as a publish candidate.',
      validation.diagnostics,
    );
  }
  const compiled = compileDungeon(draft.definition, catalog);

  const seedBase = hashData({ draftHash, user: user.id });
  const seeds = [0, 1, 2, 3, 4].map((index) =>
    Number.parseInt(hashData({ seedBase, index }).slice(0, 8), 16),
  );
  store.transaction((db) => {
    const key = `${draftId}:${user.id}:${draftHash}`;
    const previous = db.playtests[key];
    if (
      previous?.simulationVersion === SIMULATION_VERSION &&
      previous.compiledRevisionHash === compiled.dungeonRevisionHash
    )
      return;
    db.playtests[key] = {
      simulationVersion: SIMULATION_VERSION,
      draftId,
      userId: user.id,
      draftHash,
      compiledRevisionHash: compiled.dungeonRevisionHash,
      at: now(),
    };
    // Only the authoritative run can attest this new compiled revision.
    db.drafts[draftId]!.lastPlaytestHash = null;
  });
  return {
    draftHash,
    compiledRevisionHash: compiled.dungeonRevisionHash,
    contentHash: compiled.contentHash,
    seeds,
  };
}

export function publishDraft(
  store: JsonStore,
  catalog: ContentCatalog,
  user: UserRecord,
  draftId: string,
  playtestHash: string,
  now: () => string,
): PublishResponse {
  const draft = loadOwnDraft(store, user.id, draftId);
  const db = store.data();
  const draftHash = hashData(draft.definition);
  if (draftHash !== playtestHash) {
    throw unprocessable(
      'PUBLISH_HASH_MISMATCH',
      'Publish requires the exact playtested draft JSON.',
    );
  }
  const playtest = db.playtests[`${draftId}:${user.id}:${draftHash}`];
  if (!playtest?.completed) {
    throw unprocessable(
      'PLAYTEST_REQUIRED',
      'Save, validate and playtest this draft before publishing.',
    );
  }
  const validation = validateDungeon(draft.definition, catalog);
  if (!validation.valid) {
    throw unprocessable(
      'DRAFT_INVALID',
      'Draft failed semantic validation.',
      validation.diagnostics,
    );
  }
  const compiled = compileDungeon(draft.definition, catalog);

  if (
    playtest.simulationVersion !== SIMULATION_VERSION ||
    playtest.compiledRevisionHash !== compiled.dungeonRevisionHash
  )
    throw unprocessable(
      'PLAYTEST_STALE',
      'Каталог или правила изменились. Повторите проверку боя и пройдите карту в редакторе перед публикацией.',
    );
  const assessment = db.assessments[`${draftHash}:${catalog.catalogHash}:${SIMULATION_VERSION}`];
  if (!assessment?.valid)
    throw unprocessable(
      'COMBAT_VALIDATION_REQUIRED',
      'Run the combat validation before publishing.',
    );

  // Server reward policy: authors propose, the server decides.
  if (draft.definition.rewardTier === 'greater' && (validation.difficulty?.budget ?? 0) < 45) {
    throw unprocessable(
      'REWARD_TIER_NOT_EARNED',
      'Greater rewards require a validated difficulty budget of at least 45.',
      validation.difficulty,
    );
  }

  const existing = db.dungeons[draft.id];
  if (existing && existing.authorId !== user.id) {
    throw unprocessable('DUNGEON_ID_TAKEN', 'Another author already uses this dungeon id.');
  }
  const nextRevision = existing ? Math.max(...existing.revisions) + 1 : 1;
  const locked: DungeonDefinitionV1 = {
    ...JSON.parse(JSON.stringify(draft.definition)),
    id: draft.id,
    authorId: user.id,
    revision: nextRevision,
  };
  const immutable = JSON.parse(JSON.stringify(locked)) as DungeonDefinitionV1;
  const compiledLocked = compileDungeon(immutable, catalog);

  store.transaction((transactionDb) => {
    if (!transactionDb.dungeons[draft.id]) {
      transactionDb.dungeons[draft.id] = {
        id: draft.id,
        authorId: user.id,
        title: immutable.title,
        createdAt: now(),
        revisions: [nextRevision],
        currentRevision: nextRevision,
        unlisted: false,
      };
    } else {
      const dungeon = transactionDb.dungeons[draft.id]!;
      dungeon.revisions.push(nextRevision);
      dungeon.currentRevision = nextRevision;
      dungeon.title = immutable.title;
    }
    transactionDb.revisions[revisionKey(draft.id, nextRevision)] = {
      dungeonId: draft.id,
      revision: nextRevision,
      revisionHash: compiledLocked.dungeonRevisionHash,
      simulationVersion: SIMULATION_VERSION,
      contentHash: compiledLocked.contentHash,
      catalogHash: catalog.catalogHash,
      definition: immutable,
      publishedAt: now(),
      difficultyTier: compiledLocked.difficulty.tier,
      difficultyBudget: compiledLocked.difficulty.budget,
      playCount: 0,
      uniqueClearUserIds: [],
      totalCombatTicks: 0,
      ratings: {},
    };
    const currentDraft = transactionDb.drafts[draftId];
    if (currentDraft) currentDraft.publishedRevision = nextRevision;
  });

  return {
    dungeonId: draft.id,
    revision: nextRevision,
    revisionHash: compiledLocked.dungeonRevisionHash,
    catalogHash: catalog.catalogHash,
  };
}

const ATLAS_ANCHORS = [
  { x: 18, y: 24 },
  { x: 38, y: 16 },
  { x: 60, y: 26 },
  { x: 80, y: 18 },
  { x: 24, y: 48 },
  { x: 46, y: 42 },
  { x: 68, y: 52 },
  { x: 87, y: 42 },
  { x: 14, y: 70 },
  { x: 36, y: 78 },
  { x: 60, y: 84 },
  { x: 82, y: 74 },
] as const;

export function atlasNodePosition(dungeonId: string): {
  x: number;
  y: number;
  size: 'small' | 'medium' | 'large';
} {
  const hash = hashData(dungeonId);
  const anchor = ATLAS_ANCHORS[Number.parseInt(hash.slice(0, 4), 16) % ATLAS_ANCHORS.length]!;
  const sizeSeed = Number.parseInt(hash.slice(8, 12), 16) % 3;
  return {
    x: anchor.x,
    y: anchor.y,
    size: sizeSeed === 0 ? 'small' : sizeSeed === 1 ? 'medium' : 'large',
  };
}

export function ratingAverage(ratings: Record<string, { stars: number }>): {
  average: number;
  count: number;
} {
  const values = Object.values(ratings).map((r) => r.stars);
  if (values.length === 0) return { average: 0, count: 0 };
  return {
    average: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100,
    count: values.length,
  };
}
