import { clamp, type DamageType, type Tick, type EntityId } from '../contracts/core';
import type { StatusDefinitionV1 } from '../contracts/catalog';

export interface StatusInstance {
  readonly statusId: string;
  readonly stacks: number;
  readonly remainingTicks: Tick;
  readonly sourceId: EntityId;
  readonly appliedAtTick: Tick;
  readonly nextDotTick: Tick | null;
}

export interface StatusApplication {
  readonly stacks: number;
  readonly durationTicks: Tick;
}

/**
 * Bounded status stacking (COMBAT_SYSTEM §8.2).
 * One entry per (statusId, sourceId) pair; rules are catalog-defined.
 */
export function applyStatusInstance(
  existing: StatusInstance | undefined,
  def: StatusDefinitionV1,
  application: StatusApplication,
  tick: Tick,
  sourceId: EntityId,
): StatusInstance {
  const stacks = clamp(Math.round(application.stacks), 1, def.maxStacks);
  const duration = clamp(Math.round(application.durationTicks), 1, def.maxDurationTicks);
  const dotInterval = def.tickInterval ?? null;

  if (!existing) {
    return {
      statusId: def.id,
      stacks,
      remainingTicks: duration,
      sourceId,
      appliedAtTick: tick,
      nextDotTick: dotInterval ? tick + dotInterval : null,
    };
  }

  switch (def.applicationRule) {
    case 'addStacks': {
      const nextStacks = clamp(existing.stacks + stacks, 1, def.maxStacks);
      return {
        ...existing,
        stacks: nextStacks,
        remainingTicks: Math.max(existing.remainingTicks, duration),
        sourceId,
      };
    }
    case 'replaceIfStronger': {
      if (stacks < existing.stacks) return existing;
      return {
        ...existing,
        stacks,
        remainingTicks: Math.max(existing.remainingTicks, duration),
        sourceId,
      };
    }
    case 'independentInstances':
    case 'refreshDuration':
    default: {
      return {
        ...existing,
        stacks: Math.max(existing.stacks, stacks),
        remainingTicks: Math.max(existing.remainingTicks, duration),
        sourceId,
      };
    }
  }
}

export interface AggregatedStatusEffects {
  readonly movementMultiplier: number;
  readonly actionLocked: boolean;
  readonly incomingDamageMultiplier: number;
  readonly resistanceDelta: Partial<Record<DamageType, number>>;
  readonly heavyControl: boolean;
  readonly dotSources: readonly StatusInstance[];
}

export function aggregateStatuses(
  instances: readonly StatusInstance[],
  defs: Readonly<Record<string, StatusDefinitionV1>>,
): AggregatedStatusEffects {
  let movementMultiplier = 1;
  let incomingDamageMultiplier = 1;
  let actionLocked = false;
  let heavyControl = false;
  const resistanceDelta: Partial<Record<DamageType, number>> = {};
  const dotSources: StatusInstance[] = [];

  for (const instance of instances) {
    const def = defs[instance.statusId];
    if (!def) continue;
    const mods = def.modifiers;
    if (mods?.movementMultiplier !== undefined) {
      movementMultiplier = Math.min(movementMultiplier, clamp(mods.movementMultiplier, 0, 1));
    }
    if (mods?.actionLock) actionLocked = true;
    if (mods?.heavyControl) heavyControl = true;
    if (mods?.incomingDamageMultiplier !== undefined) {
      incomingDamageMultiplier *= clamp(mods.incomingDamageMultiplier, 1, 3);
    }
    if (mods?.resistanceDelta) {
      for (const [type, delta] of Object.entries(mods.resistanceDelta)) {
        if (typeof delta !== 'number') continue;
        const key = type as DamageType;
        resistanceDelta[key] = (resistanceDelta[key] ?? 0) + delta;
      }
    }
    if (def.dot) dotSources.push(instance);
  }

  return {
    movementMultiplier,
    actionLocked,
    incomingDamageMultiplier: clamp(incomingDamageMultiplier, 1, 5),
    resistanceDelta,
    heavyControl,
    dotSources,
  };
}

/** Boss control rules: cap cumulative exposure deltas at 30 percentage points. */
export const MAX_EXPOSURE_DELTA = 0.3;

export function clampedResistanceDelta(delta: number): number {
  return clamp(delta, -MAX_EXPOSURE_DELTA, MAX_EXPOSURE_DELTA);
}
