import { SIM_HZ, clamp, hashData, type EncounterProgress } from '@arpg/game-domain';
import {
  emit,
  getPlayer,
  isAlive,
  nextEntityId,
  respawnEntity,
  spawnBossEntity,
  spawnMobEntity,
  spawnZoneEntity,
  type EncounterRuntime,
  type EntityState,
  type SimWorld,
} from './state';
import { removeEntity, despawnWhere } from './despawn';
import {
  activateArenaGate,
  breakDestructibleObstacle,
  deactivateArenaGate,
  positionBlocked,
} from './world';
import { cancelAction, interruptBoss, validTargets } from './combat';

function livingMobs(world: SimWorld): EntityState[] {
  return [...world.entities.values()].filter((e) => e.kind === 'mob' && !e.dead && !e.removed);
}

function clearGround(world: SimWorld, x: number, z: number, radius: number) {
  const b = world.bounds;
  return (
    x >= b.minX + radius &&
    x <= b.maxX - radius &&
    z >= b.minZ + radius &&
    z <= b.maxZ - radius &&
    !positionBlocked(world, x, z, radius)
  );
}

// Try the centre first, then progressively wider rings in stable order.
function* zonePoints(zone: EncounterRuntime) {
  yield { x: zone.zoneX, z: zone.zoneZ };
  for (let radius = 0.5; radius <= zone.zoneRadius; radius += 0.5) {
    const count = Math.ceil(4 * Math.PI * radius);
    for (let n = 0; n < count; n++) {
      const angle = (n * 2 * Math.PI) / count;
      yield { x: zone.zoneX + radius * Math.cos(angle), z: zone.zoneZ + radius * Math.sin(angle) };
    }
  }
}

function spawnPositionFor(
  world: SimWorld,
  zone: EncounterRuntime,
  index: number,
  radius: number,
  preferred?: { x: number; z: number },
) {
  const { encounterId, total } = zone;
  const free = (x: number, z: number) => {
    if (!clearGround(world, x, z, radius + 0.1)) return false;
    for (const e of world.entities.values()) {
      if (e.kind !== 'mob' && e.kind !== 'player' && e.kind !== 'boss' && e.kind !== 'summon')
        continue;
      if (isAlive(e) && Math.hypot(e.x - x, e.z - z) < e.radius + radius + 0.1) return false;
    }
    return true;
  };
  if (preferred && free(preferred.x, preferred.z)) return preferred;
  const baseAngle = (index / Math.max(1, total)) * Math.PI * 2;
  const jitter = (parseInt(hashData(`${encounterId}:${index}`).slice(0, 4), 16) % 100) / 100;
  const angle = baseAngle + jitter * 0.6;
  for (let attempt = 0; attempt < 8; attempt++) {
    const ring = 0.3 + ((index * 7 + attempt * 3) % 10) / 14;
    const dist = zone.zoneRadius * Math.min(0.92, ring);
    const x = zone.zoneX + Math.cos(angle + attempt * 0.4) * dist;
    const z = zone.zoneZ + Math.sin(angle + attempt * 0.4) * dist;
    if (free(x, z)) return { x, z };
  }
  for (const point of zonePoints(zone)) if (free(point.x, point.z)) return point;
}

export function spawnEncounter(world: SimWorld, encounterId: string): void {
  const runtime = world.encounterRuntimes.get(encounterId);
  if (!runtime || runtime.toSpawn === 0) return;
  const compiled = world.dungeon.encounters.find((e) => e.encounterId === encounterId);
  if (!compiled) return;
  if (compiled.batches) runtime.batchStartTick ??= world.tick;
  const cap = world.dungeon.maxAliveMobs;
  const aliveCount = livingMobs(world).length;
  const room = Math.max(0, cap - aliveCount);
  const toSpawn = Math.min(runtime.toSpawn, room);
  const firstIndex = runtime.total - runtime.toSpawn;
  for (let i = 0; i < toSpawn; i++) {
    const index = firstIndex + i;
    let offset = index;
    const batch = compiled.batches?.find((b) => {
      if (offset < b.count) return true;
      offset -= b.count;
      return false;
    });
    if (batch && world.tick - runtime.batchStartTick! < batch.delayTicks) break;
    const mob = world.catalog.mobs[batch?.mobId ?? runtime.mobId]!;
    const resident = compiled.initialPositions?.[index];
    const position =
      resident && !batch?.delayTicks
        ? resident
        : spawnPositionFor(world, runtime, index, mob.radius, resident);
    // Keep a crowded slot pending. Retry it when the active wave has space.
    if (!position) break;
    spawnMobEntity(world, mob.id, runtime.encounterId, position.x, position.z);
    runtime.toSpawn -= 1;
    runtime.alive += 1;
  }
}

