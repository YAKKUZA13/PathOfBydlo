import { parseCommands } from './commands';
import {
  hashData,
  catalogIssue,
  SIMULATION_VERSION,
  encounterCount,
  resolveBuild,
  defaultBuildFor,
  validateBuild,
  RUN_TICK_LIMIT,
  type ContentCatalog,
  type FrameSnapshot,
  type PlayerBuildV1,
  type RunResult,
} from '@arpg/game-domain';
import { compileDungeon, contentHashOf, dungeonRevisionHash } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';
import type {
  RewardGrantDto,
  RunResultDto,
  RunStatusResponse,
  RunStepRequest,
  RunStepResponse,
  StartRunResponse,
} from '@arpg/game-protocol';
import { conflict, forbidden, notFound, badRequest, unprocessable } from './errors';
import {
  revisionKey,
  type PublishedRevisionRecord,
  type JsonStore,
  type RunMetaRecord,
  type UserRecord,
} from './store';
import { REWARD_TIER_DEFAULT } from '@arpg/game-content';
import { ensureHero, grantProgression } from './accounts';

interface RunSession {
  lastSeen: number;
  meta: RunMetaRecord;
  simulation: Simulation;
  lastSnapshot: FrameSnapshot;
}

export interface RunManagerOptions {
  readonly seedFactory?: () => number;
  readonly runIdFactory?: () => string;
  readonly now?: () => string;
  readonly maxStepsPerRequest?: number;
}

function defaultSeed(): number {
  return Math.floor(Math.random() * 2_147_483_647);
}

function defaultRunId(): string {
  return `run_${hashData(`${Date.now()}:${Math.random()}`).slice(0, 12)}`;
}

/**
 * Server-authoritative solo run service (COMBAT_SYSTEM В§14).
 * The client sends inputs; only this manager steps the authoritative simulation.
 */
export class RunManager {
  private readonly sessions = new Map<string, RunSession>();
  private readonly seedFactory: () => number;
  private readonly runIdFactory: () => string;
  private readonly now: () => string;
  private readonly maxSteps: number;

  constructor(
    private readonly store: JsonStore,
    private readonly catalog: ContentCatalog,
    options: RunManagerOptions = {},
  ) {
    this.seedFactory = options.seedFactory ?? defaultSeed;
    this.runIdFactory = options.runIdFactory ?? defaultRunId;
    this.now = options.now ?? (() => new Date().toISOString());
    this.maxSteps = options.maxStepsPerRequest ?? 6;
  }

  start(
    user: UserRecord,
    dungeonId: string,
    revisionInput?: number,
    buildInput?: PlayerBuildV1,
    chainId?: string,
  ): StartRunResponse {
    this.expire();
    if ([...this.sessions.values()].filter((s) => s.meta.userId === user.id).length >= 3)
      throw conflict('RUN_LIMIT', 'Finish or abandon an active run first.');
    const db = this.store.data();
    const dungeon = db.dungeons[dungeonId];
    if (!dungeon || dungeon.unlisted) throw notFound('Dungeon not found');
    const revision = revisionInput ?? dungeon.currentRevision;
    const published = db.revisions[revisionKey(dungeonId, revision)];
    if (!published) throw notFound('Published revision not found');

    if (chainId) {
      const chain = db.chains[chainId],
        index = chain?.dungeonIds.indexOf(dungeonId) ?? -1;
      if (!chain || index < 0) throw badRequest('CHAIN_INVALID', 'Map is not in this chain.');
      const hero = ensureHero(this.store, user, this.catalog);
      if (index > 0 && !hero.keys.includes(`author-key:${chain.dungeonIds[index - 1]}`))
        throw forbidden('Earn the previous map key before starting this chain step.');
    }
    return this.open(user, published, buildInput);
  }

