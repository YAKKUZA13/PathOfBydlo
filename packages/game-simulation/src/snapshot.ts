import {
  hashData,
  canonicalJson,
  quantize,
  QUANT,
  type BossSnapshot,
  type EntitySnapshot,
  type FrameSnapshot,
  type StatusInstance,
} from '@arpg/game-domain';
import { groundCastFailure, projectileWarnings, resolveAimPoint } from './combat';
import type { EntityState, SimWorld } from './state';

function statusStacks(statuses: readonly StatusInstance[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const status of statuses) {
    if (status.stacks <= 0) continue;
    out[status.statusId] = (out[status.statusId] ?? 0) + status.stacks;
  }
  return out;
}

function entitySnapshot(world: SimWorld, entity: EntityState, tick: number): EntitySnapshot {
  const point =
    entity.kind === 'player' &&
    world.setup.build.skills.some((skill) => skill.targeting === 'worldPoint')
      ? resolveAimPoint(world, entity)
      : undefined;
  const cooldowns: Record<string, number> = {};
  for (const [skillId, readyAt] of entity.cooldowns) {
    if (readyAt > tick) cooldowns[skillId] = readyAt - tick;
  }
  const base: EntitySnapshot = {
    id: entity.id,
    form: entity.form?.kind,
    ...(entity.form && { formUntilTick: entity.form.untilTick }),
    kind: entity.kind,
    faction: entity.faction,
    archetypeId: entity.archetypeId,
    pose: {
      position: { x: quantize(entity.x), y: quantize(entity.y), z: quantize(entity.z) },
      facing: { x: quantize(entity.facing.x), z: quantize(entity.facing.z) },
    },
    radius: quantize(entity.radius),
    hp: quantize(entity.hp),
    maxHp: quantize(entity.maxHp),
    mana: quantize(entity.mana),
    maxMana: quantize(entity.maxMana),
    secondary: quantize(entity.secondary),
    maxSecondary: quantize(entity.maxSecondary),
    energyShield: quantize(entity.energyShield),
    energyShieldMax: quantize(entity.energyShieldMax),
    locomotion: entity.locomotion,
    ...(entity.parryCounterUntilTick > tick && !entity.dead
      ? { counterUntilTick: entity.parryCounterUntilTick }
      : {}),
    dodgeStartTick: entity.dodge?.startTick,
    action: entity.action
      ? {
          ...(entity.action.shardExit ? { shardExit: { ...entity.action.shardExit } } : {}),
          ...(entity.action.counter ? { counter: true } : {}),
          instanceId: entity.action.instanceId,
          actorId: entity.id,
          actionId: entity.action.skillId,
          startTick: entity.action.startTick,
          activeStartTick: entity.action.activeStartTick,
          activeEndTick: entity.action.activeEndTick,
          endTick: entity.action.endTick,
          snapshotHash: 'skill:' + entity.action.skillId,
          committedMana: entity.action.committedMana,
          committedSecondary: entity.action.committedSecondary,
          direction: { ...entity.action.direction },
          trajectories: projectileWarnings(world, entity, entity.action),
          aimPoint: {
            x: quantize(entity.action.aimPoint.x),
            z: quantize(entity.action.aimPoint.z),
          },
        }
      : undefined,
    statusIds: [...new Set(entity.statuses.map((s) => s.statusId))],
    statusStacks: statusStacks(entity.statuses),
    cooldowns,
    ...(point && { groundAim: { point, reason: groundCastFailure(world, entity, point) } }),
    aim:
      entity.kind === 'player'
        ? {
            ...entity.aim,
            value: { x: quantize(entity.aim.value.x), z: quantize(entity.aim.value.z) },
          }
        : undefined,
    healCharges: entity.kind === 'player' ? entity.healCharges : undefined,
    encounterId: entity.encounterId ?? undefined,
  };
  if (entity.boss) {
    const boss: BossSnapshot = {
      ...(entity.boss.shieldBreakTick !== undefined && {
        shieldBreakTick: entity.boss.shieldBreakTick,
      }),
      staggerCurrent: quantize(entity.boss.staggerCurrent),
      staggerThreshold: quantize(entity.boss.staggerThreshold),
      staggeredTicksRemaining: Math.max(0, entity.boss.staggerUntilTick - tick),
      phase: entity.boss.phase,
      phaseChangedAtTick: entity.boss.phaseChangedAtTick,
    };
    return { ...base, boss };
  }
  if (entity.summon) {
    return {
      ...base,
      summonOwnerId: entity.summon.ownerId,
      summonRemainingTicks: Math.max(0, entity.summon.remainingTicks),
    };
  }
  if (entity.zone) {
    return {
      ...base,
      zone: {
        damageType: entity.zone.damage[0]?.type,
        radius: quantize(entity.zone.radius),
        remainingTicks: Math.max(0, entity.zone.remainingTicks),
        intervalTicks: entity.zone.intervalTicks,
        nextPulseTick: entity.zone.nextPulseTick,
        danger: entity.zone.danger,
        avoidance: entity.zone.avoidance,
      },
    };
  }
  if (entity.projectile) {
    return {
      ...base,
      projectile: {
        damageType: entity.projectile.damage[0]?.type,
        radius: quantize(entity.projectile.radius),
        remainingTicks: Math.max(0, entity.projectile.remainingTicks),
      },
    };
  }
  if (entity.destructible) {
    return {
      ...base,
      destructible: {
        broken: entity.destructible.broken,
        maxHp: quantize(entity.destructible.maxHp),
      },
    };
  }
  return base;
}