function requiredGroupsCleared(world: SimWorld): boolean {
  return world.dungeon.encounters.every(
    (encounter) =>
      encounter.optional ||
      world.encounterRuntimes.get(encounter.encounterId)?.status === 'cleared',
  );
}

/** Present from the opening snapshot, and restored only for uncleared groups on retry. */
export function populateResidentGroups(world: SimWorld): void {
  if (!world.dungeon.exploration) return;
  for (const encounter of world.dungeon.encounters) {
    const runtime = world.encounterRuntimes.get(encounter.encounterId)!;
    if (runtime.status !== 'pending') continue;
    runtime.status = 'active';
    spawnEncounter(world, encounter.encounterId);
    emit(world, { kind: 'EncounterStarted', tick: world.tick, encounterId: encounter.encounterId });
  }
  if (!requiredGroupsCleared(world)) activateArenaGate(world);
}

export function updateEncounters(world: SimWorld): void {
  const player = getPlayer(world);
  if (!isAlive(player)) return;

  const expedition = world.dungeon.expedition;
  const exploration = world.dungeon.exploration;
  if (
    expedition &&
    world.bossSpawned &&
    !world.bossEncounterActive &&
    Math.hypot(player.x - world.dungeon.exit.x, player.z - world.dungeon.exit.z) <= 1.5
  ) {
    completeRun(world);
    return;
  }

  // An expedition can have active groups on both branches. Ordinary
  // waves still admit just one group at a time in startNextWave.
  for (const group of world.encounterRuntimes.values()) {
    if (group.status === 'active' && group.toSpawn > 0) spawnEncounter(world, group.encounterId);
  }
  if (exploration) finishClearedGroups(world);
  const allRegularCleared = requiredGroupsCleared(world);
  if (!world.bossSpawned) {
    if (exploration) {
      if (allRegularCleared) {
        deactivateArenaGate(world);
        world.checkpointX = exploration.bossApproach.x;
        world.checkpointZ = exploration.bossApproach.z;
      }
    } else {
      startNextWave(world, player);
    }

    if (
      allRegularCleared &&
      Math.hypot(player.x - world.arena.x, player.z - world.arena.z) <= world.arena.radius - 0.5
    ) {
      activateArenaGate(world);
      world.bossEncounterActive = true;
      if (!exploration) {
        world.checkpointX = world.arena.x - world.arena.radius + 0.8;
        world.checkpointZ = world.arena.z;
      }
      world.bossSpawned = true;
      spawnBossEntity(world);
      emit(world, {
        kind: 'EncounterStarted',
        tick: world.tick,
        encounterId: 'boss',
      });
    }
  }

  if (!exploration) finishClearedGroups(world);
  if (world.setup.finishAfterEncounters && requiredGroupsCleared(world)) completeRun(world);
}

function startNextWave(world: SimWorld, player: EntityState): void {
  const ordered = world.dungeon.encounters;
  for (let i = 0; i < ordered.length; i++) {
    const encounter = ordered[i]!;
    const runtime = world.encounterRuntimes.get(encounter.encounterId)!;
    if (runtime.status !== 'pending') continue;
    const previous = i === 0 ? null : world.encounterRuntimes.get(ordered[i - 1]!.encounterId)!;
    // A corridor can enter any expedition room, including a second one
    // while another pack is still alive. Only authored waves have a predecessor.
    if (!world.dungeon.expedition && previous && previous.status !== 'cleared') continue;
    if (Math.hypot(player.x - runtime.zoneX, player.z - runtime.zoneZ) > runtime.zoneRadius + 1)
      continue;
    runtime.status = 'active';
    world.activeEncounterId = runtime.encounterId;
    emit(world, { kind: 'EncounterStarted', tick: world.tick, encounterId: runtime.encounterId });
    spawnEncounter(world, runtime.encounterId);
    break;
  }
}

