import { hasLineOfSight } from '@arpg/game-domain';
import { effectiveResistances } from './status';
import {
  clampMoveIntent,
  type CombatCommand,
  type FrameSnapshot,
  type HitResolution,
  type RunResult,
  type SimulationStepResult,
  type Tick,
} from '@arpg/game-domain';
import {
  createWorld,
  emit,
  getPlayer,
  isAlive,
  spawnBossEntity,
  spawnMobEntity,
  type EntityState,
  type SimulationSetup,
  type SimWorld,
} from './state';
import { processCommands } from './commands';
import { updateAi } from './ai';
import {
  actionPhaseOf,
  advanceActions,
  setGuard,
  setSprint,
  tryStartDodge,
  tryStartParry,
  tryUseHeal,
} from './actions';
import { updateMovement } from './movement';
import { flushHitAttempts, updateProjectiles, updateZones } from './combat';
import { expireStatuses, tickStatuses } from './status';
import {
  populateResidentGroups,
  spawnEncounter,
  processDeaths,
  resetAfterDeath,
  updateBossPhases,
  updateEncounters,
  updateMapRules,
} from './encounters';
import { createSnapshot, stateHashOf } from './snapshot';

const MAX_QUEUED_COMMANDS = 2048;
const MAX_FUTURE_TICKS = 600;

export class Simulation {
  private readonly world: SimWorld;
  private readonly commandTickLimit: Tick;
  private lastTick: Tick = 0;
  private disposed = false;
  private readonly stepHistory: number[] = [];
  private lastHitChecks = 0;
  private hitChecksPerTick = 0;

  constructor(setup: SimulationSetup) {
    this.commandTickLimit = setup.commandTickLimit ?? 60 * 60 * 30;
    if (!Number.isSafeInteger(this.commandTickLimit) || this.commandTickLimit < 0) {
      throw new RangeError('Invalid simulation command tick limit');
    }
    this.world = createWorld(setup);
    populateResidentGroups(this.world);
  }

  get currentTick(): Tick {
    return this.world.tick;
  }

  get setUp(): SimulationSetup {
    return this.world.setup;
  }

  enqueue(command: Readonly<CombatCommand>): void {
    if (this.disposed) throw new Error('Simulation disposed');
    if (!command || typeof command !== 'object' || typeof command.kind !== 'string') return;
    if (typeof command.actorId !== 'string' || command.actorId.length > 64) return;
    const tick = command.tick;
    if (!Number.isInteger(tick) || tick < 0 || tick > this.commandTickLimit) return;
    if (tick < this.world.tick || tick > this.world.tick + MAX_FUTURE_TICKS) return;
    if (this.world.commands.length >= MAX_QUEUED_COMMANDS) return;
    this.world.commandSequence += 1;
    this.world.commands.push({ command, sequence: this.world.commandSequence });
  }

  step(
    options: {
      onCommand?: Parameters<typeof processCommands>[2];
      checksum?: boolean;
      onSnapshot?: (ms: number) => void;
    } = {},
  ): SimulationStepResult {
    if (this.disposed) throw new Error('Simulation disposed');
    if (this.world.outcome !== null) {
      return {
        snapshot: createSnapshot(this.world, this.lastTick),
        events: [],
        stateHash: stateHashOf(this.world),
      };
    }
    const stepStarted = performance.now();
    const tick = this.world.tick;
    this.lastTick = tick;
    if (tick !== 0 || !this.world.dungeon.exploration) this.world.events = [];

    expireStatuses(this.world);
    const aiStarted = performance.now();
    updateAi(this.world);
    this.world.profile.aiDecisionMs = performance.now() - aiStarted;
    processCommands(this.world, tick, options.onCommand);
    updateMovement(this.world);
    this.world.collectingHits = true;
    advanceActions(this.world);
    updateProjectiles(this.world);
    updateZones(this.world);
    flushHitAttempts(this.world);
    tickStatuses(this.world);
    const pending = this.world.pendingSkill;
    processDeaths(this.world);
    if (pending && !this.world.pendingSkill) options.onCommand?.(pending, tick, 'death');
    if (!this.world.outcome) {
      updateBossPhases(this.world);
      updateEncounters(this.world);
      updateMapRules(this.world);
    }
    const boss = [...this.world.entities.values()].find((e) => e.kind === 'boss');
    if (boss?.boss) {
      const phase = String(boss.boss.phase);
      this.world.telemetry.bossPhaseDurationTicks[phase] =
        (this.world.telemetry.bossPhaseDurationTicks[phase] ?? 0) + 1;
    }
    this.world.telemetry.durationTicks = tick + 1;
    if (tick % 120 === 0) {
      const liveActions = new Set(
        [...this.world.entities.values()].flatMap((e) =>
          [e.action?.instanceId, e.projectile?.actionInstanceId, e.zone?.actionInstanceId].filter(
            (id): id is string => !!id,
          ),
        ),
      );
      for (const id of this.world.actionRecords.keys())
        if (!liveActions.has(id)) this.world.actionRecords.delete(id);
      this.world.hitLog.clear();
      this.world.order = this.world.order.filter((id) => this.world.entities.has(id));
    }
    this.world.telemetry.projectilesAlivePeak = Math.max(
      this.world.telemetry.projectilesAlivePeak,
      [...this.world.entities.values()].filter((e) => e.kind === 'projectile').length,
    );

    const snapshotStarted = options.onSnapshot ? performance.now() : 0;
    const snapshot = createSnapshot(this.world, tick);
    options.onSnapshot?.(performance.now() - snapshotStarted);
    const events = this.world.events;
    const stateHash = options.checksum === false ? '' : stateHashOf(this.world);
    this.world.tick = tick + 1;
    this.hitChecksPerTick = this.world.telemetry.hitChecks - this.lastHitChecks;
    this.lastHitChecks = this.world.telemetry.hitChecks;
    this.stepHistory.push(performance.now() - stepStarted);
    if (this.stepHistory.length > 90) this.stepHistory.shift();
    return { snapshot, events, stateHash };
  }

