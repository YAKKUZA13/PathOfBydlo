import {
  computeActionTiming,
  hasLineOfSight,
  sweepObstacleContact,
  type Vec2,
} from '@arpg/game-domain';
import { getBoss, getPlayer, isAlive, type EntityState, type SimWorld } from './state';
import { baseSpeedOf } from './movement';
import { summarizeStatuses } from './status';
import { MIASMA, SLAM, RUPTURE, tyrantPlacement } from './tyrant';
import { startAction } from './actions';
import { chooseSteeringDirection } from './world';
import {
  SHARD_HALF_GAP,
  cancelAction,
  getSkillFor,
  groundCastFailure,
  validTargets,
} from './combat';

const DECISION_JITTER = 3;
export const VOLLEY_GAP_TICKS = 45;

// Pending windups reserve their actual launch tick. Cancelled actions and
// dead actors automatically drop out; only released shots leave a timestamp.
function volleyAvailable(world: SimWorld, entity: EntityState, skillId: string) {
  const gap = world.setup.volleyGapTicks ?? VOLLEY_GAP_TICKS;
  if (!gap) return true;
  const info = getSkillFor(world, entity, skillId);
  if (!info) return false;
  const launch = computeActionTiming(info.skill, world.tick).activeStartTick;
  if (world.lastVolleyTick !== undefined && launch - world.lastVolleyTick < gap) return false;
  for (const other of world.entities.values()) {
    if (!other.ai?.post || !isAlive(other) || !other.action || other.action.activated) continue;
    if (Math.abs(other.action.activeStartTick - launch) < gap) return false;
  }
  return true;
}