function finishClearedGroups(world: SimWorld): void {
  for (const encounter of world.dungeon.encounters) {
    const runtime = world.encounterRuntimes.get(encounter.encounterId)!;
    if (runtime.status !== 'active') continue;
    if (runtime.alive > 0 || runtime.toSpawn > 0) continue;
    runtime.status = 'cleared';
    if (!encounter.optional && world.runBonuses.length < 3)
      world.runBonuses.push(runtime.encounterId);
    const hero = getPlayer(world);
    hero.mana = Math.min(hero.maxMana, hero.mana + hero.maxMana * 0.1);
    runtime.clearedAtTick = world.tick;
    if (!world.dungeon.exploration) {
      if (world.dungeon.expedition) {
        world.checkpointX = runtime.zoneX;
        world.checkpointZ = runtime.zoneZ;
      } else {
        // The boss checkpoint is set only on arena entry. Keep the previous
        // safe checkpoint if the cleared zone has no suitable ground.
        for (const { x, z } of zonePoints(runtime)) {
          if (!clearGround(world, x, z, hero.radius + 0.1)) continue;
          if (Math.hypot(x - world.arena.x, z - world.arena.z) <= world.arena.radius + hero.radius)
            continue;
          if (
            world.dungeon.encounters.some(
              ({ encounterId, spawnZone: zone }) =>
                world.encounterRuntimes.get(encounterId)?.status === 'pending' &&
                Math.hypot(x - zone.x, z - zone.z) <= zone.radius + 1,
            )
          )
            continue;
          world.checkpointX = x;
          world.checkpointZ = z;
          break;
        }
      }
    }
    emit(world, {
      kind: 'EncounterCleared',
      tick: world.tick,
      encounterId: runtime.encounterId,
    });
  }
}

function completeRun(world: SimWorld): void {
  world.outcome = 'victory';
  emit(world, {
    kind: 'RunCompleted',
    tick: world.tick,
    runId: world.setup.runId,
    outcome: 'victory',
  });
}

export function encounterProgress(world: SimWorld): EncounterProgress[] {
  return [...world.encounterRuntimes.values()].map((runtime) => ({
    encounterId: runtime.encounterId,
    status: runtime.status,
    startedAtTick: runtime.status === 'active' ? (runtime.batchStartTick ?? world.tick) : undefined,
  }));
}

export function updateBossPhases(world: SimWorld): void {
  const boss = world.bossEntityId ? world.entities.get(world.bossEntityId) : undefined;
  if (!boss || !boss.boss || boss.dead) return;
  const bossState = boss.boss;
  const archetype = world.catalog.bosses[boss.archetypeId];
  if (!archetype) return;
  // Resolve once after all contacts, including periodic damage. A simultaneous
  // phase transition or stagger must not shorten the opening.
  if (bossState.shieldBreakTick === world.tick) {
    interruptBoss(world, boss, 'shieldBreak');
    bossState.nextDecisionTick = Math.max(bossState.nextDecisionTick, world.tick + SIM_HZ);
  }
  const hpPct = boss.maxHp > 0 ? boss.hp / boss.maxHp : 0;
  let targetPhase: 1 | 2 | 3 = 1;
  if (hpPct <= archetype.phaseThresholds[1]) targetPhase = 3;
  else if (hpPct <= archetype.phaseThresholds[0]) targetPhase = 2;
  if (targetPhase > bossState.phase) {
    interruptBoss(world, boss, 'phaseChange');
    bossState.phase = targetPhase;
    bossState.phaseChangedAtTick = world.tick;
    emit(world, {
      kind: 'BossPhaseChanged',
      tick: world.tick,
      bossId: boss.id,
      phase: bossState.phase,
    });
  }
  if (bossState.staggerUntilTick === world.tick) {
    emit(world, { kind: 'BossStaggerEnded', tick: world.tick, bossId: boss.id });
  }
}

