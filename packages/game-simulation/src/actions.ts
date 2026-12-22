import {
  KNIGHT_TECHNIQUES,
  ACTIVE_DEFENSE,
  computeActionTiming,
  DODGE_RULES,
  stageRulesFor,
  type ActionPhase,
  type SkillDefinitionV1,
  type Tick,
  type Vec2,
} from '@arpg/game-domain';
import {
  mobTuning,
  emit,
  isAlive,
  type ActiveActionState,
  type EntityState,
  type SimWorld,
} from './state';
import {
  bossDamageType,
  aimDirectionFor,
  cancelAction,
  getSkillFor,
  groundCastFailure,
  resolveAimPoint,
  spawnAttackForAction,
} from './combat';
import { summarizeStatuses } from './status';

export function actionPhaseOf(action: ActiveActionState, tick: Tick): ActionPhase {
  if (tick < action.activeStartTick) return 'windup';
  if (tick < action.activeEndTick) return 'active';
  return 'recovery';
}

export function isDodging(entity: EntityState): boolean {
  return entity.dodge !== null;
}

export function tryStartDodge(world: SimWorld, entity: EntityState, requestedDir: Vec2): boolean {
  if (!isAlive(entity)) return false;
  if (entity.dodge) return false;
  if (summarizeStatuses(world, entity).actionLocked) return false;
  if (entity.hitReactionUntil > world.tick) return false;
  if (entity.action) {
    const phase = actionPhaseOf(entity.action, world.tick);
    if (!stageRulesFor(entity.action.skill, phase).dodgeCancel) return false;
    cancelAction(world, entity, 'dodge');
    world.telemetry.skillCancelledByDodge += 1;
  }
  const moveLen = Math.hypot(requestedDir.x, requestedDir.z);
  const dir =
    moveLen > 1e-4
      ? { x: requestedDir.x / moveLen, z: requestedDir.z / moveLen }
      : Math.hypot(entity.moveIntent.x, entity.moveIntent.z) > 1e-4
        ? (() => {
            const l = Math.hypot(entity.moveIntent.x, entity.moveIntent.z);
            return { x: entity.moveIntent.x / l, z: entity.moveIntent.z / l };
          })()
        : entity.facing;

  const startTick = world.tick;
  entity.dodge = {
    startTick,
    direction: dir,
    startX: entity.x,
    startZ: entity.z,
    avoidStartTick: startTick + DODGE_RULES.avoidStartOffset,
    avoidEndTick: startTick + DODGE_RULES.avoidEndOffsetExclusive,
    endTick: startTick + DODGE_RULES.durationTicks,
    blocked: false,
    distanceTravelled: 0,
  };
  entity.guard = false;
  entity.parryActiveUntilTick = -1;
  entity.sprint = false;
  entity.vx = 0;
  entity.vz = 0;
  entity.locomotion = 'dodge';
  entity.facing = dir;
  emit(world, {
    kind: 'DodgeStarted',
    tick: startTick,
    actorId: entity.id,
    direction: dir,
    avoidStartTick: entity.dodge.avoidStartTick,
    avoidEndTick: entity.dodge.avoidEndTick,
  });
  return true;
}

export function tryStartParry(world: SimWorld, entity: EntityState): boolean {
  if (!isAlive(entity) || !entity.canParry) return false;
  if (entity.dodge) return false;
  if (world.tick < entity.parryReadyAtTick) return false;
  if (summarizeStatuses(world, entity).actionLocked) return false;
  if (entity.hitReactionUntil > world.tick) return false;
  if (entity.action) {
    const phase = actionPhaseOf(entity.action, world.tick);
    if (!stageRulesFor(entity.action.skill, phase).parryCancel) return false;
    cancelAction(world, entity, 'parry');
  }
  entity.parryActiveUntilTick = world.tick + ACTIVE_DEFENSE.parryActiveTicks;
  entity.parryRecoveryUntilTick = world.tick + ACTIVE_DEFENSE.parryRecoveryTicks;
  entity.parryReadyAtTick = world.tick + ACTIVE_DEFENSE.parryLockoutTicks;
  entity.guard = false;
  return true;
}

