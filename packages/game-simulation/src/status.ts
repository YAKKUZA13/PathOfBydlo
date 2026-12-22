import {
  aggregateStatuses,
  applyStatusInstance,
  clamp,
  computeDamage,
  EMPTY_SCALING,
  MANA_REGEN_PER_TICK,
  ENERGY_SHIELD_REGEN_DELAY_TICKS,
  ENERGY_SHIELD_REGEN_FRACTION_PER_TICK,
  type DamageComponent,
  type DamageType,
  type DamageTargetState,
  type StatusDefinitionV1,
  type StatusInstance,
} from '@arpg/game-domain';
import type { EntityState, SimWorld } from './state';
import { emit, isAlive } from './state';

export interface StatusEffectSummary {
  movementMultiplier: number;
  actionLocked: boolean;
  incomingDamageMultiplier: number;
  resistanceDelta: Partial<Record<DamageType, number>>;
  heavyControl: boolean;
  dotSources: readonly StatusInstance[];
}

export function summarizeStatuses(world: SimWorld, entity: EntityState): StatusEffectSummary {
  return aggregateStatuses(entity.statuses, world.catalog.statuses);
}

export function effectiveResistances(
  world: SimWorld,
  entity: EntityState,
): Record<DamageType, number> {
  const summary = summarizeStatuses(world, entity);
  const out = { ...entity.resistances };
  for (const [type, delta] of Object.entries(summary.resistanceDelta)) {
    if (typeof delta !== 'number') continue;
    const key = type as DamageType;
    out[key] = clamp(out[key] + clamp(delta, -0.3, 0.3), -0.5, 0.75);
  }
  return out;
}

const dotKey = (instance: StatusInstance) => instance.statusId + ':' + instance.sourceId;

export function applyStatusEffect(
  world: SimWorld,
  source: EntityState | null,
  target: EntityState,
  effect: { statusId: string; stacks: number; durationTicks: number; chance?: number },
  skillId?: string,
): boolean {
  if (!isAlive(target)) return false;
  const def = world.catalog.statuses[effect.statusId];
  if (!def) return false;
  if (target.kind === 'boss' && !def.canApplyToBoss) return false;
  if (world.tick < (target.statusImmunities?.get(def.id) ?? 0)) return false;
  if (effect.chance !== undefined && !world.rng.chance(effect.chance)) return false;

  const sourceId = source?.id ?? 'system';
  const existing = target.statuses.find(
    (s) =>
      s.statusId === def.id &&
      (def.applicationRule !== 'independentInstances' || s.sourceId === sourceId),
  );
  const summary = summarizeStatuses(world, target);
  let duration = effect.durationTicks;
  if (target.kind === 'boss' && def.modifiers?.heavyControl) {
    duration = Math.min(duration, 30);
  }
  if (def.id === 'frozen' && target.kind === 'boss') return false;
  const instance = applyStatusInstance(
    existing,
    def,
    { stacks: effect.stacks, durationTicks: duration },
    world.tick,
    sourceId,
  );
  if (target.kind === 'player' && def.dot && instance !== existing) {
    const key = dotKey(instance);
    if (existing) world.playerDotOrigins?.delete(dotKey(existing));
    const hit = skillId && world.catalog.skills[skillId]?.hit;
    if (source && skillId && hit)
      (world.playerDotOrigins ??= new Map()).set(key, {
        archetypeId: source.archetypeId,
        skillId,
        statusId: def.id,
        avoidance: hit.avoidance,
      });
  }
  if (existing) {
    const index = target.statuses.indexOf(existing);
    target.statuses[index] = instance;
  } else {
    target.statuses.push(instance);
  }
  emit(world, {
    kind: 'StatusApplied',
    ...(skillId === 'ranger.pinning_arrow' && { skillId }),
    tick: world.tick,
    targetId: target.id,
    statusId: def.id,
    stacks: instance.stacks,
    sourceId,
  });
  void summary;
  return true;
}

export function tickStatuses(world: SimWorld): void {
  for (const entity of world.entities.values()) {
    if (entity.removed || entity.dead) continue;
    if (entity.statuses.length === 0) continue;

    const next: StatusInstance[] = [];
    for (const instance of entity.statuses) {
      if (instance.remainingTicks <= 0) continue;
      const def = world.catalog.statuses[instance.statusId];
      if (!def) continue;

      if (def.dot && instance.nextDotTick !== null && world.tick >= instance.nextDotTick) {
        applyDot(world, entity, def, instance);
        const interval = Math.max(1, def.tickInterval ?? 30);
        next.push({ ...instance, nextDotTick: world.tick + interval });
      } else {
        next.push(instance);
      }
    }
    entity.statuses = next;
  }
}