  getSnapshot(): Readonly<FrameSnapshot> {
    return createSnapshot(this.world, this.lastTick);
  }

  getResult(): RunResult | null {
    if (!this.world.outcome || this.world.outcome === 'abandoned') return null;
    const telemetry = JSON.parse(JSON.stringify(this.world.telemetry)) as RunResult['telemetry'];
    const clearedSideRooms = this.world.dungeon.encounters
      .filter(
        (group) =>
          group.optional &&
          this.world.encounterRuntimes.get(group.encounterId)?.status === 'cleared',
      )
      .map((group) => group.encounterId);
    return {
      runId: this.world.setup.runId,
      dungeonId: this.world.dungeon.id,
      dungeonRevision: this.world.dungeon.revision,
      dungeonRevisionHash: this.world.dungeon.dungeonRevisionHash,
      contentHash: this.world.dungeon.contentHash,
      buildHash: this.world.setup.build.hash,
      seed: this.world.setup.seed,
      outcome: this.world.outcome,
      ...(this.world.outcome === 'defeat' && this.world.defeatSource
        ? { defeatSource: this.world.defeatSource }
        : {}),
      ...(clearedSideRooms.length ? { clearedSideRooms } : {}),
      durationTicks: this.world.telemetry.durationTicks,
      attemptsUsed: this.world.telemetry.attemptsUsed,
      stateHash: stateHashOf(this.world),
      telemetry,
    };
  }

