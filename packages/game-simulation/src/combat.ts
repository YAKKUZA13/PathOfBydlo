import {
  KNIGHT_TECHNIQUES,
  clamp,
  computeDamage,
  EMPTY_SCALING,
  firstObstacleContact,
  hasLineOfSight,
  circleOverlapsObstacle,
  sweepCircleHit,
  SpatialHash,
  KNOCKBACK_TICKS,
  MAX_KNOCKBACK_DISTANCE,
  type CombatEvent,
  type DamageComponent,
  type DamageType,
  type DamageTargetState,
  type HitResolution,
  type ProjectileWarning,
  type SkillDefinitionV1,
  type Tick,
  type Vec2,
} from '@arpg/game-domain';
import {
  emit,
  isAlive,
  projectileOffset,
  spawnProjectileEntity,
  spawnSummonEntity,
  spawnZoneEntity,
  type ActionRecord,
  type ActiveActionState,
  type EntityState,
  type SimWorld,
  mobTuning,
} from './state';
import {
  applyDamageToPools,
  applyStatusEffect,
  effectiveResistances,
  summarizeStatuses,
} from './status';
import { despawnWhere, removeEntity } from './despawn';

export interface ResolvedSkillInfo {
  readonly skill: SkillDefinitionV1;
  readonly damageMultiplier: number;
}

export function getSkillFor(
  world: SimWorld,
  entity: EntityState,
  skillId: string,
): ResolvedSkillInfo | null {
  const build = world.setup.build;
  if (entity.kind === 'player') {
    if (skillId.startsWith('druid.basic_') && entity.form)
      return { skill: world.catalog.skills[skillId]!, damageMultiplier: 1 };
    if (skillId === build.basicSkillId) {
      return {
        skill: build.basicSkill,
        damageMultiplier: build.skillDamageMultipliers[skillId] ?? 1,
      };
    }
    const skill = build.skills.find((s) => s.id === skillId);
    if (!skill) return null;
    return { skill, damageMultiplier: build.skillDamageMultipliers[skillId] ?? 1 };
  }
  const skill = world.catalog.skills[skillId];
  if (!skill) return null;
  if (entity.kind === 'boss') {
    return { skill, damageMultiplier: world.dungeon.boss.damageMultiplier || 1 };
  }
  if (entity.kind === 'mob') {
    const encounter = mobTuning(world, entity);
    return { skill, damageMultiplier: encounter?.damageMultiplier ?? 1 };
  }
  return { skill, damageMultiplier: 1 };
}

export function bossDamageType(world: SimWorld, skillId: string): DamageType | null {
  return world.dungeon.boss.abilities.find((a) => a.skillId === skillId)?.damageType ?? null;
}

export function applyDamageTypeOverride(
  world: SimWorld,
  source: EntityState,
  skillId: string,
  components: readonly DamageComponent[],
): DamageComponent[] {
  if (source.kind === 'mob') {
    const type = mobTuning(world, source)?.damageType;
    return components.map((c) => ({ ...c, type: type ?? c.type }));
  }
  if (source.kind !== 'boss') return components.map((c) => ({ ...c }));
  const type = bossDamageType(world, skillId);
  if (!type) return components.map((c) => ({ ...c }));
  return components.map((c) => ({ ...c, type }));
}

export function resolveAimPoint(world: SimWorld, entity: EntityState): Vec2 {
  const aim = entity.aim;
  const margin = 0.1;
  if (aim.kind === 'worldPoint') {
    return {
      x: clamp(aim.value.x, world.bounds.minX + margin, world.bounds.maxX - margin),
      z: clamp(aim.value.z, world.bounds.minZ + margin, world.bounds.maxZ - margin),
    };
  }
  const len = Math.hypot(aim.value.x, aim.value.z);
  const normalized = len > 1e-6 ? { x: aim.value.x / len, z: aim.value.z / len } : entity.facing;
  return {
    x: clamp(
      entity.x + normalized.x * (aim.distance ?? 7),
      world.bounds.minX + margin,
      world.bounds.maxX - margin,
    ),
    z: clamp(
      entity.z + normalized.z * (aim.distance ?? 7),
      world.bounds.minZ + margin,
      world.bounds.maxZ - margin,
    ),
  };
}

// Same reach as the adjustable stick and the boss ground ability tables.
export const GROUND_CAST_RANGE = 12;

export function groundCastFailure(world: SimWorld, source: Vec2, point: Vec2) {
  if (Math.hypot(point.x - source.x, point.z - source.z) > GROUND_CAST_RANGE + 1e-9)
    return 'out-of-range' as const;
  // Walkable stairs have no blocker. Low cover may be cast over but not into.
  if (
    !hasLineOfSight(source, point, world.obstacles, { overLowCover: true }) ||
    world.obstacles.some((o) => o.blocksNav && circleOverlapsObstacle(point.x, point.z, 1e-6, o))
  )
    return 'blocked' as const;
  return undefined;
}

// A valid center on this side of a wall must not splash through it.
// A breakable can itself take damage without shielding itself.
function visibleFromArea(world: SimWorld, center: Vec2, target: EntityState) {
  const own = target.destructible?.obstacleId;
  return hasLineOfSight(center, target, world.obstacles, { overLowCover: true, ignoreId: own });
}

export function aimDirectionFor(entity: EntityState, aimPoint: Vec2): Vec2 {
  const dx = aimPoint.x - entity.x;
  const dz = aimPoint.z - entity.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return entity.facing;
  return { x: dx / len, z: dz / len };
}

