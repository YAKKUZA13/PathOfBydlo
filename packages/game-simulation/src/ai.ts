import {
  hasLineOfSight,
  type MobDefinitionV1,
  type PerceptionSnapshot,
  type ThreatZone,
  type Vec2,
} from '@arpg/game-domain';
import { getBoss, getPlayer, isAlive, type EntityState, type SimWorld } from './state';
import { startAction } from './actions';
import { positionBlocked, chooseSteeringDirection } from './world';
import { getSkillFor, validTargets } from './combat';

const DECISION_JITTER = 3;

function buildPerception(world: SimWorld, entity: EntityState): PerceptionSnapshot {
  const player = getPlayer(world);
  const targetAlive = isAlive(player);
  const dx = player.x - entity.x;
  const dz = player.z - entity.z;
  const distance = Math.hypot(dx, dz);
  const threats: ThreatZone[] = [];
  for (const zoneEntity of world.entities.values()) {
    const zone = zoneEntity.zone;
    if (!zone || !zone.danger) continue;
    if (zoneEntity.faction === entity.faction) continue;
    if (zone.remainingTicks <= 0) continue;
    threats.push({
      id: zoneEntity.id,
      center: { x: zoneEntity.x, z: zoneEntity.z },
      radius: zone.radius,
      endTick: world.tick + zone.remainingTicks,
      avoidance: zone.avoidance,
    });
  }
  const cooldowns: Record<string, number> = {};
  for (const [skillId, ready] of entity.cooldowns) {
    cooldowns[skillId] = Math.max(0, ready - world.tick);
  }
  return {
    tick: world.tick,
    selfId: entity.id,
    selfPosition: { x: entity.x, z: entity.z },
    selfHpPct: entity.maxHp > 0 ? entity.hp / entity.maxHp : 0,
    targetId: targetAlive ? player.id : null,
    targetPosition: targetAlive ? { x: player.x, z: player.z } : null,
    distanceToTarget: targetAlive ? distance : Infinity,
    hasLineOfSight: targetAlive
      ? hasLineOfSight({ x: entity.x, z: entity.z }, { x: player.x, z: player.z }, world.obstacles)
      : false,
    threats,
    cooldowns,
    lastDamageTick: entity.lastDamageTick,
    allyCount: [...world.entities.values()].filter(
      (e) => e.kind === 'mob' && !e.dead && e.faction === entity.faction,
    ).length,
    arena:
      entity.kind === 'boss'
        ? { center: { x: world.arena.x, z: world.arena.z }, radius: world.arena.radius }
        : null,
  };
}

function threatEscapeDirection(perception: PerceptionSnapshot, entity: EntityState): Vec2 | null {
  for (const threat of perception.threats) {
    const dist = Math.hypot(entity.x - threat.center.x, entity.z - threat.center.z);
    if (dist > threat.radius + entity.radius + 0.5) continue;
    const dx = entity.x - threat.center.x;
    const dz = entity.z - threat.center.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return { x: 1, z: 0 };
    return { x: dx / len, z: dz / len };
  }
  return null;
}

function setAimAt(entity: EntityState, target: Vec2): void {
  const dx = target.x - entity.x;
  const dz = target.z - entity.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return;
  entity.aim = { kind: 'worldPoint', value: { x: target.x, z: target.z } };
}

function moveDirectionFor(world: SimWorld, entity: EntityState, desired: Vec2): Vec2 {
  return chooseSteeringDirection(world, entity.x, entity.z, entity.radius, desired);
}