function threatEscapeDirection(zones: readonly EntityState[], entity: EntityState): Vec2 | null {
  for (const threat of zones) {
    if (threat.faction === entity.faction) continue;
    const dx = entity.x - threat.x;
    const dz = entity.z - threat.z;
    const distance = Math.hypot(dx, dz);
    if (distance > threat.zone!.radius + entity.radius + 0.5) continue;
    if (distance < 1e-5) return { x: 1, z: 0 };
    return { x: dx / distance, z: dz / distance };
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
  const entities = [...world.entities.values()];
  const activeZones = entities.filter(
    (entity) => entity.zone?.danger && entity.zone.remainingTicks > 0,
  );
  for (const entity of entities.sort((a, b) => {
    // Resolve interrupted windups before giving a waiting shooter its turn.
    const pending = (e: EntityState) => Number(!!e.ai?.post && !!e.action && !e.action.activated);
    if (pending(a) !== pending(b)) return pending(b) - pending(a);
    const order =
      (a.ai?.post?.waitingSince ?? world.tick) - (b.ai?.post?.waitingSince ?? world.tick);
    return order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  })) {
    if (entity.dead || entity.removed) continue;
    if (entity.kind === 'mob') updateMobAi(world, entity, activeZones);
    else if (entity.kind === 'boss') updateBossAi(world, entity);
    else if (entity.kind === 'summon') updateSummonAi(world, entity);
  }
}

// Probe a full decision interval ahead. Try either side before giving
// ground towards the player. Never steer through a corner or past the group.
function rangedStep(world: SimWorld, entity: EntityState, desired: Vec2, speed = 1) {
  const ai = entity.ai!,
    post = ai.post!;
  const length = Math.hypot(desired.x, desired.z) || 1;
  const x = desired.x / length,
    z = desired.z / length;
  const b = world.bounds,
    r = entity.radius;
  for (const [dx, dz] of [
    [x, z],
    [-z * ai.strafeSign, x * ai.strafeSign],
    [z * ai.strafeSign, -x * ai.strafeSign],
    // When neither perpendicular fits a tight corner, step diagonally out.
    [(-x - z * ai.strafeSign) * Math.SQRT1_2, (-z + x * ai.strafeSign) * Math.SQRT1_2],
    [(-x + z * ai.strafeSign) * Math.SQRT1_2, (-z - x * ai.strafeSign) * Math.SQRT1_2],
  ] as const) {
    const point = { x: entity.x + dx * 1.15, z: entity.z + dz * 1.15 };
    if (
      point.x < b.minX + r ||
      point.x > b.maxX - r ||
      point.z < b.minZ + r ||
      point.z > b.maxZ - r
    )
      continue;
    if (Math.hypot(point.x - post.center.x, point.z - post.center.z) > post.radius) continue;
    if (world.obstacles.some((o) => o.blocksNav && sweepObstacleContact(entity, point, r, o)))
      continue;
    const dir = { x: dx * speed, z: dz * speed };
    entity.moveIntent = dir;
    ai.intent = { kind: 'move', dir, targetX: point.x, targetZ: point.z };
    return;
  }
  ai.intent = { kind: 'idle' };
  entity.moveIntent = { x: 0, z: 0 };
}

function returnToPost(world: SimWorld, entity: EntityState) {
  const ai = entity.ai!,
    post = ai.post!,
    home = post.home;
  delete post.retreatSince;
  if (Math.hypot(entity.x - home.x, entity.z - home.z) < 0.45) {
    ai.intent = { kind: 'idle' };
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  if (
    world.tick < ai.nextDecisionTick &&
    ai.intent.kind === 'move' &&
    ai.intent.targetX === home.x &&
    ai.intent.targetZ === home.z
  )
    return;
  ai.nextDecisionTick = world.tick + ai.decisionIntervalTicks;
  const clear = (point: Vec2) =>
    !world.obstacles.some(
      (o) => o.blocksNav && sweepObstacleContact(entity, point, entity.radius, o),
    );
  const point = clear(home) ? home : world.nav.pathBetween(entity, home).reverse().find(clear);
  const dir = point
    ? moveDirectionFor(world, entity, { x: point.x - entity.x, z: point.z - entity.z })
    : { x: 0, z: 0 };
  entity.moveIntent = dir;
  ai.intent = { kind: 'move', dir, targetX: home.x, targetZ: home.z };
}

function updateMobAi(
  world: SimWorld,
  entity: EntityState,
  activeZones: readonly EntityState[],
): void {
  if (!entity.ai) return;
  const ai = entity.ai;
  const mob = world.catalog.mobs[entity.archetypeId];
  if (!mob) return;
  const player = getPlayer(world);
  const distance = Math.hypot(player.x - entity.x, player.z - entity.z);

  const post = ai.post;
  const waiting = post?.waitingSince;
  // Revalidate queued shooters each tick. If they disengage, lose sight or
  // stop being ready they no longer own a place in the queue.
  if (post && waiting !== undefined) delete post.waitingSince;
  const seesPlayer = post ? hasLineOfSight(entity, player, world.obstacles) : undefined;
  if (post) {
    const disengaged =
      !isAlive(player) ||
      distance > mob.ai.disengageRadius ||
      (!world.dungeon.exploration && !ai.attackTargetId && distance > mob.ai.aggroRadius);
    if (disengaged || !seesPlayer) {
      if (entity.action && !entity.action.activated)
        cancelAction(world, entity, disengaged ? 'disengaged' : 'lost-sight');
      if (disengaged) ai.attackTargetId = null;
      returnToPost(world, entity);
      return;
    }
    if (!world.dungeon.exploration) ai.attackTargetId = player.id;
    if (entity.action && !entity.action.activated) {
      entity.moveIntent = { x: 0, z: 0 };
      return;
    }
    if (Math.hypot(entity.x - post.center.x, entity.z - post.center.z) > post.radius) {
      returnToPost(world, entity);
      return;
    }
  }
  if (!isAlive(player) || distance > mob.ai.disengageRadius) {
    ai.attackTargetId = null;
    ai.intent = { kind: 'idle' };
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  const exploration = world.dungeon.exploration;
  let visible: boolean | undefined;
  if (exploration) {
    visible = seesPlayer ?? hasLineOfSight(entity, player, world.obstacles);
    const noticeDistance = Math.min(exploration.noticeDistance, mob.ai.aggroRadius);
    const recentlyHit = world.tick - entity.lastDamageTick <= mob.ai.decisionIntervalTicks;
    if (visible && (distance <= noticeDistance || recentlyHit)) ai.attackTargetId = world.playerId;
    if (!visible || !ai.attackTargetId) {
      ai.intent = { kind: 'idle' };
      entity.moveIntent = { x: 0, z: 0 };
      return;
    }
  }
  const decisionDue = world.tick >= ai.nextDecisionTick;
  if (!decisionDue && waiting === undefined) return;
  if (decisionDue)
    ai.nextDecisionTick =
      world.tick + mob.ai.decisionIntervalTicks + world.rng.int(DECISION_JITTER);

  const escape = threatEscapeDirection(activeZones, entity);
  if (escape && mob.ai.enabledDecisions.includes('dodge')) {
    if (post) return rangedStep(world, entity, escape);
    const dir = moveDirectionFor(world, entity, escape);
    entity.moveIntent = dir;
    ai.intent = { kind: 'move', dir, targetX: entity.x + dir.x * 2, targetZ: entity.z + dir.z * 2 };
    entity.aim = { kind: 'direction', value: { x: player.x - entity.x, z: player.z - entity.z } };
    return;
  }

  const target = { x: player.x, z: player.z };
  setAimAt(entity, target);

  if (mob.role === 'melee') {
    if (distance > mob.ai.preferredRange.max + 0.6) {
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

  if (!post) return;
  const away = {
    x: (entity.x - target.x) / (distance || 1),
    z: (entity.z - target.z) / (distance || 1),
  };
  const close = distance < mob.ai.preferredRange.min - 0.4;
  if (close) post.retreatSince ??= world.tick;
  else delete post.retreatSince;
  if (distance > mob.ai.preferredRange.max + 0.8)
    return rangedStep(world, entity, { x: -away.x, z: -away.z });

  // After half a second of retreat, commit to the next available shot.
  const backedOff = post.retreatSince !== undefined && world.tick - post.retreatSince >= 30;
  const skillId = mob.skillIds[0];
  if (
    (!close || backedOff) &&
    skillId &&
    !entity.action &&
    world.tick >= (entity.cooldowns.get(skillId) ?? 0)
  ) {
    if (!volleyAvailable(world, entity, skillId)) {
      post.waitingSince = waiting ?? world.tick;
      if (!decisionDue) return;
    } else if (startAction(world, entity, skillId)) {
      delete post.retreatSince;
      ai.intent = { kind: 'attack', abilityId: skillId, skillId };
      ai.lastAttackTick = world.tick;
      entity.moveIntent = { x: 0, z: 0 };
      entity.vx = entity.vz = 0;
      return;
    }
  }
  if (close && !backedOff) return rangedStep(world, entity, away);
  return rangedStep(world, entity, { x: -away.z * ai.strafeSign, z: away.x * ai.strafeSign }, 0.6);
}

const SHARDS = 'chaos-construct.radial_shards';
const BURST = 'chaos-construct.void_burst';

// Pick a reachable point between the two edge shots. Keep a reaction and
// acceleration allowance, and try the opposite side before narrowing the turn.
function shardExitFor(
  world: SimWorld,
  boss: EntityState,
  player: EntityState,
  skillId: string,
): Vec2 | undefined {
  const skill = world.catalog.skills[skillId]!;
  const shape = skill.hit?.hitShape;
  if (shape?.kind !== 'projectileSphere') return;
  const reach =
    (baseSpeedOf(world, player) *
      summarizeStatuses(world, player).movementMultiplier *
      Math.max(0, skill.phases.windupTicks - 16)) /
    60;
  const dx = player.x - boss.x,
    dz = player.z - boss.z;
  const distance = Math.hypot(dx, dz);
  const radius = Math.max(
    distance,
    boss.radius + player.radius + 0.2,
    (player.radius + shape.radius + 0.15) / Math.sin(SHARD_HALF_GAP),
  );
  const heading = Math.atan2(dx, dz);
  const sign = boss.boss!.shardSide!;
  for (const degrees of [30, -30, 20, -20, 10, -10, 0]) {
    const angle = heading + (sign * degrees * Math.PI) / 180;
    const point = { x: boss.x + Math.sin(angle) * radius, z: boss.z + Math.cos(angle) * radius };
    if (Math.hypot(point.x - player.x, point.z - player.z) > reach) continue;
    if (
      world.obstacles.some(
        (o) => o.blocksNav && sweepObstacleContact(player, point, player.radius, o),
      )
    )
      continue;
    return point;
  }
  return undefined;
}

const BEAM = 'frost-warden.beam_sweep';
const FROST_FAN = 'frost-warden.aimed_volley';
const FAN = 'ember-widow.aimed_volley';
const CRUSH = 'ember-widow.crush';

// Start the response window only after recovery and the last lingering threat.
function finishSequence(world: SimWorld, entity: EntityState) {
  const boss = entity.boss!;
  entity.moveIntent = { x: 0, z: 0 };
  boss.finishing = true;
  for (const other of world.entities.values()) {
    if (
      other.zone?.ownerId === entity.id ||
      other.projectile?.ownerId === entity.id ||
      other.statuses.some(
        (s) => s.sourceId === entity.id && world.catalog.statuses[s.statusId]?.dot,
      )
    )
      return;
  }
  boss.finishing = false;
  const combo =
    boss.widowSide !== undefined && boss.sequence.includes(FAN) && boss.sequence.includes(CRUSH);
  boss.sequence.length = 0;
  boss.nextDecisionTick = world.tick + (combo ? 75 : 30);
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
  const widow = boss.widowSide;
  // Preserve the five displayed lanes through release, including the offset in phase three.
  if (!widow || entity.action?.skillId !== 'ember-widow.skill.aimed_volley')
    setAimAt(entity, { x: player.x, z: player.z });
  const distance = Math.hypot(player.x - entity.x, player.z - entity.z);

  if (entity.action) {
    entity.moveIntent = { x: 0, z: 0 };
    return;
  }
  if (widow && boss.sequence.includes(CRUSH)) return finishSequence(world, entity);
  if (boss.finishing || boss.sequence.length >= boss.phase) return finishSequence(world, entity);
  if (world.tick < boss.nextDecisionTick) return;
  boss.nextDecisionTick = world.tick + world.dungeon.boss.ai.decisionIntervalTicks;

  const tyrantTrio =
    entity.archetypeId === 'bone-tyrant' &&
    [MIASMA, SLAM, RUPTURE].every((id) =>
      world.dungeon.boss.abilities.some((a) => a.abilityId === id),
    );
  // The first release of each move must finish as a solo demonstration,
  // even when a burst of player damage has skipped the first phase.
  const frostPair =
    entity.archetypeId === 'frost-warden' &&
    [BEAM, FROST_FAN].every((id) => world.dungeon.boss.abilities.some((a) => a.abilityId === id));
  const introducing = frostPair && (!boss.shown.has(BEAM) || !boss.shown.has(FROST_FAN));
  const phaseKey = boss.phase === 1 ? 'phase1' : boss.phase === 2 ? 'phase2' : 'phase3';
  const weightTable = world.dungeon.boss.ai.phaseWeights[phaseKey];
  let miasmaCenter: Vec2 | undefined;
  let shardExit: Vec2 | undefined;
  const candidates: { abilityId: string; skillId: string; weight: number; cooldown: number }[] = [];
  for (const ability of world.dungeon.boss.abilities) {
    const readyAt = entity.cooldowns.get(ability.skillId) ?? 0;
    if (world.tick < readyAt) continue;
    if (distance < ability.entry.minRange - 0.5 || distance > ability.entry.maxRange + 1) continue;
    if (boss.sequence.includes(ability.abilityId)) continue;
    if (
      introducing &&
      boss.sequence.length &&
      (ability.abilityId === BEAM || ability.abilityId === FROST_FAN)
    )
      continue;
    if (ability.abilityId === MIASMA) {
      if (tyrantTrio && boss.sequence.length) continue;
      miasmaCenter = tyrantPlacement(world, entity, player)?.center;
      if (!miasmaCenter) continue;
    }
    if (ability.abilityId === BEAM) {
      const shape = world.catalog.skills[ability.skillId]?.hit?.hitShape;
      if (
        shape?.kind !== 'arcSector' ||
        distance > shape.radius + player.radius + 1e-9 ||
        !hasLineOfSight(entity, player, world.obstacles, { overLowCover: true })
      )
        continue;
    }
    if (boss.shardSide && ability.abilityId === SHARDS) {
      if (boss.sequence.length) continue;
      shardExit = shardExitFor(world, entity, player, ability.skillId);
      if (!shardExit) continue;
    }
    if (widow && boss.phase === 1 && ability.abilityId === CRUSH) continue;
    if (widow && boss.phase > 1) {
      // Reserve the collapse for the follow-up. A close-range slam stands alone.
      if (boss.sequence.length && (boss.sequence[0] !== FAN || ability.abilityId !== CRUSH))
        continue;
      if (!boss.sequence.length && ability.abilityId === CRUSH) continue;
    }
    if (
      world.catalog.skills[ability.skillId]?.targeting === 'worldPoint' &&
      groundCastFailure(world, entity, player)
    )
      continue;
    const weight = weightTable[ability.abilityId] ?? 0.1;
    candidates.push({
      abilityId: ability.abilityId,
      skillId: ability.skillId,
      weight,
      cooldown: ability.entry.baseCooldownTicks,
    });
  }
  if (candidates.length === 0) {
    if (boss.sequence.length) return finishSequence(world, entity);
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

  const unseen = candidates.filter((c) => !boss.shown.has(c.abilityId));
  const alternatives = candidates.filter((c) => c.abilityId !== boss.lastAbilityId);
  const pool =
    boss.phase === 1 && unseen.length ? unseen : alternatives.length ? alternatives : candidates;
  const totalWeight = pool.reduce((sum, c) => sum + c.weight, 0);
  let roll = world.rng.float() * totalWeight;
  let selected = pool[0]!;
  for (const candidate of pool) {
    roll -= candidate.weight;
    if (roll <= 0) {
      selected = candidate;
      break;
    }
  }
  if (tyrantTrio) {
    const pool = candidates.find((c) => c.abilityId === MIASMA);
    const slam = candidates.find((c) => c.abilityId === SLAM);
    const rupture = candidates.find((c) => c.abilityId === RUPTURE);
    if (pool && boss.phase >= 2) selected = pool;
    else if (boss.sequence[0] === MIASMA && boss.sequence.length === 1)
      selected = (boss.phase === 3 ? rupture : slam) ?? selected;
    else if (boss.phase === 1 && slam && !boss.shown.has(SLAM)) selected = slam;
  }
  if (selected.abilityId === MIASMA && miasmaCenter) setAimAt(entity, miasmaCenter);
  if (frostPair) {
    const beam = candidates.find((c) => c.abilityId === BEAM);
    const fan = candidates.find((c) => c.abilityId === FROST_FAN);
    if (introducing) {
      if (beam && !boss.shown.has(BEAM)) selected = beam;
      else if (fan && !boss.shown.has(FROST_FAN)) selected = fan;
    } else if (boss.phase >= 2) {
      if (beam && boss.sequence[0] === FROST_FAN) selected = beam;
      else if (fan && boss.sequence[0] === BEAM) selected = fan;
      else if (!boss.sequence.length && beam && fan) selected = boss.phase === 2 ? beam : fan;
    }
  }
  if (boss.shardSide) {
    const ring = candidates.find((c) => c.abilityId === SHARDS);
    const burst = candidates.find((c) => c.abilityId === BURST);
    if (!boss.sequence.length && ring) selected = ring;
    if (boss.sequence[0] === SHARDS && burst) selected = burst;
  }
  if (widow) {
    const fan = candidates.find((c) => c.abilityId === FAN);
    if (fan && (boss.phase > 1 || !boss.shown.has(FAN))) selected = fan;
    if (boss.phase === 3 && (selected.abilityId === FAN || selected.abilityId === CRUSH)) {
      const side = widow;
      const shift =
        side * (selected.abilityId === FAN ? distance * Math.tan((10 * Math.PI) / 180) : 1.25);
      const point = {
        x: player.x - ((player.z - entity.z) * shift) / distance,
        z: player.z + ((player.x - entity.x) * shift) / distance,
      };
      if (selected.abilityId === FAN || !groundCastFailure(world, entity, point))
        setAimAt(entity, point);
    }
  }
  const skillInfo = getSkillFor(world, entity, selected.skillId);
  if (!skillInfo) return;
  const haste = boss.phase >= 2 ? world.ruleRuntime.bossHastePct : 0;
  const cooldown = Math.max(30, Math.round(selected.cooldown * (1 - haste)));
  const started = startAction(
    world,
    entity,
    selected.skillId,
    undefined,
    selected.abilityId === SHARDS ? shardExit : undefined,
  );
  const startedAction = (
    entity as unknown as { action: import('./state').ActiveActionState | null }
  ).action;
  if (started && startedAction) {
    startedAction.cooldownTicksOverride = cooldown;
    if (introducing && (selected.abilityId === BEAM || selected.abilityId === FROST_FAN))
      boss.finishing = true;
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
    summon.targetId = null;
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
  // A mark can redirect a shot, never pull the wisp away from a nearby fight.
  const preferMarks = summon.summonId === 'summon.wisp' && world.setup.wispTargeting === 'marked';
  const marked = (e: EntityState, distance: number) =>
    preferMarks &&
    distance <= 6 &&
    e.statuses.some((s) => s.statusId === 'bloodMark' && s.stacks > 0) &&
    hasLineOfSight(entity, e, world.obstacles);
  const target = enemies.sort((a, b) => {
    const da = Math.hypot(a.x - entity.x, a.z - entity.z);
    const db = Math.hypot(b.x - entity.x, b.z - entity.z);
    return Number(marked(b, db)) - Number(marked(a, da)) || da - db;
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