export function updateMapRules(world: SimWorld): void {
  const hazardRule = world.dungeon.mapRules.find((r) => r.ruleId === 'hazard_periodic_pulse');
  if (hazardRule) {
    if (world.ruleRuntime.hazardZoneId) {
      const existing = world.entities.get(world.ruleRuntime.hazardZoneId);
      if (!existing || existing.removed) world.ruleRuntime.hazardZoneId = null;
    }
    if (!world.ruleRuntime.hazardZoneId && world.tick >= world.ruleRuntime.hazardNextTick) {
      const source = world.entities.get(world.hazardSourceId);
      if (source) {
        const radius = hazardRule.parameters.radius ?? 2.5;
        const zone = spawnZoneEntity(world, source, {
          actionInstanceId: `rule:hazard:${world.tick}`,
          skillId: 'rule.hazard_periodic_pulse',
          x: hazardRule.parameters.centerX ?? 0,
          z: hazardRule.parameters.centerZ ?? 0,
          radius,
          durationTicks: hazardRule.parameters.durationTicks ?? 60,
          intervalTicks: 30,
          damage: [{ type: 'chaos', baseAmount: hazardRule.parameters.damage ?? 6, tags: [] }],
          avoidance: 'groundHazard',
          maxTargets: 2,
          maxHitsPerTarget: 3,
          firstPulseOffsetTicks: 20,
          danger: true,
          hitSequenceBase: 900,
        });
        world.ruleRuntime.hazardZoneId = zone.id;
        world.ruleRuntime.hazardNextTick = world.tick + (hazardRule.parameters.periodTicks ?? 300);
        emit(world, {
          kind: 'ZoneSpawned',
          tick: world.tick,
          sourceId: source.id,
          zoneId: zone.id,
          actionInstanceId: `rule:hazard:${world.tick}`,
          center: { x: zone.x, z: zone.z },
          radius,
          danger: true,
        });
      }
    }
  }
}

function spawnOnKillZone(
  world: SimWorld,
  position: { x: number; z: number },
  encounterId: string,
): void {
  const rule = world.dungeon.mapRules.find((r) => r.ruleId === 'on_kill_zone');
  if (!rule) return;
  const spawned = world.ruleRuntime.onKillSpawns[encounterId] ?? 0;
  if (spawned >= (rule.parameters.maxSpawnsPerEncounter ?? 3)) return;
  if (world.tick - world.ruleRuntime.onKillLastTick < (rule.parameters.minIntervalTicks ?? 60))
    return;
  const source = world.entities.get(world.hazardSourceId);
  if (!source) return;
  world.ruleRuntime.onKillSpawns[encounterId] = spawned + 1;
  world.ruleRuntime.onKillLastTick = world.tick;
  const zone = spawnZoneEntity(world, source, {
    actionInstanceId: `rule:onkill:${world.tick}:${encounterId}`,
    skillId: 'rule.on_kill_zone',
    x: position.x,
    z: position.z,
    radius: rule.parameters.radius ?? 1.8,
    durationTicks: rule.parameters.durationTicks ?? 60,
    intervalTicks: 30,
    damage: [{ type: 'blood', baseAmount: rule.parameters.damage ?? 5, tags: [] }],
    avoidance: 'groundHazard',
    maxTargets: 1,
    maxHitsPerTarget: 2,
    firstPulseOffsetTicks: 15,
    danger: true,
    hitSequenceBase: 950,
  });
  emit(world, {
    kind: 'ZoneSpawned',
    tick: world.tick,
    sourceId: source.id,
    zoneId: zone.id,
    actionInstanceId: `rule:onkill:${world.tick}:${encounterId}`,
    center: { x: zone.x, z: zone.z },
    radius: rule.parameters.radius ?? 1.8,
    danger: true,
  });
}

/** Processes deaths, destructibles, attempts and victory in a stable order. */
export function processDeaths(world: SimWorld): void {
  const deadIds = [...world.pendingDeaths].sort();
  world.pendingDeaths.clear();
  for (const id of deadIds) {
    const entity = world.entities.get(id);
    if (!entity) continue;
    if (entity.boss) interruptBoss(world, entity, 'death');
    else cancelAction(world, entity, 'death');

    if (entity.kind === 'destructible') {
      if (entity.destructible && !entity.destructible.broken) {
        entity.destructible.broken = true;
        entity.hp = 0;
        entity.dead = false;
        breakDestructibleObstacle(world, entity.destructible.obstacleId);
        emit(world, {
          kind: 'ObjectDestroyed',
          tick: world.tick,
          entityId: entity.id,
        });
      }
      continue;
    }

    if (entity.kind === 'player') {
      handlePlayerDeath(world, entity);
      continue;
    }

    if (entity.kind === 'mob') {
      if (entity.encounterId) {
        const runtime = world.encounterRuntimes.get(entity.encounterId);
        if (runtime) {
          runtime.alive = Math.max(0, runtime.alive - 1);
          runtime.killed += 1;
        }
        spawnOnKillZone(world, { x: entity.x, z: entity.z }, entity.encounterId);
      }
      world.telemetry.timeToKillMobTicks.push(world.tick - entity.spawnTick);
      world.telemetry.kills += 1;
      emit(world, {
        kind: 'EntityDied',
        tick: world.tick,
        entityId: entity.id,
        sourceId: undefined,
      });
      removeEntity(world, entity, 'died');
      continue;
    }

    if (entity.kind === 'boss') {
      world.telemetry.timeToKillBossTicks = world.tick - entity.spawnTick;
      emit(world, { kind: 'EntityDied', tick: world.tick, entityId: entity.id });
      removeEntity(world, entity, 'died');
      deactivateArenaGate(world);
      if (world.dungeon.expedition) world.bossEncounterActive = false;
      else completeRun(world);
      continue;
    }

    if (entity.kind === 'summon') {
      emit(world, { kind: 'SummonDespawned', tick: world.tick, summonId: entity.id });
      removeEntity(world, entity, 'died');
      continue;
    }

    removeEntity(world, entity, 'died');
  }
}