  startPlaytest(
    user: UserRecord,
    draftId: string,
    draftHash: string,
    buildInput?: PlayerBuildV1,
  ): StartRunResponse {
    this.expire();
    if ([...this.sessions.values()].filter((s) => s.meta.userId === user.id).length >= 3)
      throw conflict('RUN_LIMIT', 'Finish an active run first.');
    const draft = this.store.data().drafts[draftId];
    if (!draft || draft.authorId !== user.id)
      throw forbidden('This draft belongs to another author.');
    if (hashData(draft.definition) !== draftHash)
      throw conflict('DRAFT_HASH_MISMATCH', 'Save the current draft first.');
    const compiled = compileDungeon(draft.definition, this.catalog);
    const published: PublishedRevisionRecord = {
      dungeonId: draft.id,
      revision: draft.definition.revision,
      definition: draft.definition,
      revisionHash: compiled.dungeonRevisionHash,
      contentHash: compiled.contentHash,
      catalogHash: this.catalog.catalogHash,
      simulationVersion: SIMULATION_VERSION,
      publishedAt: this.now(),
      difficultyTier: compiled.difficulty.tier,
      difficultyBudget: compiled.difficulty.budget,
      playCount: 0,
      uniqueClearUserIds: [],
      totalCombatTicks: 0,
      ratings: {},
    };
    return this.open(user, published, buildInput ?? defaultBuildFor(this.catalog, 'witch'), {
      draftId,
      draftHash,
    });
  }

  private open(
    user: UserRecord,
    published: PublishedRevisionRecord,
    buildInput?: PlayerBuildV1,
    playtest?: { draftId: string; draftHash: string },
  ): StartRunResponse {
    const dungeonId = published.dungeonId,
      revision = published.revision;
    const catalog = this.store.data().catalogs[published.catalogHash];
    const issue = catalogIssue(
      published.catalogHash,
      catalog,
      this.catalog,
      published.simulationVersion,
    );
    if (issue) throw conflict(issue.code, issue.message);
    if (!catalog) throw notFound('Каталог карты не найден.');
    if (
      published.definition.id !== dungeonId ||
      published.definition.revision !== revision ||
      contentHashOf(published.definition) !== published.contentHash ||
      dungeonRevisionHash(published.definition, catalog) !== published.revisionHash
    )
      throw conflict(
        'REVISION_HASH_MISMATCH',
        'Сохранённая карта не совпадает с опубликованной ревизией. Восстановите оригинал из резервной копии или опубликуйте проверенную копию.',
      );
    const hero = ensureHero(this.store, user, catalog);
    const build = buildInput ??
      hero.builds.witch ?? { ...defaultBuildFor(catalog, 'witch'), level: hero.level };
    const diagnostics = validateBuild(catalog, build);
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) {
      throw badRequest(
        'BUILD_INVALID',
        `Сборка несовместима с каталогом карты (${errors[0]!.code}). Выберите стандартную сборку или исправьте навыки и снаряжение в профиле.`,
        errors,
      );
    }
    if (
      !playtest &&
      (build.level > hero.level ||
        (build.equipmentIds ?? []).some((id) => !hero.inventory.includes(id)) ||
        build.artifactIds.some((id) => !hero.keys.includes(id)))
    )
      throw forbidden('This build exceeds the saved hero level or owned equipment.');
    const resolved = resolveBuild(catalog, build);
    const compiled = compileDungeon(published.definition, catalog);
    const runId = this.runIdFactory();
    const seed = this.seedFactory();
    const simulation = new Simulation({
      runId,
      seed,
      catalog,
      dungeon: compiled,
      build: resolved,
      rulesetVersion: catalog.combatRulesetVersion,
    });
    const meta: RunMetaRecord = {
      runId,
      playtest,
      userId: user.id,
      dungeonId,
      revision,
      revisionHash: published.revisionHash,
      contentHash: published.contentHash,
      catalogHash: catalog.catalogHash,
      simulationVersion: SIMULATION_VERSION,
      rulesetVersion: catalog.combatRulesetVersion,
      rulesetHash: catalog.rulesetHash,
      commandTrace: [],
      inputBatches: [],
      buildHash: resolved.hash,
      build,
      seed,
      status: 'active',
      startedAt: this.now(),
      finishedAt: null,
      result: null,
      finalSnapshot: null,
    };
    const snapshot = simulation.getSnapshot() as FrameSnapshot;
    this.store.transaction((transactionDb) => {
      transactionDb.runs[runId] = meta;
      const record = transactionDb.revisions[revisionKey(dungeonId, revision)];
      if (record && !playtest) record.playCount += 1;
    });
    this.sessions.set(runId, { meta, simulation, lastSnapshot: snapshot, lastSeen: Date.now() });