  /** Timing data is deliberately outside the deterministic state and run telemetry. */
  getDiagnostics() {
    const w = this.world,
      p = getPlayer(w),
      actors = [...w.entities.values()].filter((e) =>
        ['player', 'mob', 'boss', 'summon'].includes(e.kind),
      );
    return structuredClone({
      tick: w.tick,
      checksum: this.getStateHash(),
      commandQueueLength: w.commands.length,
      player: {
        x: p.x,
        z: p.z,
        aim: p.aim,
        actionPhase: p.action ? actionPhaseOf(p.action, w.tick) : null,
        resistances: effectiveResistances(w, p),
      },
      hitboxes: actors.map((e) => ({
        id: e.id,
        x: e.x,
        z: e.z,
        radius: e.radius,
        attack: e.action?.skill.hit?.hitShape,
      })),
      colliders: w.obstacles,
      colliderCount: w.obstacles.length + actors.length,
      los: actors
        .filter((e) => e.kind === 'mob' || e.kind === 'boss')
        .map((e) => ({
          id: e.id,
          visible: hasLineOfSight({ x: p.x, z: p.z }, { x: e.x, z: e.z }, w.obstacles),
        })),
      ai: actors.filter((e) => e.ai).map((e) => ({ id: e.id, intent: e.ai?.intent })),
      activeMapRules: w.dungeon.mapRules,
      performance: {
        ...w.profile,
        simStepMs: this.stepHistory.at(-1) ?? 0,
        hitChecksPerTick: this.hitChecksPerTick,
        stepHistory: [...this.stepHistory],
        sparkline: this.stepHistory.map((n) => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(n * 2))]).join(''),
      },
      telemetry: this.getTelemetry(),
    });
  }

  getStateHash(): string {
    return stateHashOf(this.world);
  }

  getTelemetry(): RunResult['telemetry'] {
    return JSON.parse(JSON.stringify(this.world.telemetry)) as RunResult['telemetry'];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.world.entities.clear();
    this.world.commands.length = 0;
    this.world.actionRecords.clear();
    this.world.hitLog.clear();
    this.world.telegraphsActive.clear();
    this.world.pendingDeaths.clear();
    this.world.pendingHits.length = 0;
    this.world.order.length = 0;
    this.world.obstacles = [];
  }

  /**
   * Debug surface used by headless tests and the local sandbox only.
   * Server-authoritative sessions never expose these mutations to clients.
   */
  readonly debug = {
    player: (): EntityState => getPlayer(this.world),
    entity: (id: string): EntityState | undefined => this.world.entities.get(id),
    entities: (): EntityState[] => [...this.world.entities.values()],
    teleportPlayer: (x: number, z: number): void => {
      const player = getPlayer(this.world);
      player.x = x;
      player.z = z;
    },
    setPlayerResource: (mana: number, secondary: number): void => {
      const player = getPlayer(this.world);
      player.mana = Math.max(0, Math.min(player.maxMana, mana));
      player.secondary = Math.max(0, Math.min(player.maxSecondary, secondary));
    },
    hurt: (id: string, amount: number): void => {
      const entity = this.world.entities.get(id);
      if (!entity) return;
      entity.hp = Math.max(0, entity.hp - Math.max(0, amount));
      entity.lastDamageTick = this.world.tick;
      if (entity.hp <= 0) {
        entity.dead = true;
        this.world.pendingDeaths.add(entity.id);
      }
    },
    applyStatus: (id: string, statusId: string, stacks: number, durationTicks: number): void => {
      const target = this.world.entities.get(id);
      if (!target) return;
      const def = this.world.catalog.statuses[statusId];
      if (!def) return;
      target.statuses.push({
        statusId,
        stacks: Math.min(stacks, def.maxStacks),
        remainingTicks: Math.min(durationTicks, def.maxDurationTicks),
        sourceId: 'debug',
        appliedAtTick: this.world.tick,
        nextDotTick: def.tickInterval ? this.world.tick + def.tickInterval : null,
      });
    },
    damagePlayer: (amount: number): void => {
      const player = getPlayer(this.world);
      player.hp = Math.max(0, player.hp - Math.max(0, amount));
      if (player.hp <= 0) {
        player.dead = true;
        this.world.pendingDeaths.add(player.id);
      }
    },
    kill: (id: string): void => {
      const entity = this.world.entities.get(id);
      if (!entity) return;
      entity.hp = 0;
      entity.dead = true;
      this.world.pendingDeaths.add(entity.id);
    },
    spawnMobsNow: (encounterId: string): void => {
      const runtime = this.world.encounterRuntimes.get(encounterId);
      if (!runtime) return;
      if (runtime.status === 'cleared') return;
      runtime.status = 'active';
      if (this.world.dungeon.encounters.find((e) => e.encounterId === encounterId)?.batches) {
        spawnEncounter(this.world, encounterId);
        return;
      }
      for (let i = 0; i < runtime.total; i++) {
        const angle = (i / runtime.total) * Math.PI * 2;
        const dist = runtime.zoneRadius * 0.5;
        spawnMobEntity(
          this.world,
          runtime.mobId,
          encounterId,
          runtime.zoneX + Math.cos(angle) * dist,
          runtime.zoneZ + Math.sin(angle) * dist,
        );
        runtime.alive += 1;
      }
      runtime.toSpawn = 0;
    },
    spawnBossNow: (): void => {
      if (this.world.bossSpawned) return;
      this.world.bossSpawned = true;
      spawnBossEntity(this.world);
    },
    beatBoss: (): void => {
      const boss = this.world.bossEntityId
        ? this.world.entities.get(this.world.bossEntityId)
        : undefined;
      if (!boss) return;
      boss.hp = 1;
    },
    resetAttempt: (): void => {
      resetAfterDeath(this.world);
    },
    forceHit: (targetId: string, amount: number): HitResolution => {
      const target = this.world.entities.get(targetId);
      if (!target) return { result: 'miss', reason: 'noCollision' };
      target.hp = Math.max(0, target.hp - Math.max(0, amount));
      if (target.hp <= 0) {
        target.dead = true;
        this.world.pendingDeaths.add(target.id);
      }
      return { result: 'hit', damageToShield: 0, damageToHp: amount };
    },
    forceOutcome: (outcome: 'victory' | 'defeat'): void => {
      if (this.world.outcome) return;
      this.world.outcome = outcome;
      emit(this.world, {
        kind: 'RunCompleted',
        tick: this.world.tick,
        runId: this.world.setup.runId,
        outcome,
      });
    },
    commandCount: (): number => this.world.commands.length,
    attempts: (): number => this.world.attemptsRemaining,
    isAlive: (id: string): boolean => isAlive(this.world.entities.get(id)),
    rngState: (): readonly number[] => this.world.rng.getState(),
    checkpoint: (): { x: number; z: number } => ({
      x: this.world.checkpointX,
      z: this.world.checkpointZ,
    }),
    world: (): SimWorld => this.world,
  };
}

export type { SimulationSetup };
export { clampMoveIntent, setGuard, setSprint, tryStartDodge, tryStartParry, tryUseHeal };
export type { CombatCommand };