/** Expire before intents/actions, preserving [appliedTick, appliedTick+duration). */
export function expireStatuses(world: SimWorld): void {
  for (const entity of world.entities.values()) {
    if (entity.form && entity.form.untilTick <= world.tick) {
      entity.form = undefined;
      emit(world, {
        kind: 'FormChanged',
        actorId: entity.id,
        tick: world.tick,
        form: null,
        center: { x: entity.x, z: entity.z },
      });
    }
    entity.statuses = entity.statuses.flatMap((instance) => {
      const remainingTicks =
        instance.remainingTicks - (instance.appliedAtTick < world.tick ? 1 : 0);
      if (remainingTicks > 0) return [{ ...instance, remainingTicks }];
      if (entity.kind === 'player') world.playerDotOrigins?.delete(dotKey(instance));
      const immunity = world.catalog.statuses[instance.statusId]?.immunityAfterRemoveTicks ?? 0;
      if (immunity)
        (entity.statusImmunities ??= new Map()).set(instance.statusId, world.tick + immunity);
      return [];
    });
    for (const [id, until] of entity.statusImmunities ?? [])
      if (until <= world.tick) entity.statusImmunities!.delete(id);
    if (entity.kind === 'player' && isAlive(entity)) {
      entity.mana = Math.min(entity.maxMana, entity.mana + MANA_REGEN_PER_TICK);
      if (world.tick - entity.lastDamageTick >= ENERGY_SHIELD_REGEN_DELAY_TICKS) {
        entity.energyShield = Math.min(
          entity.energyShieldMax,
          entity.energyShield + entity.energyShieldMax * ENERGY_SHIELD_REGEN_FRACTION_PER_TICK,
        );
      }
    }
  }
}

function applyDot(
  world: SimWorld,
  target: EntityState,
  def: StatusDefinitionV1,
  instance: StatusInstance,
): void {
  if (!def.dot) return;
  const components: DamageComponent[] = [
    { type: def.dot.type, baseAmount: def.dot.damagePerStack * instance.stacks, tags: [] },
  ];
  const targetState: DamageTargetState = {
    armor: 0,
    resistances: effectiveResistances(world, target),
    energyShield: target.energyShield,
    hp: target.hp,
  };
  const output = computeDamage({
    components,
    scaling: EMPTY_SCALING,
    target: targetState,
    incomingMultiplier: target.form?.kind === 'bear' ? 0.7 : 1,
    critRoll: 1,
  });
  const lethal = !target.dead && output.damageToHp >= target.hp;
  applyDamageToPools(
    world,
    target,
    output.damageToShield,
    output.damageToHp,
    `dot:${instance.sourceId}:${def.id}`,
  );
  if (target.kind === 'player') {
    if (lethal) world.defeatSource = world.playerDotOrigins?.get(dotKey(instance));
    world.telemetry.damageTakenByType[def.dot.type] += output.totalAfterBlock;
    world.telemetry.damageTakenBySource[instance.sourceId] =
      (world.telemetry.damageTakenBySource[instance.sourceId] ?? 0) + output.totalAfterBlock;
  }
  emit(world, {
    kind: 'DamageDealt',
    tick: world.tick,
    sourceId: instance.sourceId,
    targetId: target.id,
    actionInstanceId: `dot:${def.id}`,
    amount: output.totalAfterBlock,
    toShield: output.damageToShield,
    ...(output.damageToShield > 0 && target.energyShield === 0 && { shieldBroken: true as const }),
    toHp: output.damageToHp,
    critical: false,
    damageTypes: [def.dot.type],
  });
}

export function applyDamageToPools(
  world: SimWorld,
  target: EntityState,
  toShield: number,
  toHp: number,
  source: string,
): void {
  const shieldDamage = Math.min(target.energyShield, Math.max(0, toShield));
  target.energyShield = Math.max(0, target.energyShield - shieldDamage);
  if (
    shieldDamage > 0 &&
    target.energyShield === 0 &&
    target.archetypeId === 'frost-warden' &&
    target.boss
  )
    target.boss.shieldBreakTick = world.tick;
  const hpDamage = Math.min(target.hp, Math.max(0, toHp));
  target.hp = Math.max(0, target.hp - hpDamage);
  target.lastDamageTick = world.tick;
  target.lastDamageSource = source;
  if (target.hp <= 0) {
    target.hp = 0;
    target.dead = true;
    world.pendingDeaths.add(target.id);
  }
}