function handlePlayerDeath(world: SimWorld, player: EntityState): void {
  if (world.outcome && world.outcome !== 'victory') return;
  player.form = undefined;
  emit(world, { kind: 'EntityDied', tick: world.tick, entityId: player.id });
  world.attemptsRemaining = Math.max(0, world.attemptsRemaining - 1);
  world.telemetry.attemptsUsed += 1;
  world.telemetry.deathReason = player.lastDamageSource ?? 'unknown';
  delete world.pendingSkill;
  world.commands = world.commands.filter(
    ({ command }) => command.kind !== 'action-start' || !command.buffered,
  );
  emit(world, {
    kind: 'PlayerDied',
    tick: world.tick,
    actorId: player.id,
    attemptsRemaining: world.attemptsRemaining,
  });
  emit(world, {
    kind: 'AttemptConsumed',
    tick: world.tick,
    actorId: player.id,
    attemptsRemaining: world.attemptsRemaining,
  });
  // A boss killed on this tick wins a simultaneous trade, but both deaths count.
  if (world.outcome === 'victory') return;
  if (world.attemptsRemaining <= 0) {
    stopEncounterActions(world);
    world.outcome = 'defeat';
    emit(world, {
      kind: 'RunCompleted',
      tick: world.tick,
      runId: world.setup.runId,
      outcome: 'defeat',
    });
    return;
  }
  resetAfterDeath(world);
}

function stopEncounterActions(world: SimWorld) {
  for (const actor of world.entities.values()) {
    if (actor.boss) interruptBoss(world, actor, 'encounterReset');
    else if (actor.kind === 'mob' || actor.kind === 'summon')
      cancelAction(world, actor, 'encounterReset');
  }
}

export function resetAfterDeath(world: SimWorld): void {
  world.playerDotOrigins?.clear();
  delete world.defeatSource;
  stopEncounterActions(world);
  for (const record of world.actionRecords.values()) delete record.awaitingContact;
  delete world.pendingSkill;
  despawnWhere(
    world,
    (e) => e.kind === 'mob' || e.kind === 'boss' || e.kind === 'summon',
    'encounterReset',
  );
  despawnWhere(world, (e) => e.kind === 'projectile', 'encounterReset');
  despawnWhere(world, (e) => e.kind === 'effect' && Boolean(e.zone), 'encounterReset');
  deactivateArenaGate(world);
  world.ruleRuntime.hazardZoneId = null;
  world.ruleRuntime.onKillSpawns = {};
  world.ruleRuntime.onKillLastTick = -9999;
  world.ruleRuntime.hazardNextTick = world.tick + 240;
  world.bossSpawned = Boolean(
    world.dungeon.expedition && world.bossSpawned && !world.bossEncounterActive,
  );
  world.bossEntityId = null;
  world.bossEncounterActive = false;
  world.activeEncounterId = null;
  delete world.lastVolleyTick;
  for (const runtime of world.encounterRuntimes.values()) {
    if (runtime.status === 'cleared') continue;
    runtime.status = 'pending';
    runtime.alive = 0;
    runtime.toSpawn = runtime.total;
    delete runtime.batchStartTick;
    runtime.killed = 0;
    runtime.clearedAtTick = null;
  }
  const player = getPlayer(world);
  respawnEntity(world, player, world.checkpointX, world.checkpointZ);
  emit(world, { kind: 'CheckpointReset', tick: world.tick, attempt: 3 - world.attemptsRemaining });
  populateResidentGroups(world);
}