export function isHostile(source: EntityState, target: EntityState): boolean {
  if (target.kind === 'destructible') return source.faction === 'player';
  if (source.faction === 'player') return target.faction === 'enemy';
  if (source.faction === 'enemy') return target.faction === 'player';
  return false;
}

export function validTargets(world: SimWorld, source: EntityState): EntityState[] {
  const out: EntityState[] = [];
  for (const entity of world.entities.values()) {
    if (entity.removed || entity.dead || entity.id === source.id) continue;
    if (!isAlive(entity)) continue;
    if (entity.kind === 'projectile' || entity.kind === 'effect' || entity.kind === 'summon')
      continue;
    if (!isHostile(source, entity)) continue;
    out.push(entity);
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function withinArc(
  source: EntityState,
  target: EntityState,
  direction: Vec2,
  radius: number,
  angleDeg: number,
  checkEdge = false,
): boolean {
  const dx = target.x - source.x;
  const dz = target.z - source.z;
  const dist = Math.hypot(dx, dz);
  if (!touchesRadius(dist, radius, target.radius)) return false;
  if (dist <= Math.max(0.3, target.radius)) return true;
  const dot = (dx / dist) * direction.x + (dz / dist) * direction.z;
  const angle = Math.acos(clamp(dot, -1, 1));
  const half = (angleDeg * Math.PI) / 360;
  if (angle <= half) return true;
  if (!checkEdge) return false;
  // Closest point on the finite radial edge, including the outer corner.
  const delta = angle - half;
  const along = dist * Math.cos(delta);
  return (
    Math.hypot(along - clamp(along, 0, radius), dist * Math.sin(delta)) <= target.radius + 1e-9
  );
}

function touchesRadius(distance: number, radius: number, targetRadius: number): boolean {
  // Tangency counts. Allow for floating-point subtraction at translated origins.
  return distance <= radius + targetRadius + 1e-9;
}

function withinDisk(target: EntityState, center: Vec2, radius: number): boolean {
  return touchesRadius(Math.hypot(target.x - center.x, target.z - center.z), radius, target.radius);
}

export interface HitAttempt {
  readonly projectileContact?: true;
  readonly sourceId: string;
  readonly targetId: string;
  readonly actionInstanceId: string;
  readonly skillId: string;
  readonly hitSequence: number;
  readonly damage: readonly DamageComponent[];
  readonly avoidance:
    | 'dodgeableStrike'
    | 'dodgeableProjectile'
    | 'groundHazard'
    | 'persistentArea'
    | 'undodgeable';
  readonly blockable: boolean;
  readonly parryable: boolean;
  readonly staggerPower: number;
  readonly knockbackDistance: number;
  readonly hitPoint: Vec2;
  readonly damageMultiplier: number;
  readonly critChance: number;
  readonly critMultiplier: number;
}

interface ProjectileShape {
  readonly radius: number;
  readonly speed: number;
  readonly lifetimeTicks: Tick;
  readonly pierce: boolean;
  readonly stopOnWall: boolean;
}

/** Creates the authoritative attack at the active tick. */
export function spawnAttackForAction(
  world: SimWorld,
  source: EntityState,
  action: ActiveActionState,
): void {
  const skill = action.skill;
  const hit = skill.hit;
  const record = world.actionRecords.get(action.instanceId);
  const damageMultiplier = record?.damageMultiplier ?? 1;

  if (hit) {
    if (record && source.kind === 'player') record.awaitingContact = true;
    const shape = hit.hitShape;
    if (shape.kind === 'projectileSphere') {
      spawnVolley(world, source, action, shape);
    } else if (shape.kind === 'arcSector') {
      const candidates = validTargets(world, source)
        .filter((t) =>
          withinArc(
            source,
            t,
            action.direction,
            shape.radius,
            shape.angleDeg,
            skill.id === 'frost-warden.skill.beam_sweep',
          ),
        )
        .filter(
          (t) =>
            (skill.id !== 'frost-warden.skill.beam_sweep' &&
              skill.id !== 'knight.cleave' &&
              skill.id !== 'ranger.spear_sweep' &&
              skill.id !== 'ranger.basic_spear') ||
            visibleFromArea(world, source, t),
        )
        .sort((a, b) => {
          const da = Math.hypot(a.x - source.x, a.z - source.z);
          const db = Math.hypot(b.x - source.x, b.z - source.z);
          if (da !== db) return da - db;
          return a.id < b.id ? -1 : 1;
        })
        .slice(0, hit.maxTargets ?? 99);
      for (const target of candidates) {
        resolveHitAttempt(world, {
          sourceId: source.id,
          targetId: target.id,
          actionInstanceId: action.instanceId,
          skillId: skill.id,
          hitSequence: action.hitSequence++,
          damage: applyDamageTypeOverride(world, source, skill.id, hit.damage),
          avoidance: hit.avoidance,
          blockable: hit.blockable,
          parryable: hit.parryable,
          staggerPower: hit.staggerPower,
          knockbackDistance: hit.knockbackDistance,
          hitPoint: { x: target.x, z: target.z },
          damageMultiplier,
          critChance: source.critChance,
          critMultiplier: source.critMultiplier,
        });
      }
    } else if (shape.kind === 'disk') {
      const candidates = validTargets(world, source)
        .filter(
          (t) =>
            withinDisk(t, action.aimPoint, shape.radius) &&
            (skill.targeting !== 'worldPoint' || visibleFromArea(world, action.aimPoint, t)),
        )
        .sort((a, b) => {
          const da = Math.hypot(a.x - action.aimPoint.x, a.z - action.aimPoint.z);
          const db = Math.hypot(b.x - action.aimPoint.x, b.z - action.aimPoint.z);
          if (da !== db) return da - db;
          return a.id < b.id ? -1 : 1;
        })
        .slice(0, hit.maxTargets ?? 99);
      for (const target of candidates) {
        resolveHitAttempt(world, {
          sourceId: source.id,
          targetId: target.id,
          actionInstanceId: action.instanceId,
          skillId: skill.id,
          hitSequence: action.hitSequence++,
          damage: applyDamageTypeOverride(world, source, skill.id, hit.damage),
          avoidance: hit.avoidance,
          blockable: hit.blockable,
          parryable: hit.parryable,
          staggerPower: hit.staggerPower,
          knockbackDistance: hit.knockbackDistance,
          hitPoint: { x: target.x, z: target.z },
          damageMultiplier,
          critChance: source.critChance,
          critMultiplier: source.critMultiplier,
        });
      }
    } else if (shape.kind === 'groundZone') {
      const zone = spawnZoneEntity(world, source, {
        actionInstanceId: action.instanceId,
        skillId: skill.id,
        x: action.aimPoint.x,
        z: action.aimPoint.z,
        radius: shape.radius,
        durationTicks: shape.durationTicks,
        intervalTicks: shape.intervalTicks,
        damage: applyDamageTypeOverride(world, source, skill.id, hit.damage),
        avoidance:
          hit.avoidance === 'dodgeableStrike' || hit.avoidance === 'dodgeableProjectile'
            ? 'persistentArea'
            : hit.avoidance,
        maxTargets: shape.maxTargets,
        maxHitsPerTarget: hit.maxHitsPerTargetPerAction,
        firstPulseOffsetTicks: Math.max(1, shape.intervalTicks),
        danger: true,
        hitSequenceBase: 1,
      });
      emit(world, {
        kind: 'ZoneSpawned',
        tick: world.tick,
        sourceId: source.id,
        zoneId: zone.id,
        actionInstanceId: action.instanceId,
        center: { x: zone.x, z: zone.z },
        radius: shape.radius,
        danger: true,
      });
    }
  }

  for (const effect of skill.effects) {
    switch (effect.kind) {
      case 'transform': {
        source.form = { kind: effect.form, untilTick: world.tick + effect.durationTicks };
        emit(world, {
          kind: 'FormChanged',
          actorId: source.id,
          tick: world.tick,
          form: effect.form,
          center: { x: source.x, z: source.z },
        });
        break;
      }
      case 'spawnSummon': {
        const existing = [...world.entities.values()].filter(
          (e) => e.summon && e.summon.ownerId === source.id && !e.dead,
        );
        if (existing.length >= effect.maxCount) break;
        const summon = spawnSummonEntity(world, source, effect.summonId);
        if (summon.summon) summon.summon.remainingTicks = effect.durationTicks;
        emit(world, {
          kind: 'SummonSpawned',
          tick: world.tick,
          summonId: summon.id,
          ownerId: source.id,
        });
        break;
      }
      case 'spawnZone': {
        const zone = spawnZoneEntity(world, source, {
          actionInstanceId: action.instanceId,
          skillId: skill.id,
          x: action.aimPoint.x,
          z: action.aimPoint.z,
          radius: effect.radius,
          durationTicks: effect.durationTicks,
          intervalTicks: effect.intervalTicks,
          damage: applyDamageTypeOverride(world, source, skill.id, effect.damage),
          avoidance:
            effect.avoidance === 'dodgeableStrike' || effect.avoidance === 'dodgeableProjectile'
              ? 'persistentArea'
              : effect.avoidance,
          maxTargets: effect.maxTargets,
          maxHitsPerTarget: 99,
          firstPulseOffsetTicks: Math.max(1, effect.intervalTicks),
          danger: true,
          hitSequenceBase: 500,
        });
        emit(world, {
          kind: 'ZoneSpawned',
          tick: world.tick,
          sourceId: source.id,
          zoneId: zone.id,
          actionInstanceId: action.instanceId,
          center: { x: zone.x, z: zone.z },
          radius: effect.radius,
          danger: true,
        });
        break;
      }
      case 'dealAreaDamage':
        applyAreaDamage(
          world,
          source,
          action,
          effect.radius,
          applyDamageTypeOverride(world, source, skill.id, effect.damage),
          effect.maxTargets,
        );
        break;
      case 'heal': {
        const amount = (effect.flat ?? 0) + (effect.pctMaxHp ? source.maxHp * effect.pctMaxHp : 0);
        const before = source.hp;
        source.hp = Math.min(source.maxHp, source.hp + Math.max(0, amount));
        if (skill.native === 'heal')
          emit(world, {
            kind: 'HealingUsed',
            actorId: source.id,
            tick: world.tick,
            amount: source.hp - before,
            charges: source.healCharges,
          });
        break;
      }
      default:
        break;
    }
  }
}

export const SHARD_HALF_GAP = Math.PI / 6;

function volleyDirections(action: ActiveActionState): Vec2[] {
  const volley = action.skill.hit?.volley;
  const count = clamp(Math.round(volley?.count ?? 1), 1, 24);
  const base = Math.atan2(action.direction.x, action.direction.z);
  const spread = ((volley?.spreadDeg ?? 0) * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => {
    const angle =
      volley?.pattern === 'ring'
        ? action.shardExit && count > 1
          ? base + SHARD_HALF_GAP + (i / (count - 1)) * (2 * Math.PI - 2 * SHARD_HALF_GAP)
          : (i / count) * Math.PI * 2 + base
        : count === 1
          ? base
          : base - spread / 2 + (spread * i) / (count - 1);
    return { x: Math.sin(angle), z: Math.cos(angle) };
  });
}

// Predict only fixed geometry. Actors may move out of the lane before launch.
export function projectileWarnings(
  world: SimWorld,
  source: EntityState,
  action: ActiveActionState,
): ProjectileWarning[] | undefined {
  const shape = action.skill.hit?.hitShape;
  if (!action.telegraphEmitted || action.telegraphEnded || shape?.kind !== 'projectileSphere')
    return;
  const offset = projectileOffset(source);
  const range = (shape.speed / 60) * shape.lifetimeTicks;
  return volleyDirections(action).map((direction) => {
    const from = { x: source.x + direction.x * offset, z: source.z + direction.z * offset };
    const to = { x: from.x + direction.x * range, z: from.z + direction.z * range };
    const wall = shape.stopOnWall
      ? firstObstacleContact(from, to, shape.radius, world.obstacles)
      : null;
    return { direction, offset, length: range * (wall?.time ?? 1), radius: shape.radius };
  });
}

function spawnVolley(
  world: SimWorld,
  source: EntityState,
  action: ActiveActionState,
  shape: ProjectileShape,
): void {
  const hit = action.skill.hit!;
  const directions = volleyDirections(action);
  // Snapshot the launch limit. The action record outlives recovery and is
  // retained while any projectile from this cast is still in flight.
  const record = world.actionRecords.get(action.instanceId);
  if (record && directions.length > 1) {
    record.projectileContacts ??= { limit: hit.maxHitsPerTargetPerAction, counts: new Map() };
  }
  for (const [i, direction] of directions.entries()) {
    const projectile = spawnProjectileEntity(world, source, {
      actionInstanceId: action.instanceId,
      skillId: action.skill.id,
      direction,
      speed: shape.speed,
      radius: shape.radius,
      lifetimeTicks: shape.lifetimeTicks,
      damage: applyDamageTypeOverride(world, source, action.skill.id, hit.damage),
      avoidance: hit.avoidance === 'dodgeableStrike' ? 'dodgeableProjectile' : hit.avoidance,
      blockable: hit.blockable,
      parryable: hit.parryable,
      staggerPower: hit.staggerPower,
      knockbackDistance: hit.knockbackDistance,
      hitSequence: action.hitSequence + i,
      pierce: shape.pierce,
      stopOnWall: shape.stopOnWall,
      maxTargets: hit.maxTargets ?? 99,
    });
    emit(world, {
      kind: 'ProjectileSpawned',
      tick: world.tick,
      sourceId: source.id,
      projectileId: projectile.id,
      actionInstanceId: action.instanceId,
    });
  }
  action.hitSequence += directions.length;
}

export function resolveHitAttempt(world: SimWorld, attempt: HitAttempt): void {
  if (world.collectingHits) {
    world.pendingHits.push(attempt);
    return;
  }
  const sourceRecord = world.actionRecords.get(attempt.actionInstanceId);
  const source = world.entities.get(attempt.sourceId) ?? sourceRecord?.sourceSnapshot;
  const target = world.entities.get(attempt.targetId);
  if (!source || !target || target.removed) return;
  const alreadyDeadThisTick = target.dead && world.pendingDeaths.has(target.id);
  if (target.dead && !alreadyDeadThisTick) return;
  const eventId = `${world.setup.runId}:${world.tick}:${attempt.sourceId}:${attempt.actionInstanceId}:${attempt.hitSequence}:${attempt.targetId}`;
  if (world.hitLog.has(eventId)) return;
  world.hitLog.add(eventId);
  world.telemetry.hitAttempts += 1;
  world.telemetry.hitChecks += 1;
  if ((!isAlive(target) && !alreadyDeadThisTick) || world.tick < target.immuneUntilTick) return;

  // Resolve in flush order, before defense, RNG, on-hit effects and damage.
  // Block, parry and dodge spend a contact. Immunity, zones and DoTs do not.
  const contacts = attempt.projectileContact && sourceRecord?.projectileContacts;
  if (contacts) {
    const used = contacts.counts.get(target.id) ?? 0;
    if (used >= contacts.limit) return;
    contacts.counts.set(target.id, used + 1);
  }

  // A swing committed in animal form keeps its on-hit grants through expiry.
  const skill = sourceRecord
    ? (getSkillFor(world, sourceRecord.sourceSnapshot ?? source, sourceRecord.skillId)?.skill ??
      null)
    : null;

  const dx = source.x - target.x;
  const dz = source.z - target.z;
  const sourceDistance = Math.hypot(dx, dz);
  const sourceDir =
    sourceDistance > 1e-6 ? { x: dx / sourceDistance, z: dz / sourceDistance } : target.facing;
  const facingAngle = Math.acos(
    clamp(target.facing.x * sourceDir.x + target.facing.z * sourceDir.z, -1, 1),
  );

  const dodge = target.dodge;
  const inAvoidWindow =
    dodge !== null && world.tick >= dodge.avoidStartTick && world.tick < dodge.avoidEndTick;
  const dodgeable =
    attempt.avoidance === 'dodgeableStrike' || attempt.avoidance === 'dodgeableProjectile';
  if (inAvoidWindow && dodgeable) {
    world.telemetry.dodgeAvoids += 1;
    emitHit(world, attempt, { result: 'avoided', reason: 'dodgeWindow' }, [], false);
    return;
  }
  if (dodge && !dodgeable) world.telemetry.dodgeFailed += 1;

  const parryActive = target.canParry && world.tick < target.parryActiveUntilTick;
  if (attempt.parryable && parryActive && facingAngle <= Math.PI / 2) {
    world.telemetry.parrySuccess += 1;
    target.parryCounterUntilTick = world.tick + KNIGHT_TECHNIQUES.counterTicks;
    emit(world, {
      kind: 'ParrySucceeded',
      tick: world.tick,
      actorId: target.id,
      sourceId: source.id,
      counterWindowTicks: KNIGHT_TECHNIQUES.counterTicks,
    });
    emitHit(
      world,
      attempt,
      { result: 'parried', parryId: `parry:${world.tick}:${target.id}` },
      [],
      false,
    );
    return;
  }

  const guardActive = target.guard && target.canGuard && !target.dodge;
  const blocked = guardActive && attempt.blockable && facingAngle <= (130 * Math.PI) / 360;

  const status = summarizeStatuses(world, target);
  const targetState: DamageTargetState = {
    armor:
      target.armor * (source.kind === 'player' ? 1 - (world.setup.build.armorPenetration ?? 0) : 1),
    resistances: effectiveResistances(world, target),
    energyShield: target.energyShield,
    hp: target.hp,
  };
  const bossStaggered =
    target.kind === 'boss' && target.boss ? world.tick < target.boss.staggerUntilTick : false;

  const output = computeDamage({
    components: attempt.damage,
    scaling: {
      ...EMPTY_SCALING,
      increasedPct:
        sourceRecord?.increasedPct ?? (source.kind === 'player' ? world.setup.build.damagePct : 0),
      moreMultipliers: [attempt.damageMultiplier],
      critChance: attempt.critChance,
      critMultiplier: attempt.critMultiplier,
      penetration:
        source.kind === 'player'
          ? Object.fromEntries(
              Object.keys(target.resistances).map((type) => [
                type,
                world.setup.build.penetration ?? 0,
              ]),
            )
          : {},
    },
    target: targetState,
    blockActive: blocked,
    blockReduction: world.setup.build.guardReduction,
    staggered: bossStaggered,
    incomingMultiplier: status.incomingDamageMultiplier * (target.form?.kind === 'bear' ? 0.7 : 1),
    critRoll: world.rng.float(),
  });

  applyDamageToPools(world, target, output.damageToShield, output.damageToHp, attempt.sourceId);
  const damageTypes = [...new Set(attempt.damage.map((c) => c.type))];
  emit(world, {
    kind: 'DamageDealt',
    tick: world.tick,
    sourceId: source.id,
    targetId: target.id,
    actionInstanceId: attempt.actionInstanceId,
    amount: output.totalAfterBlock,
    toShield: output.damageToShield,
    ...(output.damageToShield > 0 && target.energyShield === 0 && { shieldBroken: true as const }),
    toHp: output.damageToHp,
    critical: output.critical,
    damageTypes,
  });
  if (blocked) {
    world.telemetry.guardBlockedDamage += output.totalBeforeBlock - output.totalAfterBlock;
  } else {
    world.telemetry.hits += 1;
  }
  if (target.kind === 'player') {
    if (!alreadyDeadThisTick && target.dead && output.damageToHp > 0)
      world.defeatSource = {
        archetypeId: source.archetypeId,
        skillId: attempt.skillId,
        avoidance: attempt.avoidance,
      };
    world.telemetry.damageTakenBySource[source.archetypeId] =
      (world.telemetry.damageTakenBySource[source.archetypeId] ?? 0) + output.totalAfterBlock;
    const total = output.components.reduce((n, c) => n + c.afterMitigation, 0);
    for (const c of output.components)
      world.telemetry.damageTakenByType[c.type] +=
        total > 0 ? (output.totalAfterBlock * c.afterMitigation) / total : 0;
  }
  const resolution: HitResolution = blocked
    ? { result: 'blocked', damageToShield: output.damageToShield, damageToHp: output.damageToHp }
    : { result: 'hit', damageToShield: output.damageToShield, damageToHp: output.damageToHp };
  emitHit(world, attempt, resolution, damageTypes, output.critical);

  if (attempt.knockbackDistance > 0 && !target.dead) {
    const distance = clamp(attempt.knockbackDistance, 0, MAX_KNOCKBACK_DISTANCE);
    const dir =
      sourceDistance > 1e-6 ? { x: -dx / sourceDistance, z: -dz / sourceDistance } : target.facing;
    target.knockback = {
      dir,
      remainingTicks: KNOCKBACK_TICKS,
      perTick: distance / KNOCKBACK_TICKS,
    };
  }

  if (target.kind === 'boss' && target.boss && !target.dead) {
    applyStagger(world, target, attempt.staggerPower);
  } else if (target.kind === 'mob' && target.ai) {
    target.hitReactionUntil = world.tick + 6;
    target.ai.reactionUntil = world.tick + 6;
    if (
      target.action &&
      world.tick < target.action.activeStartTick &&
      output.damageToHp > target.maxHp * 0.06
    ) {
      cancelAction(world, target, 'hitReaction');
    }
  }

  if (skill) {
    for (const effect of skill.effects) {
      if (effect.kind === 'applyStatus') applyStatusEffect(world, source, target, effect, skill.id);
    }
  }
  if (sourceRecord) {
    applyOnHitGrant(world, source, skill, sourceRecord);
    resolveCombo(world, source, target, attempt, sourceRecord, 1);
  }
}

function applyOnHitGrant(
  world: SimWorld,
  source: EntityState,
  skill: SkillDefinitionV1 | null,
  record: ActionRecord,
): void {
  if (!skill) return;
  for (const effect of skill.effects) {
    if (effect.kind !== 'grantResource') continue;
    const key = `${effect.resource}:${effect.amount}:${effect.oncePerAction}`;
    if (effect.oncePerAction && record.grantsApplied.has(key)) continue;
    if (effect.resource === 'mana') {
      source.mana = Math.min(source.maxMana, source.mana + Math.max(0, effect.amount));
    } else {
      if (source.kind === 'player') {
        world.telemetry.secondaryOverflow += Math.max(
          0,
          source.secondary + Math.max(0, effect.amount) - source.maxSecondary,
        );
      }
      source.secondary = Math.min(
        source.maxSecondary,
        source.secondary + Math.max(0, effect.amount),
      );
    }
    record.grantsApplied.add(key);
  }
}

export function applyStagger(world: SimWorld, bossEntity: EntityState, staggerPower: number): void {
  const boss = bossEntity.boss;
  if (!boss) return;
  if (world.tick < boss.staggerUntilTick || world.tick < boss.staggerImmunityUntilTick) return;
  boss.staggerCurrent += Math.max(0, staggerPower);
  if (boss.staggerCurrent < boss.staggerThreshold) return;
  const archetype = world.catalog.bosses[bossEntity.archetypeId]!;
  const duration = archetype.stagger.durationTicks;
  boss.staggerCurrent = 0;
  boss.staggerUntilTick = world.tick + duration;
  boss.staggerImmunityUntilTick = world.tick + duration + archetype.stagger.immunityTicks;
  boss.staggerCount += 1;
  boss.staggerThreshold = Math.min(
    archetype.stagger.threshold * archetype.stagger.maxThresholdMultiplier,
    boss.staggerThreshold * archetype.stagger.thresholdGrowth,
  );
  world.telemetry.bossStaggerCount += 1;
  interruptBoss(world, bossEntity, 'stagger');
  emit(world, {
    kind: 'BossStaggered',
    tick: world.tick,
    bossId: bossEntity.id,
    durationTicks: duration,
  });
}

export function interruptBoss(
  world: SimWorld,
  entity: EntityState,
  reason: 'phaseChange' | 'shieldBreak' | 'stagger' | 'death' | 'encounterReset',
) {
  const boss = entity.boss!;
  const recovery = entity.action?.activated ? entity.action.endTick + 1 : 0;
  cancelAction(world, entity, reason);
  boss.sequence.length = 0;
  boss.finishing = false;
  entity.moveIntent = { x: 0, z: 0 };
  entity.vx = entity.vz = 0;
  boss.nextDecisionTick = Math.max(
    boss.nextDecisionTick,
    recovery,
    boss.staggerUntilTick + 1,
    world.tick + 45,
  );
  despawnWhere(
    world,
    (e) => e.projectile?.ownerId === entity.id || e.zone?.ownerId === entity.id,
    'expired',
  );
  for (const victim of world.entities.values()) {
    victim.statuses = victim.statuses.filter(
      (s) => s.sourceId !== entity.id || !world.catalog.statuses[s.statusId]?.dot,
    );
  }
}

export function cancelAction(world: SimWorld, entity: EntityState, reason: string): void {
  if (!entity.action) return;
  if (world.telegraphsActive.delete(entity.action.instanceId)) {
    emit(world, {
      kind: 'TelegraphEnded',
      tick: world.tick,
      sourceId: entity.id,
      actionInstanceId: entity.action.instanceId,
    });
  }
  emit(world, {
    kind: 'ActionCancelled',
    spent: {
      mana: entity.action.committedMana,
      secondary: entity.action.committedSecondary,
      healCharges: entity.action.skill.native === 'heal' && entity.action.activated ? 1 : 0,
    },
    tick: world.tick,
    actorId: entity.id,
    actionInstanceId: entity.action.instanceId,
    reason,
  });
  entity.action = null;
  entity.locomotion = 'idle';
}

function resolveCombo(
  world: SimWorld,
  source: EntityState,
  target: EntityState,
  attempt: HitAttempt,
  record: ActionRecord,
  depth: number,
): void {
  const combo = world.catalog.combos.find((c) => c.sourceSkillId === attempt.skillId);
  if (!combo || depth > combo.maxTriggerDepth) return;
  const key = `${combo.id}:${target.id}`;
  if (combo.oncePerActionTarget && record.comboTargets.has(key)) return;
  if (world.tick < (world.comboCooldowns.get(combo.id) ?? 0)) return;
  const instance = target.statuses.find((s) => s.statusId === combo.requiresStatusId);
  if (!instance || instance.stacks <= 0) return;
  const consumed = Math.min(instance.stacks, combo.consumeMaxStacks);
  if (consumed <= 0) return;

  const remainingStacks = instance.stacks - consumed;
  target.statuses = target.statuses
    .map((s) => (s === instance ? { ...s, stacks: remainingStacks } : s))
    .filter((s) => s.stacks > 0);
  record.comboTargets.add(key);
  world.comboCooldowns.set(combo.id, world.tick + combo.internalCooldownTicks);
  world.telemetry.comboTriggerRate += 1;

  const scale = Math.min(consumed, combo.maxStacksScaled);
  const components: DamageComponent[] = combo.damagePerStack.map((d) => ({
    type: d.type,
    baseAmount: d.baseAmount * scale,
    tags: [],
  }));
  const center = { x: target.x, z: target.z };
  emit(world, {
    kind: 'ComboTriggered',
    consumedStacks: consumed,
    radius: combo.radius,
    center,
    tick: world.tick,
    sourceId: source.id,
    comboId: combo.id,
    chainDepth: depth,
    targetId: target.id,
  });
  const before = world.events.length;
  applyAreaDamage(world, source, null, combo.radius, components, 6, center);
  for (const event of world.events.slice(before))
    if (event.kind === 'DamageDealt') world.telemetry.comboDamageContribution += event.amount;
}

export function applyAreaDamage(
  world: SimWorld,
  source: EntityState,
  action: ActiveActionState | null,
  radius: number,
  components: readonly DamageComponent[],
  maxTargets: number,
  center: Vec2 = action?.aimPoint ?? { x: source.x, z: source.z },
): void {
  const instanceId = action?.instanceId ?? `burst:${world.tick}:${source.id}`;
  if (!world.actionRecords.has(instanceId)) {
    world.actionRecords.set(instanceId, {
      instanceId,
      sourceId: source.id,
      skillId: action?.skillId ?? 'burst',
      damageMultiplier: 1,
      grantsApplied: new Set(),
      comboTargets: new Set(),
    });
  }
  const candidates = validTargets(world, source)
    .filter((t) => withinDisk(t, center, radius) && visibleFromArea(world, center, t))
    .sort((a, b) => {
      const da = Math.hypot(a.x - center.x, a.z - center.z);
      const db = Math.hypot(b.x - center.x, b.z - center.z);
      if (da !== db) return da - db;
      return a.id < b.id ? -1 : 1;
    })
    .slice(0, Math.max(1, maxTargets));
  let sequence = action ? action.hitSequence : 0;
  for (const target of candidates) {
    resolveHitAttempt(world, {
      sourceId: source.id,
      targetId: target.id,
      actionInstanceId: instanceId,
      skillId: action?.skillId ?? 'burst',
      hitSequence: 700 + sequence++,
      damage: components,
      avoidance: 'groundHazard',
      blockable: false,
      parryable: false,
      staggerPower: 2,
      knockbackDistance: 0,
      hitPoint: { x: target.x, z: target.z },
      damageMultiplier: 1,
      critChance: source.critChance,
      critMultiplier: source.critMultiplier,
    });
  }
}

function emitHit(
  world: SimWorld,
  attempt: HitAttempt,
  resolution: HitResolution,
  damageTypes: readonly DamageType[],
  critical: boolean,
): void {
  const record = world.actionRecords.get(attempt.actionInstanceId);
  if (record?.awaitingContact) delete record.awaitingContact;
  emit(world, {
    kind: 'HitResolved',
    tick: world.tick,
    sourceId: attempt.sourceId,
    targetId: attempt.targetId,
    actionInstanceId: attempt.actionInstanceId,
    resolution,
    damageTypes,
    critical,
  });
}

/** Moves projectiles, performs swept collision and expires them. */
export function updateProjectiles(world: SimWorld): void {
  const targets = new SpatialHash<EntityState>(4);
  for (const entity of world.entities.values()) {
    if (!entity.dead && !entity.removed && entity.kind !== 'projectile' && entity.kind !== 'effect')
      targets.insert(entity);
  }
  const projectiles = [...world.entities.values()]
    .filter((e) => e.projectile && !e.dead && !e.removed)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const projectile of projectiles) {
    const state = projectile.projectile!;
    if (state.remainingTicks <= 0) {
      removeEntity(world, projectile, 'expired');
      continue;
    }
    const record = world.actionRecords.get(state.actionInstanceId);
    const owner = world.entities.get(state.ownerId) ?? record?.sourceSnapshot;
    if (!owner) {
      removeEntity(world, projectile, 'expired');
      continue;
    }
    const fromX = projectile.x;
    const fromZ = projectile.z;
    const step = state.speed / 60;
    const proposedX = fromX + state.direction.x * step;
    const proposedZ = fromZ + state.direction.z * step;

    const wallContact = state.stopOnWall
      ? firstObstacleContact(
          { x: fromX, z: fromZ },
          { x: proposedX, z: proposedZ },
          state.radius,
          world.obstacles,
        )
      : null;

    const candidates: { entity: EntityState; t: number }[] = [];
    const midX = (fromX + proposedX) / 2,
      midZ = (fromZ + proposedZ) / 2;
    const queryRadius = Math.hypot(proposedX - fromX, proposedZ - fromZ) / 2 + state.radius;
    for (const candidate of targets.query(midX, midZ, queryRadius)) {
      const target = world.entities.get(candidate.id);
      if (!target) continue;
      if (target.id === projectile.id || target.removed || target.dead) continue;
      if (target.kind === 'projectile' || target.kind === 'effect') continue;
      if (!isHostile(owner, target)) continue;
      const t = segmentCircleHit(
        fromX,
        fromZ,
        proposedX,
        proposedZ,
        target.x,
        target.z,
        state.radius + target.radius,
      );
      // On an exact tie the obstacle wins. Never damage an actor behind a wall,
      // and never let a later wall suppress an earlier actor contact.
      if (t !== null && (!wallContact || t < wallContact.time))
        candidates.push({ entity: target, t });
    }
    candidates.sort((a, b) => {
      if (a.t !== b.t) return a.t - b.t;
      return a.entity.id < b.entity.id ? -1 : 1;
    });

    let consumed = false;
    for (const candidate of candidates) {
      if (state.hits.has(candidate.entity.id)) continue;
      if (!state.pierce && state.hits.size >= state.maxTargets) break;
      state.hits.add(candidate.entity.id);
      const liveOwner = world.entities.get(state.ownerId) ?? record?.sourceSnapshot;
      if (!liveOwner) break;
      resolveHitAttempt(world, {
        projectileContact: true,
        sourceId: state.ownerId,
        targetId: candidate.entity.id,
        actionInstanceId: state.actionInstanceId,
        skillId: state.skillId,
        hitSequence: state.hitSequence,
        damage: state.damage,
        avoidance: state.avoidance,
        blockable: state.blockable,
        parryable: state.parryable,
        staggerPower: state.staggerPower,
        knockbackDistance: state.knockbackDistance,
        hitPoint: { x: candidate.entity.x, z: candidate.entity.z },
        damageMultiplier: record?.damageMultiplier ?? 1,
        critChance: liveOwner.critChance,
        critMultiplier: liveOwner.critMultiplier,
      });
      if (!state.pierce || state.hits.size >= state.maxTargets) {
        consumed = true;
        break;
      }
    }
    if (consumed) {
      removeEntity(world, projectile, 'expired');
      continue;
    }
    if (wallContact) {
      const wall = wallContact.obstacle;
      projectile.x = wallContact.point.x;
      projectile.z = wallContact.point.z;
      const destructibleId = wall.id.startsWith('placement:')
        ? `destructible_${wall.id.slice('placement:'.length)}`
        : null;
      const destructible = destructibleId ? world.entities.get(destructibleId) : undefined;
      if (destructible && isAlive(destructible) && !state.hits.has(destructible.id)) {
        resolveHitAttempt(world, {
          projectileContact: true,
          sourceId: state.ownerId,
          targetId: destructible.id,
          actionInstanceId: state.actionInstanceId,
          skillId: state.skillId,
          hitSequence: state.hitSequence,
          damage: state.damage,
          avoidance: state.avoidance,
          blockable: false,
          parryable: false,
          staggerPower: state.staggerPower,
          knockbackDistance: 0,
          hitPoint: wallContact.point,
          damageMultiplier: record?.damageMultiplier ?? 1,
          critChance: owner.critChance,
          critMultiplier: owner.critMultiplier,
        });
      }
      removeEntity(world, projectile, 'expired');
      continue;
    }
    projectile.x = proposedX;
    projectile.z = proposedZ;
    state.remainingTicks -= 1;
  }
}

export function segmentCircleHit(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  cx: number,
  cz: number,
  radius: number,
): number | null {
  return (
    sweepCircleHit({ x: x0, z: z0 }, { x: x1, z: z1 }, 0, { x: cx, z: cz, radius })?.time ?? null
  );
}

export function updateZones(world: SimWorld): void {
  const zones = [...world.entities.values()]
    .filter((e) => e.zone && !e.removed)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const zoneEntity of zones) {
    const zone = zoneEntity.zone!;
    if (zone.remainingTicks <= 0) {
      emit(world, { kind: 'ZoneDespawned', tick: world.tick, zoneId: zoneEntity.id });
      removeEntity(world, zoneEntity, 'expired');
      continue;
    }
    if (world.tick >= zone.nextPulseTick) {
      const record = world.actionRecords.get(zone.actionInstanceId);
      const owner = world.entities.get(zone.ownerId) ?? record?.sourceSnapshot;
      if (owner) {
        const candidates = validTargets(world, owner)
          .filter(
            (t) => withinDisk(t, zoneEntity, zone.radius) && visibleFromArea(world, zoneEntity, t),
          )
          .filter((t) => (zone.hitsPerTarget.get(t.id) ?? 0) < zone.maxHitsPerTarget)
          .sort((a, b) => {
            const da = Math.hypot(a.x - zoneEntity.x, a.z - zoneEntity.z);
            const db = Math.hypot(b.x - zoneEntity.x, b.z - zoneEntity.z);
            if (da !== db) return da - db;
            return a.id < b.id ? -1 : 1;
          })
          .slice(0, zone.maxTargets);
        for (const target of candidates) {
          zone.hitsPerTarget.set(target.id, (zone.hitsPerTarget.get(target.id) ?? 0) + 1);
          resolveHitAttempt(world, {
            sourceId: zone.ownerId,
            targetId: target.id,
            actionInstanceId: zone.actionInstanceId,
            skillId: zone.skillId,
            hitSequence: zone.hitSequenceBase + zone.pulseIndex * 100,
            damage: zone.damage,
            avoidance: zone.avoidance,
            blockable: false,
            parryable: false,
            staggerPower: 2,
            knockbackDistance: 0,
            hitPoint: { x: target.x, z: target.z },
            damageMultiplier: record?.damageMultiplier ?? 1,
            critChance: owner.critChance,
            critMultiplier: owner.critMultiplier,
          });
        }
      }
      zone.pulseIndex += 1;
      zone.nextPulseTick = world.tick + Math.max(1, zone.intervalTicks);
    }
    zone.remainingTicks -= 1;
  }
}

