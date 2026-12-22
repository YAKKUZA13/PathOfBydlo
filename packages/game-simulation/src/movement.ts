import {
  KNIGHT_TECHNIQUES,
  ACTIVE_DEFENSE,
  approach,
  clampMoveIntent,
  DODGE_RULES,
  DT_SECONDS,
  MOVE_ACCELERATION,
  MOVE_DECELERATION,
  SPRINT_SPEED,
  stageRulesFor,
  WALK_SPEED,
  type ActionPhase,
  type Vec2,
} from '@arpg/game-domain';
import { resolveCircle } from '@arpg/game-domain';
import { moveWithCollision, clampToBounds } from './world';
import { summarizeStatuses } from './status';
import type { EntityState, SimWorld } from './state';
import { mobTuning, sortedEntities } from './state';

const DODGE_FAST_PHASE = DODGE_RULES.fastPhaseTicks;
const DODGE_DURATION = DODGE_RULES.durationTicks;
const DODGE_FAST_SHARE = 0.82;

function dodgeProgress(tickOffset: number, roll: boolean): number {
  if (tickOffset <= 0) return 0;
  if (roll) {
    // Push off, rotate while moving, then plant the feet during recovery.
    const progress = Math.min(1, tickOffset / (DODGE_DURATION - 5));
    return progress * progress * (3 - 2 * progress);
  }
  if (tickOffset <= DODGE_FAST_PHASE) {
    const u = tickOffset / DODGE_FAST_PHASE;
    return DODGE_FAST_SHARE * (1 - Math.pow(1 - u, 3));
  }
  const u = Math.min(1, (tickOffset - DODGE_FAST_PHASE) / (DODGE_DURATION - DODGE_FAST_PHASE));
  return DODGE_FAST_SHARE + (1 - DODGE_FAST_SHARE) * u;
}

export function baseSpeedOf(world: SimWorld, entity: EntityState): number {
  if (entity.kind === 'player')
    return (
      world.setup.build.moveSpeed *
      (entity.form?.kind === 'wolf' ? 1.25 : entity.form?.kind === 'bear' ? 0.85 : 1)
    );
  if (entity.kind === 'summon') return WALK_SPEED * 1.15;
  if (entity.kind === 'boss') {
    return WALK_SPEED * 0.68 * (world.dungeon.boss.speedMultiplier || 1);
  }
  if (entity.kind === 'mob') {
    const encounter = mobTuning(world, entity);
    const mob = world.catalog.mobs[entity.archetypeId];
    const roleFactor = mob?.role === 'ranged' ? 0.95 : 1.15;
    return WALK_SPEED * roleFactor * (encounter?.speedMultiplier ?? 1);
  }
  return 0;
}

function currentActionPhase(world: SimWorld, entity: EntityState): ActionPhase | null {
  if (!entity.action) return null;
  if (world.tick < entity.action.activeStartTick) return 'windup';
  if (world.tick < entity.action.activeEndTick) return 'active';
  return 'recovery';
}

export function updateMovement(world: SimWorld): void {
  const entities = sortedEntities(world);
  for (const entity of entities) {
    if (entity.dead || entity.removed) continue;
    if (entity.kind === 'projectile' || entity.kind === 'effect' || entity.kind === 'destructible')
      continue;
    updateEntityMovement(world, entity);
  }
  separateActors(world, entities);
  for (const entity of entities) {
    if (entity.dead || entity.removed) continue;
    if (entity.kind === 'projectile' || entity.kind === 'effect' || entity.kind === 'destructible')
      continue;
    updateFacing(entity, world.tick);
  }
}

function updateEntityMovement(world: SimWorld, entity: EntityState): void {
  if (entity.dodge) {
    updateDodge(world, entity);
    return;
  }
  if (entity.knockback) {
    const kb = entity.knockback;
    moveWithCollision(world, entity, kb.dir.x * kb.perTick, kb.dir.z * kb.perTick);
    kb.remainingTicks -= 1;
    if (kb.remainingTicks <= 0) entity.knockback = null;
    entity.locomotion = 'knockback';
    return;
  }

  const status = summarizeStatuses(world, entity);
  const locked = status.actionLocked;
  let direction: Vec2 = locked ? { x: 0, z: 0 } : clampMoveIntent(entity.moveIntent);
  if (entity.action) entity.sprint = false;

  let speed = baseSpeedOf(world, entity) * status.movementMultiplier;
  if (entity.sprint && !entity.guard) {
    speed = baseSpeedOf(world, entity) * (SPRINT_SPEED / WALK_SPEED) * status.movementMultiplier;
  }
  if (entity.guard) speed *= ACTIVE_DEFENSE.guardMoveMultiplier;
  const phase = currentActionPhase(world, entity);
  if (phase) speed *= stageRulesFor(entity.action!.skill, phase).moveMultiplier;
  if (locked) speed = 0;

  const targetVx = direction.x * speed;
  const targetVz = direction.z * speed;
  const accel = speed > 0 ? MOVE_ACCELERATION : MOVE_DECELERATION;
  entity.vx = approach(entity.vx, targetVx, accel * DT_SECONDS);
  entity.vz = approach(entity.vz, targetVz, accel * DT_SECONDS);
  // Bound voluntary movement, including residual velocity between decisions.
  // Never snap a displaced actor back through geometry after knockback.
  const post = entity.ai?.post;
  if (post) {
    const x = entity.x - post.center.x,
      z = entity.z - post.center.z;
    const nx = x + entity.vx * DT_SECONDS,
      nz = z + entity.vz * DT_SECONDS;
    const next = Math.hypot(nx, nz);
    const limit = Math.max(post.radius, Math.hypot(x, z));
    if (next > limit) {
      entity.vx = ((nx * limit) / next - x) / DT_SECONDS;
      entity.vz = ((nz * limit) / next - z) / DT_SECONDS;
    }
  }
  // The step follows manual aim. Keep it out of velocity so it cannot coast
  // into recovery or survive cancellation. Use the same swept collision as walking.
  const action = entity.action;
  if (
    !locked &&
    action?.skillId === 'knight.cleave' &&
    phase === 'windup' &&
    world.tick - action.startTick < KNIGHT_TECHNIQUES.stepTicks
  ) {
    const maxStep = KNIGHT_TECHNIQUES.cleaveStep / KNIGHT_TECHNIQUES.stepTicks;
    const aim = entity.aim;
    const distance =
      aim.kind === 'worldPoint'
        ? Math.hypot(aim.value.x - entity.x, aim.value.z - entity.z)
        : Infinity;
    const step =
      Math.min(maxStep, Math.max(0, distance - entity.radius)) * status.movementMultiplier;
    const dir = manualDirection(entity);
    moveWithCollision(world, entity, dir.x * step, dir.z * step);
  }
  const move = moveWithCollision(world, entity, entity.vx * DT_SECONDS, entity.vz * DT_SECONDS);
  if (move.blocked) {
    entity.vx *= 0.35;
    entity.vz *= 0.35;
  }

  const speedNow = Math.hypot(entity.vx, entity.vz);
  if (speedNow > 0.2) entity.locomotion = entity.sprint ? 'sprint' : 'walk';
  else entity.locomotion = 'idle';

  if (entity.kind === 'boss') {
    const clamped = clampArenaForBoss(world, entity);
    entity.x = clamped.x;
    entity.z = clamped.z;
  }
}