    return {
      runId,
      build,
      catalogHash: catalog.catalogHash,
      seed,
      dungeonId,
      dungeonRevision: revision,
      dungeonRevisionHash: published.revisionHash,
      contentHash: published.contentHash,
      buildHash: resolved.hash,
      serverTick: simulation.currentTick,
      snapshot,
      attemptsRemaining: snapshot.attemptsRemaining,
    };
  }

  step(user: UserRecord, runId: string, request: RunStepRequest): RunStepResponse {
    const session = this.sessions.get(runId);
    if (!session) {
      const meta = this.store.data().runs[runId];
      if (!meta) throw notFound('Run not found');
      if (meta.userId !== user.id) throw forbidden('This run belongs to another player');
      if (meta.result && meta.finalSnapshot)
        return {
          serverTick: meta.finalSnapshot.tick + 1,
          stateHash: meta.result.stateHash,
          snapshot: meta.finalSnapshot,
          events: [],
          finished: true,
          result: this.resultDto(meta),
        };
      throw conflict('RUN_EXPIRED', 'The authoritative session ended; start a new run.');
    }
    if (session.meta.userId !== user.id) throw forbidden('This run belongs to another player');
    session.lastSeen = Date.now();
    if (session.meta.status !== 'active') {
      return this.finishedResponse(session);
    }
    if (
      !Number.isInteger(request.expectedTick) ||
      request.expectedTick !== session.simulation.currentTick
    ) {
      throw conflict(
        'TICK_MISMATCH',
        'Client tick does not match the authoritative session tick.',
        {
          serverTick: session.simulation.currentTick,
        },
      );
    }
    if (!Number.isInteger(request.steps) || request.steps < 1 || request.steps > this.maxSteps) {
      throw badRequest('STEP_COUNT', `steps must be an integer in 1..${this.maxSteps}`);
    }
    const commands = parseCommands(request.commands);
    if (commands.length > this.maxSteps * 12) {
      throw badRequest('COMMAND_FLOOD', 'Too many commands in one batch.');
    }
    for (const command of commands) {
      if (!command || typeof command !== 'object')
        throw badRequest('COMMAND_INVALID', 'Malformed command');
      if (command.actorId !== 'player') {
        throw badRequest('COMMAND_ACTOR', 'Only the run player may issue commands.');
      }
      if (!Number.isInteger(command.tick))
        throw badRequest('COMMAND_TICK', 'Command tick must be an integer.');
      if (
        command.tick < session.simulation.currentTick ||
        command.tick >= session.simulation.currentTick + request.steps
      ) {
        throw badRequest('COMMAND_TICK_RANGE', 'Command tick is outside the accepted window.');
      }
    }
    const trace = (session.meta.commandTrace ??= []);
    if (trace.length + commands.length > 150_000)
      throw badRequest('TRACE_LIMIT', 'Input trace limit reached.');
    for (const command of commands) {
      session.simulation.enqueue(command);
      trace.push(structuredClone(command));
    }
    // Commands are enqueued before the first tick of a batch. A death can
    // clear future inputs, so replay must preserve the admission boundary.
    if (commands.length)
      session.meta.inputBatches!.push({ tick: request.expectedTick, end: trace.length });

    const events = [];
    for (let i = 0; i < request.steps; i++) {
      const result = session.simulation.step();
      events.push(...result.events);
      if (result.snapshot.outcome) break;
    }
    if (
      !session.simulation.getSnapshot().outcome &&
      session.simulation.currentTick > RUN_TICK_LIMIT
    ) {
      session.simulation.debug.forceOutcome('defeat');
      session.simulation.step();
    }
    session.lastSnapshot = session.simulation.getSnapshot() as FrameSnapshot;

    const outcome = session.lastSnapshot.outcome;
    if (outcome) {
      this.finalize(session);
      this.sessions.delete(runId);
      session.simulation.dispose();
      return {
        serverTick: session.simulation.currentTick,
        stateHash: session.meta.result?.stateHash ?? '',
        snapshot: session.lastSnapshot,
        events,
        finished: true,
        result: this.resultDto(session.meta),
      };
    }
    return {
      serverTick: session.simulation.currentTick,
      stateHash: session.meta.result?.stateHash ?? session.simulation.getStateHash(),
      snapshot: session.lastSnapshot,
      events,
      finished: false,
    };
  }

  status(user: UserRecord, runId: string): RunStatusResponse {
    const session = this.sessions.get(runId);
    const meta = this.store.data().runs[runId];
    if (!session && !meta) throw notFound('Run not found');
    if ((session?.meta ?? meta)!.userId !== user.id)
      throw forbidden('This run belongs to another player');
    if (session) {
      const snapshot = session.simulation.getSnapshot() as FrameSnapshot;
      return {
        runId,
        status:
          snapshot.outcome === 'victory'
            ? 'victory'
            : snapshot.outcome === 'defeat'
              ? 'defeat'
              : 'active',
        serverTick: session.simulation.currentTick,
        snapshot,
        result: session.meta.result ? this.resultDto(session.meta) : undefined,
      };
    }
    const stored = meta!;
    if (!stored.finalSnapshot)
      throw conflict('RUN_EXPIRED', 'No snapshot is retained for this run.');
    return {
      runId,
      status: stored.status,
      serverTick: stored.finalSnapshot.tick + 1,
      snapshot: stored.finalSnapshot,
      result: stored.result ? this.resultDto(stored) : undefined,
    };
  }

  abandon(user: UserRecord, runId: string): void {
    const session = this.sessions.get(runId);
    if (!session) {
      const stored = this.store.data().runs[runId];
      if (!stored) throw notFound('Run not found');
      if (stored.userId !== user.id) throw forbidden();
      return;
    }
    if (session.meta.userId !== user.id) throw forbidden('This run belongs to another player');
    if (session.meta.status !== 'active') return;
    session.simulation.debug.forceOutcome('defeat');
    session.meta.status = 'abandoned';
    session.meta.finishedAt = this.now();
    session.meta.finalSnapshot = session.lastSnapshot;
    this.store.transaction((db) => {
      db.runs[runId] = session.meta;
    });
    session.simulation.dispose();
    this.sessions.delete(runId);
  }

  getSimulation(runId: string): Simulation | undefined {
    return this.sessions.get(runId)?.simulation;
  }

  getMeta(runId: string): RunMetaRecord | undefined {
    return this.sessions.get(runId)?.meta ?? this.store.data().runs[runId];
  }

  private stateHashOf(session: RunSession): string {
    return hashData({
      tick: session.simulation.currentTick,
      snapshot: session.lastSnapshot,
    });
  }

  private finalize(session: RunSession): void {
    if (session.meta.status !== 'active') return;
    const result = session.simulation.getResult();
    if (!result) {
      session.meta.status = 'defeat';
      session.meta.finishedAt = this.now();
      session.meta.finalSnapshot = session.simulation.getSnapshot() as FrameSnapshot;
      return;
    }
    this.store.transaction((db) => {
      const revision = db.revisions[revisionKey(session.meta.dungeonId, session.meta.revision)];
      if (session.meta.playtest) {
        const { draftId, draftHash } = session.meta.playtest;
        const test = db.playtests[`${draftId}:${session.meta.userId}:${draftHash}`];
        if (
          test &&
          result.outcome === 'victory' &&
          test.simulationVersion === SIMULATION_VERSION &&
          test.compiledRevisionHash === result.dungeonRevisionHash
        ) {
          test.completed = true;
          test.runId = session.meta.runId;
          if (db.drafts[draftId] && hashData(db.drafts[draftId]!.definition) === draftHash)
            db.drafts[draftId]!.lastPlaytestHash = draftHash;
        }
      } else if (revision && result.outcome === 'victory') {
        const hero = db.heroes[session.meta.userId]!;
        const firstClear = !hero.completedDungeons.includes(session.meta.dungeonId);
        if (!revision.uniqueClearUserIds.includes(session.meta.userId))
          revision.uniqueClearUserIds.push(session.meta.userId);
        revision.totalCombatTicks += result.durationTicks;
        const catalog = db.catalogs[revision.catalogHash]!;
        const reward = catalog.rewards[REWARD_TIER_DEFAULT[revision.definition.rewardTier] ?? ''];
        if (firstClear && reward) {
          const key = `${session.meta.userId}:${session.meta.dungeonId}:${reward.id}`;
          db.rewards[key] ??= {
            key,
            runId: session.meta.runId,
            userId: session.meta.userId,
            dungeonId: session.meta.dungeonId,
            revision: session.meta.revision,
            rewardId: reward.id,
            cosmeticId: reward.cosmeticId,
            firstClear: true,
            grantedAt: this.now(),
          };
        }
        const recent = Object.values(db.runs).filter(
          (r) =>
            !r.playtest &&
            r.userId === session.meta.userId &&
            r.result?.outcome === 'victory' &&
            r.finishedAt?.slice(0, 10) === this.now().slice(0, 10),
        ).length;
        // Only server simulation results and the pinned roster determine the bonus.
        const sideEnemies = revision.definition.encounters.reduce(
          (sum, group) =>
            sum + (result.clearedSideRooms?.includes(group.id) ? encounterCount(group) : 0),
          0,
        );
        session.meta.progression = grantProgression(
          this.store,
          session.meta.userId,
          session.meta.runId,
          session.meta.dungeonId,
          recent,
          sideEnemies,
          catalog,
        );
      }
      session.meta.status = result.outcome;
      session.meta.finishedAt = this.now();
      session.meta.result = result;
      session.meta.finalSnapshot = session.lastSnapshot;
      db.runs[session.meta.runId] = session.meta;
    });
  }

  private readonly expiryTimer = setInterval(() => this.expire(), 60_000).unref();
  expire(): void {
    for (const [id, s] of this.sessions)
      if (Date.now() - s.lastSeen > 15 * 60_000) {
        s.meta.status = 'abandoned';
        s.meta.finishedAt = this.now();
        s.meta.finalSnapshot = s.lastSnapshot;
        this.store.transaction((db) => {
          db.runs[id] = s.meta;
        });
        s.simulation.dispose();
        this.sessions.delete(id);
      }
  }
  dispose(): void {
    if (this.sessions.size)
      this.store.transaction((db) => {
        for (const s of this.sessions.values()) {
          s.meta.status = 'abandoned';
          s.meta.finishedAt = this.now();
          s.meta.finalSnapshot = s.lastSnapshot;
          db.runs[s.meta.runId] = s.meta;
        }
      });
    for (const s of this.sessions.values()) s.simulation.dispose();
    this.sessions.clear();
    clearInterval(this.expiryTimer);
  }

  private rewardFor(tier: string) {
    const defaultId = REWARD_TIER_DEFAULT[tier];
    if (defaultId && this.catalog.rewards[defaultId]) return this.catalog.rewards[defaultId];
    return Object.values(this.catalog.rewards).find((reward) => reward.tier === tier);
  }

  private finishedResponse(session: RunSession): RunStepResponse {
    return {
      serverTick: session.simulation.currentTick,
      stateHash: session.meta.result?.stateHash ?? session.simulation.getStateHash(),
      snapshot: session.lastSnapshot,
      events: [],
      finished: true,
      result: session.meta.result ? this.resultDto(session.meta) : undefined,
    };
  }

  private resultDto(meta: RunMetaRecord): RunResultDto | undefined {
    const result: RunResult | null = meta.result;
    if (!result || (result.outcome !== 'victory' && result.outcome !== 'defeat')) return undefined;
    return {
      runId: result.runId,
      dungeonId: result.dungeonId,
      dungeonRevision: result.dungeonRevision,
      dungeonRevisionHash: result.dungeonRevisionHash,
      outcome: result.outcome,
      durationTicks: result.durationTicks,
      attemptsUsed: result.attemptsUsed,
      stateHash: result.stateHash,
      telemetry: result.telemetry,
      ...(meta.progression ? { progression: meta.progression } : {}),
      ...(result.defeatSource ? { defeatSource: result.defeatSource } : {}),
      ...(result.clearedSideRooms ? { clearedSideRooms: result.clearedSideRooms } : {}),
      rewards: this.persistedRewards(meta.runId),
    };
  }

  private persistedRewards(runId: string): RewardGrantDto[] {
    const db = this.store.data();
    return Object.values(db.rewards)
      .filter((reward) => reward.runId === runId)
      .map((reward) => {
        const def = this.catalog.rewards[reward.rewardId];
        return {
          rewardId: reward.rewardId,
          title: def?.title ?? reward.rewardId,
          cosmeticId: reward.cosmeticId,
          grantedAt: reward.grantedAt,
          firstClear: reward.firstClear,
        };
      });
  }
}

export function validateBuildOrThrow(catalog: ContentCatalog, build: PlayerBuildV1): void {
  const errors = validateBuild(catalog, build).filter((d) => d.severity === 'error');
  if (errors.length > 0) throw unprocessable('BUILD_INVALID', 'Invalid build', errors);
}