export function updateAi(world: SimWorld): void {
  for (const entity of [...world.entities.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (entity.dead || entity.removed) continue;
    if (entity.kind === 'mob') updateMobAi(world, entity);
    else if (entity.kind === 'boss') updateBossAi(world, entity);
    else if (entity.kind === 'summon') updateSummonAi(world, entity);
  }
}

function updateMobAi(world: SimWorld, entity: EntityState): void {
  if (!entity.ai) return;
  const ai = entity.ai;
  const perception = buildPerception(world, entity);
  const mob = world.catalog.mobs[entity.archetypeId];
  if (!mob) return;

  if (!perception.targetPosition || perception.distanceToTarget > mob.ai.disengageRadius) {
    ai.attackTargetId = null;
    ai.intent = { kind: 'idle' };
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  const exploration = world.dungeon.exploration;
  if (exploration) {
    const noticeDistance = Math.min(exploration.noticeDistance, mob.ai.aggroRadius);
    const recentlyHit = world.tick - perception.lastDamageTick <= mob.ai.decisionIntervalTicks;
    if (perception.hasLineOfSight && (perception.distanceToTarget <= noticeDistance || recentlyHit))
      ai.attackTargetId = world.playerId;
    if (!perception.hasLineOfSight || !ai.attackTargetId) {
      ai.intent = { kind: 'idle' };
      entity.moveIntent = { x: 0, z: 0 };
      return;
    }
  }
  if (world.tick < ai.nextDecisionTick) return;
  ai.nextDecisionTick = world.tick + mob.ai.decisionIntervalTicks + world.rng.int(DECISION_JITTER);

  const player = getPlayer(world);
  const escape = threatEscapeDirection(perception, entity);
  if (escape && mob.ai.enabledDecisions.includes('dodge')) {
    const dir = moveDirectionFor(world, entity, escape);
    entity.moveIntent = dir;
    ai.intent = { kind: 'move', dir, targetX: entity.x + dir.x * 2, targetZ: entity.z + dir.z * 2 };
    entity.aim = { kind: 'direction', value: { x: player.x - entity.x, z: player.z - entity.z } };
    return;
  }

  const target = { x: player.x, z: player.z };
  setAimAt(entity, target);

  if (mob.role === 'melee') {
    if (perception.distanceToTarget > mob.ai.preferredRange.max + 0.6) {
      let desired = { x: target.x - entity.x, z: target.z - entity.z };
      const len = Math.hypot(desired.x, desired.z) || 1;
      desired = { x: desired.x / len, z: desired.z / len };
      if (
        player.guard &&
        mob.ai.enabledDecisions.includes('flank') &&
        ai.flankUntilTick < world.tick &&
        entity.action === null
      ) {
        ai.flankUntilTick = world.tick + 150;
        const side = ai.strafeSign;
        desired = {
          x: desired.x * 0.5 - desired.z * 0.5 * side,
          z: desired.z * 0.5 + desired.x * 0.5 * side,
        };
        const l = Math.hypot(desired.x, desired.z) || 1;
        desired = { x: desired.x / l, z: desired.z / l };
      }
      const dir = moveDirectionFor(world, entity, desired);
      entity.moveIntent = dir;
      ai.intent = { kind: 'move', dir, targetX: target.x, targetZ: target.z };
      return;
    }
    entity.moveIntent = { x: 0, z: 0 };
    const skillId = mob.skillIds[0];
    if (skillId && !entity.action && world.tick >= (entity.cooldowns.get(skillId) ?? 0)) {
      ai.intent = { kind: 'attack', abilityId: skillId, skillId };
      startAction(world, entity, skillId);
    } else {
      ai.intent = { kind: 'idle' };
    }
    return;
  }

  // Ranged kiter.
  const desiredRange = (mob.ai.preferredRange.min + mob.ai.preferredRange.max) / 2;
  const dx = entity.x - target.x;
  const dz = entity.z - target.z;
  const awayLen = Math.hypot(dx, dz) || 1;
  const away = { x: dx / awayLen, z: dz / awayLen };
  if (perception.distanceToTarget < mob.ai.preferredRange.min - 0.4) {
    const dir = moveDirectionFor(world, entity, away);
    entity.moveIntent = dir;
    ai.intent = { kind: 'move', dir, targetX: target.x, targetZ: target.z };
    return;
  }
  if (perception.distanceToTarget > mob.ai.preferredRange.max + 0.8) {
    const toward = { x: -away.x, z: -away.z };
    const dir = moveDirectionFor(world, entity, toward);
    entity.moveIntent = dir;
    ai.intent = { kind: 'move', dir, targetX: target.x, targetZ: target.z };
    return;
  }
  const skillId = mob.skillIds[0];
  if (
    skillId &&
    !entity.action &&
    perception.hasLineOfSight &&
    world.tick >= (entity.cooldowns.get(skillId) ?? 0) &&
    Math.abs(perception.distanceToTarget - desiredRange) < 5
  ) {
    ai.intent = { kind: 'attack', abilityId: skillId, skillId };
    startAction(world, entity, skillId);
    return;
  }
  // Strafe while the projectile cooldown recovers.
  const strafe = { x: -away.z * ai.strafeSign, z: away.x * ai.strafeSign };
  const dir = moveDirectionFor(world, entity, strafe);
  entity.moveIntent = { x: dir.x * 0.6, z: dir.z * 0.6 };
  ai.intent = { kind: 'move', dir, targetX: entity.x + dir.x, targetZ: entity.z + dir.z };
}

function updateBossAi(world: SimWorld, entity: EntityState): void {
  if (!entity.boss) return;
  const boss = entity.boss;
  if (world.tick < boss.staggerUntilTick) {
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  const player = getPlayer(world);
  if (!isAlive(player)) {
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  setAimAt(entity, { x: player.x, z: player.z });
  const distance = Math.hypot(player.x - entity.x, player.z - entity.z);

  if (entity.action) {
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  if (world.tick < boss.nextDecisionTick) return;
  boss.nextDecisionTick = world.tick + world.dungeon.boss.ai.decisionIntervalTicks;

  const phaseKey = boss.phase === 1 ? 'phase1' : boss.phase === 2 ? 'phase2' : 'phase3';
  const weightTable = world.dungeon.boss.ai.phaseWeights[phaseKey];
  const candidates: { abilityId: string; skillId: string; weight: number; cooldown: number }[] = [];
  for (const ability of world.dungeon.boss.abilities) {
    const readyAt = entity.cooldowns.get(ability.skillId) ?? 0;
    if (world.tick < readyAt) continue;
    if (distance < ability.entry.minRange - 0.5 || distance > ability.entry.maxRange + 1) continue;
    if (ability.abilityId === boss.lastAbilityId) continue;
    const weight = weightTable[ability.abilityId] ?? 0.1;
    candidates.push({
      abilityId: ability.abilityId,
      skillId: ability.skillId,
      weight,
      cooldown: ability.entry.baseCooldownTicks,
    });
  }
  if (candidates.length === 0) {
    const toward =
      distance > 3
        ? { x: player.x - entity.x, z: player.z - entity.z }
        : { x: entity.x - player.x, z: entity.z - player.z };
    const len = Math.hypot(toward.x, toward.z) || 1;
    const dir = moveDirectionFor(world, entity, { x: toward.x / len, z: toward.z / len });
    entity.moveIntent = {
      x: dir.x * (distance > 3 ? 1 : 0.6),
      z: dir.z * (distance > 3 ? 1 : 0.6),
    };
    boss.nextDecisionTick = world.tick + 8;
    return;
  }

  const totalWeight = candidates.reduce((sum, c) => sum + c.weight, 0);
  let roll = world.rng.float() * totalWeight;
  let selected = candidates[0]!;
  for (const candidate of candidates) {
    roll -= candidate.weight;
    if (roll <= 0) {
      selected = candidate;
      break;
    }
  }
  const skillInfo = getSkillFor(world, entity, selected.skillId);
  if (!skillInfo) return;
  const haste = boss.phase >= 2 ? world.ruleRuntime.bossHastePct : 0;
  const cooldown = Math.max(30, Math.round(selected.cooldown * (1 - haste)));
  const started = startAction(world, entity, selected.skillId);
  const startedAction = (
    entity as unknown as { action: import('./state').ActiveActionState | null }
  ).action;
  if (started && startedAction) {
    startedAction.cooldownTicksOverride = cooldown;
    boss.lastAbilityId = selected.abilityId;
    entity.cooldowns.set(selected.skillId, world.tick + cooldown);
  }
  entity.moveIntent = { x: 0, z: 0 };
}

function updateSummonAi(world: SimWorld, entity: EntityState): void {
  const summon = entity.summon;
  if (!summon) return;
  summon.remainingTicks -= 1;
  if (summon.remainingTicks <= 0) {
    entity.hp = 0;
    entity.dead = true;
    world.pendingDeaths.add(entity.id);
    return;
  }
  const owner = world.entities.get(summon.ownerId);
  if (!owner || !isAlive(owner)) {
    entity.hp = 0;
    entity.dead = true;
    world.pendingDeaths.add(entity.id);
    return;
  }
  const enemies = validTargets(world, entity);
  if (enemies.length === 0) {
    // Follow the owner at a short distance.
    const dx = owner.x - entity.x;
    const dz = owner.z - entity.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 2) {
      entity.moveIntent = { x: dx / dist, z: dz / dist };
    } else {
      entity.moveIntent = { x: 0, z: 0 };
    }
    return;
  }
  const target = enemies.sort((a, b) => {
    const da = Math.hypot(a.x - entity.x, a.z - entity.z);
    const db = Math.hypot(b.x - entity.x, b.z - entity.z);
    return da - db;
  })[0]!;
  summon.targetId = target.id;
  entity.aim = { kind: 'worldPoint', value: { x: target.x, z: target.z } };
  const dist = Math.hypot(target.x - entity.x, target.z - entity.z);
  if (dist > 6) {
    entity.moveIntent = { x: (target.x - entity.x) / dist, z: (target.z - entity.z) / dist };
    return;
  }
  entity.moveIntent = { x: 0, z: 0 };
  if (!entity.action && world.tick >= summon.attackReadyAtTick) {
    const def = world.catalog.summons[summon.summonId];
    if (startAction(world, entity, summon.skillId)) {
      summon.attackReadyAtTick = world.tick + (def?.attackCooldownTicks ?? 45);
    }
  }
}