function updateDodge(world: SimWorld, entity: EntityState): void {
  const dodge = entity.dodge!;
  const offset = world.tick - dodge.startTick;
  if (offset >= DODGE_RULES.durationTicks) {
    entity.dodge = null;
    entity.vx = 0;
    entity.vz = 0;
    entity.locomotion = 'idle';
    return;
  }
  const roll = world.catalog.dodgeTravelProfile === 'roll';
  const before = dodgeProgress(offset, roll);
  const after = dodgeProgress(offset + 1, roll);
  const step = (after - before) * DODGE_RULES.distance;
  const move = moveWithCollision(world, entity, dodge.direction.x * step, dodge.direction.z * step);
  dodge.distanceTravelled += Math.hypot(move.movedX, move.movedZ);
  if (move.blocked) {
    entity.dodge = null;
    entity.vx = 0;
    entity.vz = 0;
    entity.locomotion = 'idle';
    return;
  }
  entity.locomotion = 'dodge';
  entity.guard = false;
}

export function separationEnabled(entity: EntityState): boolean {
  return (
    entity.kind === 'player' ||
    entity.kind === 'mob' ||
    entity.kind === 'boss' ||
    entity.kind === 'summon'
  );
}

export function separateActors(world: SimWorld, input: readonly EntityState[]): void {
  const actors = input.filter((e) => !e.dead && !e.removed && separationEnabled(e));
  for (let iteration = 0; iteration < 2; iteration++) {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i]!;
      for (let j = i + 1; j < actors.length; j++) {
        const b = actors[j]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq);
        const overlap = minDist - dist;
        const nx = dist > 1e-6 ? dx / dist : 1;
        const nz = dist > 1e-6 ? dz / dist : 0;
        const aIsPlayer = a.kind === 'player';
        const bIsPlayer = b.kind === 'player';
        const aShare = aIsPlayer ? 0 : bIsPlayer ? 1 : 0.5;
        const bShare = bIsPlayer ? 0 : aIsPlayer ? 1 : 0.5;
        a.x -= nx * overlap * aShare;
        a.z -= nz * overlap * aShare;
        b.x += nx * overlap * bShare;
        b.z += nz * overlap * bShare;
      }
    }
  }
  for (const actor of actors) {
    if (actor.kind === 'boss') continue;
    const resolved = resolveCircle(actor.x, actor.z, actor.radius, world.obstacles);
    const clamped = clampToBounds(world, resolved.x, resolved.z, actor.radius);
    actor.x = clamped.x;
    actor.z = clamped.z;
  }
}

function manualDirection(entity: EntityState): Vec2 {
  const aim =
    entity.aim.kind === 'worldPoint'
      ? { x: entity.aim.value.x - entity.x, z: entity.aim.value.z - entity.z }
      : entity.aim.value;
  const len = Math.hypot(aim.x, aim.z);
  return len > 1e-6 ? { x: aim.x / len, z: aim.z / len } : entity.facing;
}

function updateFacing(entity: EntityState, tick: number): void {
  if (entity.action) {
    entity.facing = entity.action.direction;
    return;
  }
  if (entity.guard || tick < entity.parryActiveUntilTick) {
    entity.facing = manualDirection(entity);
    return;
  }
  const moving = Math.hypot(entity.vx, entity.vz);
  if (moving > 0.4) {
    entity.facing = { x: entity.vx / moving, z: entity.vz / moving };
  }
}

function clampArenaForBoss(world: SimWorld, entity: EntityState): { x: number; z: number } {
  const dx = entity.x - world.arena.x;
  const dz = entity.z - world.arena.z;
  const dist = Math.hypot(dx, dz);
  const maxDist = Math.max(0.5, world.arena.radius - entity.radius);
  if (dist <= maxDist || dist < 1e-6) return { x: entity.x, z: entity.z };
  return {
    x: world.arena.x + (dx / dist) * maxDist,
    z: world.arena.z + (dz / dist) * maxDist,
  };
}

export function knockbackDirection(from: Vec2, to: Vec2): Vec2 {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return { x: 0, z: 0 };
  return { x: dx / len, z: dz / len };
}