export function setGuard(world: SimWorld, entity: EntityState, enabled: boolean): boolean {
  if (!isAlive(entity) || !entity.canGuard) return false;
  if (enabled) {
    if (entity.dodge || world.tick < entity.parryActiveUntilTick) return false;
    if (entity.hitReactionUntil > world.tick || summarizeStatuses(world, entity).actionLocked)
      return false;
    if (entity.action) {
      const phase = actionPhaseOf(entity.action, world.tick);
      if (!stageRulesFor(entity.action.skill, phase).guardCancel) return false;
      cancelAction(world, entity, 'guard');
    }
    entity.guard = true;
    entity.sprint = false;
  } else {
    entity.guard = false;
  }
  return true;
}

export function setSprint(world: SimWorld, entity: EntityState, enabled: boolean): boolean {
  if (!isAlive(entity)) return false;
  if (enabled && entity.guard) return false;
  if (enabled && entity.action && entity.action.skill.movement.speedMultiplier <= 0.3) return false;
  entity.sprint = enabled;
  return true;
}

export function availableActionIds(world: SimWorld, entity: EntityState): readonly string[] {
  if (entity.kind === 'player') {
    return [
      world.setup.build.basicSkillId,
      ...world.setup.build.skills.map((s) => s.id),
      'witch.heal',
      'witch.dodge',
    ];
  }
  return entity.skillIds;
}

function resolveSkillForCommand(
  world: SimWorld,
  entity: EntityState,
  actionId: string,
): SkillDefinitionV1 | null {
  if (entity.kind === 'player') {
    const build = world.setup.build;
    if (actionId === 'basic' || actionId === build.basicSkillId)
      return entity.form
        ? (world.catalog.skills[`druid.basic_${entity.form.kind}`] ?? build.basicSkill)
        : build.basicSkill;
    if (actionId === 'dodge') return world.catalog.skills['witch.dodge'] ?? null;
    if (actionId === 'heal' || actionId === 'witch.heal')
      return world.catalog.skills['witch.heal'] ?? null;
    return build.skills.find((s) => s.id === actionId) ?? null;
  }
  const info = getSkillFor(world, entity, actionId);
  return info?.skill ?? null;
}

function rejected(diagnostic: { reason?: string } | undefined, reason: string): false {
  if (diagnostic) diagnostic.reason = reason;
  return false;
}