export function createSnapshot(world: SimWorld, lastTick: number): FrameSnapshot {
  const entities = [...world.entities.values()]
    .filter((entity) => {
      if (entity.removed) return false;
      if (entity.kind === 'effect' && !entity.zone) return false;
      if (entity.kind === 'destructible' && entity.destructible?.broken) return true;
      return true;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((entity) => entitySnapshot(world, entity, lastTick));
  const boss = world.bossEntityId ? world.entities.get(world.bossEntityId) : undefined;
  return {
    tick: lastTick,
    ...(!world.dungeon.exploration &&
      !world.dungeon.expedition && {
        nextWaveId: world.dungeon.encounters.find(
          (e) => world.encounterRuntimes.get(e.encounterId)?.status !== 'cleared',
        )?.encounterId,
      }),
    arenaGateClosed: world.gateObstacle !== null,
    runId: world.setup.runId,
    rngStateHash: hashData(world.rng.getState()),
    contentHash: world.dungeon.contentHash,
    dungeonRevisionHash: world.dungeon.dungeonRevisionHash,
    eventSequence: world.eventSeq,
    entities,
    attemptsRemaining: world.attemptsRemaining,
    runBonuses: [...world.runBonuses],
    outcome: world.outcome,
    bossHp: boss ? quantize(boss.hp) : undefined,
    bossMaxHp: boss ? quantize(boss.maxHp) : undefined,
    ...(world.dungeon.exploration && {
      exploration: {
        arenaGateClosed: world.gateObstacle !== null,
        requiredGroupsRemaining: world.dungeon.encounters.filter(
          (encounter) =>
            !encounter.optional &&
            world.encounterRuntimes.get(encounter.encounterId)?.status !== 'cleared',
        ).length,
      },
    }),
    expedition: world.dungeon.expedition
      ? {
          activeRooms: world.dungeon.encounters
            .filter((e) => world.encounterRuntimes.get(e.encounterId)?.status === 'active')
            .map((e) => e.spawnZoneId),
          roomsRemaining: world.dungeon.encounters
            .filter(
              (encounter) =>
                world.encounterRuntimes.get(encounter.encounterId)?.status !== 'cleared',
            )
            .map((encounter) => encounter.spawnZoneId),
          exitUnlocked: world.bossSpawned && !world.bossEncounterActive,
        }
      : undefined,
  };
}

/** Full future-driving state; renderer and emitted event buffers are excluded. */
function serializable(value: unknown): unknown {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // At a half step, native steering can land on opposite sides in Node and
    // Chromium. Prefer the same tie within 1e-6 world units. This only affects
    // the diagnostic checksum, never the positions used by combat.
    const scaled = value / QUANT;
    const lower = Math.floor(scaled);
    if (Math.abs(scaled - lower - 0.5) <= 0.01) return (lower + 1) * QUANT;
    return value;
  }
  if (value instanceof Map)
    return [...value.entries()]
      .sort(([a], [b]) => String(a).localeCompare(String(b)))
      .map(([k, v]) => [k, serializable(v)]);
  if (value instanceof Set)
    return [...value]
      .map(serializable)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (Array.isArray(value)) return value.map(serializable);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, serializable(v)]));
  return value;
}
export function stateHashOf(world: SimWorld): string {
  const {
    profile: _profile,
    playerDotOrigins: _playerDotOrigins,
    defeatSource: _defeatSource,
    setup,
    catalog,
    dungeon,
    nav: _nav,
    rng,
    events: _events,
    ...state
  } = world;
  const text = canonicalJson(
    serializable({
      ...state,
      rng: rng.getState(),
      content: catalog.catalogHash,
      dungeon: dungeon.dungeonRevisionHash,
      build: setup.build.hash,
      seed: setup.seed,
      ruleset: setup.rulesetVersion,
    }),
  );
  // Two integer lanes: a diagnostic checksum, not an authentication primitive.
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822519);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