/** All collision queries finish before damage, so simultaneous lethal hits count. */
export function flushHitAttempts(world: SimWorld): void {
  world.collectingHits = false;
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const hits = world.pendingHits
    .splice(0)
    .sort(
      (a, b) =>
        compare(a.sourceId, b.sourceId) ||
        compare(a.actionInstanceId, b.actionInstanceId) ||
        a.hitSequence - b.hitSequence ||
        compare(a.targetId, b.targetId),
    );
  for (const hit of hits) resolveHitAttempt(world, hit);

  // Only report an empty cast after the last projectile or pulse is gone.
  // A defended contact already has its own resolution.
  if (!world.events.some((e) => e.kind === 'ActionActivated' || e.kind === 'EntityDespawned'))
    return;
  for (const record of world.actionRecords.values()) {
    if (!record.awaitingContact) continue;
    let live = false;
    for (const entity of world.entities.values()) {
      if ((entity.projectile ?? entity.zone)?.actionInstanceId === record.instanceId) {
        live = true;
        break;
      }
    }
    if (live) continue;
    delete record.awaitingContact;
    world.telemetry.misses++;
    emit(world, {
      kind: 'AttackMissed',
      tick: world.tick,
      sourceId: record.sourceId,
      actionInstanceId: record.instanceId,
    });
  }
}