export function startAction(
  world: SimWorld,
  entity: EntityState,
  actionId: string,
  diagnostic?: { reason?: string },
  shardExit?: Vec2,
): boolean {
  if (!isAlive(entity)) return rejected(diagnostic, 'dead');
  if (entity.dodge) return rejected(diagnostic, 'dodging');
  const status = summarizeStatuses(world, entity);
  if (status.actionLocked) return rejected(diagnostic, 'status-lock');
  if (entity.hitReactionUntil > world.tick) return rejected(diagnostic, 'hit-reaction');
  let skill = resolveSkillForCommand(world, entity, actionId);
  // The opening is chosen against the first warning, never against a moving pool.
  if (skill?.id === 'bone-tyrant.skill.miasma' || skill?.id === 'bone-tyrant.skill.arc_slam')
    skill = { ...skill, movement: { ...skill.movement, allowRetarget: false } };
  if (skill?.id === 'bone-tyrant.skill.rupture' && skill.hit)
    skill = {
      ...skill,
      hit: { ...skill.hit, avoidance: 'groundHazard', blockable: false, parryable: false },
    };
  // Preserve the published skill and its recovery endpoint. This sector
  // locks on the first warning tick and resolves once at activation.
  if (entity.boss && skill?.id === 'frost-warden.skill.beam_sweep') {
    const { activeTicks, recoveryTicks, windupTicks } = skill.phases;
    skill = {
      ...skill,
      movement: { ...skill.movement, allowRetarget: false },
      phases: { windupTicks, activeTicks: 1, recoveryTicks: recoveryTicks + activeTicks - 1 },
      telegraph: skill.telegraph && {
        ...skill.telegraph,
        kind: 'sector',
        warningTicks: windupTicks,
      },
    };
  }
  // Leave time to walk a full disk plus the hero radius after seeing the follow-up.
  if (
    entity.boss?.shardSide &&
    skill?.id === 'chaos-construct.skill.void_burst' &&
    entity.boss.sequence[0] === 'chaos-construct.radial_shards'
  )
    skill = { ...skill, phases: { ...skill.phases, windupTicks: 70 } };
  if (!skill) return rejected(diagnostic, 'unknown-skill');
  if (
    entity.kind === 'player' &&
    (skill.cost.secondary ?? 0) > 0 &&
    skill.secondaryResource &&
    skill.secondaryResource !== world.setup.build.secondaryResource &&
    !world.setup.build.convertsResources
  )
    return rejected(diagnostic, 'resource-type');

  // A denied tonic must not replace a recovering attack.
  if (skill.native === 'heal') {
    if (world.ruleRuntime.healingCap === 0) return rejected(diagnostic, 'healing-disabled');
    if (entity.healCharges <= 0) return rejected(diagnostic, 'no-charges');
    if (entity.hp >= entity.maxHp) return rejected(diagnostic, 'full-health');
  }

  if (skill.native === 'dodge') {
    return tryStartDodge(world, entity, { x: 0, z: 0 });
  }

  if (entity.action) {
    const phase = actionPhaseOf(entity.action, world.tick);
    if (!stageRulesFor(entity.action.skill, phase).canStartOtherAction)
      return rejected(diagnostic, 'action-locked');
  }

  if (entity.guard && skill.native !== 'heal') return rejected(diagnostic, 'guard');
  if (
    world.tick < entity.parryActiveUntilTick ||
    (skill.slot === 'basic' && world.tick < entity.parryRecoveryUntilTick)
  )
    return rejected(diagnostic, 'parrying');
  if (world.tick < (entity.cooldowns.get(skill.id) ?? 0)) return rejected(diagnostic, 'cooldown');

  if (skill.targeting === 'worldPoint') {
    const reason = groundCastFailure(world, entity, resolveAimPoint(world, entity));
    if (reason) return rejected(diagnostic, reason);
  }
  const costMana = skill.cost.mana ?? 0;
  const costSecondary = skill.cost.secondary ?? 0;
  if (entity.mana < costMana || entity.secondary < costSecondary) {
    if (entity.kind === 'player') world.telemetry.manaStarvationTicks += 1;
    return rejected(diagnostic, 'insufficient-resource');
  }

  // Commit replacement only after every rejection path. Costs paid on start
  // remain spent on cancellation. Deferred costs are charged at activation.
  if (entity.action) cancelAction(world, entity, 'replaced');
  entity.actionSeq += 1;
  const attempt =
    entity.boss && world.telemetry.attemptsUsed ? `:retry${world.telemetry.attemptsUsed}` : '';
  const instanceId = `${entity.id}${attempt}:${entity.actionSeq}`;
  // Commands precede damage. A parry on tick T grants the next 30 input
  // ticks through T+30 inclusive. Only a committed Verdict spends it.
  const counter = skill.id === 'knight.verdict' && world.tick <= entity.parryCounterUntilTick;
  if (counter) entity.parryCounterUntilTick = -1;
  const timing = computeActionTiming(
    counter
      ? { ...skill, phases: { ...skill.phases, windupTicks: KNIGHT_TECHNIQUES.counterWindup } }
      : skill,
    world.tick,
  );
  const aimPoint =
    skill.targeting === 'self' ? { x: entity.x, z: entity.z } : resolveAimPoint(world, entity);
  const direction = aimDirectionFor(entity, shardExit ?? aimPoint);

  let committedMana = 0;
  let committedSecondary = 0;
  if (skill.costPolicy === 'onStart') {
    committedMana = costMana;
    committedSecondary = costSecondary;
    entity.mana = Math.max(0, entity.mana - costMana);
    entity.secondary = Math.max(0, entity.secondary - costSecondary);
  }

  const action: ActiveActionState = {
    instanceId,
    skill,
    skillId: skill.id,
    counter,
    startTick: timing.startTick,
    activeStartTick: timing.activeStartTick,
    activeEndTick: timing.activeEndTick,
    endTick: timing.endTick,
    aimPoint: isCasterCentered(skill) ? { x: entity.x, z: entity.z } : aimPoint,
    direction,
    shardExit,
    committedMana,
    committedSecondary,
    cooldownTicksOverride: null,
    costPolicy: skill.costPolicy,
    activated: false,
    effectsApplied: false,
    grantsApplied: new Set(),
    hitSequence: 0,
    comboTargets: new Set(),
    telegraphEmitted: false,
    telegraphEnded: false,
    cancelled: false,
  };
  entity.action = action;
  entity.sprint = false;
  if (entity.guard && skill.movement.speedMultiplier > 0.3) entity.guard = false;

  world.actionCounter += 1;
  world.actionRecords.set(instanceId, {
    instanceId,
    sourceId: entity.id,
    skillId: skill.id,
    damageMultiplier:
      (counter ? KNIGHT_TECHNIQUES.counterDamage : 1) *
      (getSkillFor(world, entity, skill.id)?.damageMultiplier ?? 1) *
      (entity.kind === 'player' ? 1 + Math.min(3, world.runBonuses.length) * 0.05 : 1),
    grantsApplied: new Set(),
    comboTargets: new Set(),
    sourceSnapshot: {
      ...entity,
      action: null,
      projectile: null,
      zone: null,
      statuses: [],
      cooldowns: new Map(),
    },
    increasedPct: entity.kind === 'player' ? world.setup.build.damagePct : 0,
  });
  if (entity.kind === 'player') {
    if (skill.slot === 'basic') world.telemetry.basicUsage += 1;
    else world.telemetry.skillUsage[skill.id] = (world.telemetry.skillUsage[skill.id] ?? 0) + 1;
  }

  emit(world, {
    kind: 'ActionStarted',
    tick: world.tick,
    actorId: entity.id,
    actionInstanceId: instanceId,
    actionId: skill.id,
  });

  if (skill.telegraph) {
    const telegraphStart = world.tick + (skill.telegraph.offsetTicks ?? 0);
    if (telegraphStart <= world.tick) emitTelegraph(world, entity, action);
  }

  if (world.actionRecords.size > 5000) {
    const oldest = world.actionRecords.keys().next().value;
    if (oldest) world.actionRecords.delete(oldest);
  }
  return true;
}

// Directional slams can face a target while their disk stays on the caster.
function isCasterCentered(skill: SkillDefinitionV1): boolean {
  return (
    skill.targeting === 'self' ||
    (skill.hit?.hitShape.kind === 'disk' && skill.telegraph?.followCaster === true)
  );
}

function emitTelegraph(world: SimWorld, entity: EntityState, action: ActiveActionState): void {
  const telegraph = action.skill.telegraph;
  if (!telegraph) return;
  const hit = action.skill.hit?.hitShape;
  const arc = hit?.kind === 'arcSector' ? hit : null;
  const area = hit?.kind === 'disk' || hit?.kind === 'groundZone';
  const followCaster = area
    ? isCasterCentered(action.skill)
    : Boolean(arc) || telegraph.followCaster;
  const center = followCaster ? { x: entity.x, z: entity.z } : action.aimPoint;
  action.telegraphEmitted = true;
  world.telegraphsActive.set(action.instanceId, {
    sourceId: entity.id,
    endTick: action.activeStartTick,
  });
  emit(world, {
    kind: 'TelegraphStarted',
    walkOut:
      entity.faction === 'enemy' &&
      (action.skill.hit?.avoidance === 'groundHazard' ||
        action.skill.hit?.avoidance === 'persistentArea' ||
        action.skill.hit?.avoidance === 'undodgeable'),
    tick: world.tick,
    sourceId: entity.id,
    actionInstanceId: action.instanceId,
    telegraphId: action.skill.visual.telegraphPresetId ?? `${action.skill.id}:telegraph`,
    followCaster,
    direction: action.direction,
    shape: arc ? 'sector' : area && telegraph.kind !== 'ring' ? 'circle' : telegraph.kind,
    center,
    radius: area ? hit.radius : (arc?.radius ?? telegraph.radius),
    angleDeg: arc?.angleDeg ?? telegraph.angleDeg ?? 360,
    endTick: action.activeStartTick,
    colorKey:
      (entity.kind === 'boss'
        ? bossDamageType(world, action.skillId)
        : entity.kind === 'mob'
          ? mobTuning(world, entity)?.damageType
          : null) ?? telegraph.colorKey,
  });
}

/** Advances every action one tick: telegraphs, activation, cooldown, recovery end. */
export function advanceActions(world: SimWorld): void {
  for (const entity of world.entities.values()) {
    if (entity.dead || entity.removed) continue;
    const action = entity.action;
    if (!action) continue;
    // Enemy aim locks on the last displayed windup tick. Self areas still follow
    // movement through contact. Manual aim can change on the activation tick.
    const tracking = entity.kind === 'player' || world.tick < action.activeStartTick;
    if (!action.activated && tracking && stageRulesFor(action.skill, 'windup').allowRetarget) {
      action.aimPoint = resolveAimPoint(world, entity);
      action.direction = aimDirectionFor(entity, action.aimPoint);
    }
    if (!action.activated && isCasterCentered(action.skill))
      action.aimPoint = { x: entity.x, z: entity.z };

    if (summarizeStatuses(world, entity).actionLocked) {
      cancelAction(world, entity, 'hardCC');
      continue;
    }

    const telegraph = action.skill.telegraph;
    if (telegraph && !action.telegraphEmitted) {
      const telegraphStart = action.startTick + (telegraph.offsetTicks ?? 0);
      if (world.tick >= telegraphStart) emitTelegraph(world, entity, action);
    }

    if (!action.activated && world.tick >= action.activeStartTick) {
      // Manual retargeting, movement or a closing gate can invalidate a paid cast.
      if (action.skill.targeting === 'worldPoint') {
        const reason = groundCastFailure(world, entity, action.aimPoint);
        if (reason) {
          entity.mana = Math.min(entity.maxMana, entity.mana + action.committedMana);
          entity.secondary = Math.min(
            entity.maxSecondary,
            entity.secondary + action.committedSecondary,
          );
          action.committedMana = action.committedSecondary = 0;
          cancelAction(world, entity, reason);
          continue;
        }
      }
      if (action.costPolicy === 'atActive') {
        const mana = action.skill.cost.mana ?? 0;
        const secondary = action.skill.cost.secondary ?? 0;
        if (entity.mana < mana || entity.secondary < secondary) {
          cancelAction(world, entity, 'resource');
          continue;
        }
        entity.mana = Math.max(0, entity.mana - mana);
        entity.secondary = Math.max(0, entity.secondary - secondary);
        action.committedMana = mana;
        action.committedSecondary = secondary;
      }
      // A same-tick dodge may cancel the tonic before its effect is applied.
      if (action.skill.native === 'heal') entity.healCharges -= 1;
      action.activated = true;
      // A cancelled windup neither teaches a move nor spends its cooldown.
      if (entity.boss) {
        const move = world.dungeon.boss.abilities.find((a) => a.skillId === action.skillId);
        if (move) {
          entity.boss.lastAbilityId = move.abilityId;
          entity.boss.sequence.push(move.abilityId);
          entity.boss.shown.add(move.abilityId);
          if (action.shardExit && entity.boss.phase === 3)
            entity.boss.shardSide = entity.boss.shardSide === -1 ? 1 : -1;
          if (
            entity.boss.widowSide &&
            entity.boss.phase === 3 &&
            move.abilityId === 'ember-widow.crush'
          )
            entity.boss.widowSide = entity.boss.widowSide === -1 ? 1 : -1;
        }
      }
      if (entity.ai?.post && world.setup.volleyGapTicks !== 0) world.lastVolleyTick = world.tick;
      entity.cooldowns.set(
        action.skillId,
        Math.max(world.tick, action.activeStartTick) +
          (action.cooldownTicksOverride ?? action.skill.cooldownTicks),
      );
      emit(world, {
        kind: 'ActionActivated',
        tick: world.tick,
        actorId: entity.id,
        actionInstanceId: action.instanceId,
      });
      if (action.telegraphEnded === false && action.skill.telegraph) {
        action.telegraphEnded = true;
        world.telegraphsActive.delete(action.instanceId);
        emit(world, {
          kind: 'TelegraphEnded',
          tick: world.tick,
          sourceId: entity.id,
          actionInstanceId: action.instanceId,
        });
      }
      spawnAttackForAction(world, entity, action);
    }

    if (world.tick >= action.endTick) {
      if (action.skill.telegraph && !action.telegraphEnded) {
        action.telegraphEnded = true;
        world.telegraphsActive.delete(action.instanceId);
        emit(world, {
          kind: 'TelegraphEnded',
          tick: world.tick,
          sourceId: entity.id,
          actionInstanceId: action.instanceId,
        });
      }
      entity.action = null;
    }
  }
}

export function tryUseHeal(
  world: SimWorld,
  entity: EntityState,
  diagnostic?: { reason?: string },
): boolean {
  if (entity.kind !== 'player') return false;
  return startAction(world, entity, 'witch.heal', diagnostic);
}

export function cooldownSecondsRemaining(
  world: SimWorld,
  entity: EntityState,
  skillId: string,
): number {
  const ready = entity.cooldowns.get(skillId) ?? 0;
  return Math.max(0, (ready - world.tick) / 60);
}
