import { clamp, DAMAGE_TYPES, type DamageType } from '../contracts/core';
import type { DamageComponent, DamageScaling } from '../contracts/skills';
import {
  BOSS_STAGGER_DEFAULTS,
  ARMOR_CONSTANT,
  ARMOR_REDUCTION_CAP,
  CRIT_CHANCE_MAX,
  CRIT_CHANCE_MIN,
  CRIT_MULTIPLIER_MIN,
  MAX_DAMAGE_AMOUNT,
  MAX_DAMAGE_MULTIPLIER,
  RESISTANCE_CAP,
  RESISTANCE_FLOOR,
} from './tuning';

/**
 * Normative S1 damage pipeline (COMBAT_SYSTEM §7.3):
 *
 *   validate → dodge avoid (0) → parry (0) → block eligibility
 *   → per component: base × (1 + increased − reduced)
 *                          × product(more)
 *                          × critMultiplier
 *                          × mitigation (armor for physical, resistance otherwise)
 *   → sum components
 *   → block reduction (65% guard)
 *   → incoming multipliers (staggered / shocked)
 *   → energy shield → HP
 *
 * Components are never summed before their individual mitigation.
 * Every numeric output is clamped to a finite, non-negative value.
 */

export interface DamageTargetState {
  readonly armor: number;
  readonly resistances: Readonly<Record<DamageType, number>>;
  readonly energyShield: number;
  readonly hp: number;
}

export interface DamageInput {
  readonly components: readonly DamageComponent[];
  readonly scaling: DamageScaling;
  readonly target: DamageTargetState;
  readonly blockActive?: boolean;
  readonly blockReduction?: number;
  readonly parried?: boolean;
  readonly staggered?: boolean;
  readonly incomingMultiplier?: number;
  /** Deterministic roll in [0,1) supplied by the simulation RNG. */
  readonly critRoll: number;
}

export interface ComponentResult {
  readonly type: DamageType;
  readonly preMitigation: number;
  readonly afterMitigation: number;
  readonly resistance: number;
  readonly armorReduction: number;
}

export interface DamageOutput {
  readonly components: readonly ComponentResult[];
  readonly totalBeforeBlock: number;
  readonly totalAfterBlock: number;
  readonly damageToShield: number;
  readonly damageToHp: number;
  readonly blocked: boolean;
  readonly parried: boolean;
  readonly avoided: boolean;
  readonly critical: boolean;
}

export const EMPTY_SCALING: DamageScaling = Object.freeze({
  increasedPct: 0,
  reducedPct: 0,
  moreMultipliers: Object.freeze([]),
  critChance: 0,
  critMultiplier: 1.5,
  penetration: Object.freeze({}),
});

function safeAmount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(value, MAX_DAMAGE_AMOUNT);
}

export function effectiveResistance(raw: number, penetration: number): number {
  const p = Number.isFinite(penetration) ? penetration : 0;
  return clamp(raw - p, RESISTANCE_FLOOR, RESISTANCE_CAP);
}

export function armorReduction(armor: number, physicalHit: number): number {
  if (!Number.isFinite(armor) || armor <= 0) return 0;
  if (!Number.isFinite(physicalHit) || physicalHit <= 0) return 0;
  return clamp(armor / (armor + ARMOR_CONSTANT * physicalHit), 0, ARMOR_REDUCTION_CAP);
}

export function critChanceOf(scaling: DamageScaling): number {
  return clamp(scaling.critChance, CRIT_CHANCE_MIN, CRIT_CHANCE_MAX);
}

export function critMultiplierOf(scaling: DamageScaling): number {
  return Math.max(
    CRIT_MULTIPLIER_MIN,
    Number.isFinite(scaling.critMultiplier) ? scaling.critMultiplier : 1.5,
  );
}

export function computeDamage(input: DamageInput): DamageOutput {
  if (input.parried) {
    return {
      components: [],
      totalBeforeBlock: 0,
      totalAfterBlock: 0,
      damageToShield: 0,
      damageToHp: 0,
      blocked: false,
      parried: true,
      avoided: false,
      critical: false,
    };
  }

  const scaling = input.scaling;
  const increased = clamp(
    (Number.isFinite(scaling.increasedPct) ? scaling.increasedPct : 0) -
      (Number.isFinite(scaling.reducedPct) ? scaling.reducedPct : 0),
    -1,
    MAX_DAMAGE_MULTIPLIER,
  );
  const additive = Math.max(0, 1 + increased);

  let moreProduct = 1;
  for (const more of scaling.moreMultipliers) {
    if (!Number.isFinite(more) || more <= 0) continue;
    moreProduct *= more;
    if (moreProduct > MAX_DAMAGE_MULTIPLIER) {
      moreProduct = MAX_DAMAGE_MULTIPLIER;
      break;
    }
  }

  const crit = input.critRoll < critChanceOf(scaling);
  const critMultiplier = crit ? critMultiplierOf(scaling) : 1;

  const results: ComponentResult[] = [];
  let total = 0;
  for (const component of input.components) {
    const base = safeAmount(component.baseAmount);
    if (base <= 0) continue;

    const typeBonus = scaling.perTypeIncreasedPct?.[component.type] ?? 0;
    const additiveFactor = Math.max(
      0,
      1 + increased + (Number.isFinite(typeBonus) ? typeBonus : 0),
    );
    const preMitigation = safeAmount(base * additiveFactor * moreProduct * critMultiplier);

    const penetration = scaling.penetration?.[component.type] ?? 0;
    const rawResistance = input.target.resistances[component.type] ?? 0;
    const resistance = effectiveResistance(rawResistance, penetration);
    const armorRed =
      component.type === 'physical' ? armorReduction(input.target.armor, preMitigation) : 0;

    const mitigation = component.type === 'physical' ? 1 - armorRed : 1 - resistance;
    const afterMitigation = safeAmount(preMitigation * clamp(mitigation, 0, 100));

    total += afterMitigation;
    results.push({
      type: component.type,
      preMitigation,
      afterMitigation,
      resistance: component.type === 'physical' ? 0 : resistance,
      armorReduction: armorRed,
    });
  }

  total = safeAmount(total);

  const blocked = Boolean(input.blockActive) && total > 0;
  const blockReduction = clamp(
    Number.isFinite(input.blockReduction) ? (input.blockReduction as number) : 0,
    0,
    1,
  );
  const afterBlock = blocked ? safeAmount(total * (1 - blockReduction)) : total;

  let incomingMultiplier = Number.isFinite(input.incomingMultiplier)
    ? Math.max(0, Math.min(input.incomingMultiplier as number, 10))
    : 1;
  if (input.staggered) incomingMultiplier *= BOSS_STAGGER_DEFAULTS.damageTakenMultiplier;
  const finalTotal = safeAmount(afterBlock * incomingMultiplier);

  const shield = Math.max(
    0,
    Number.isFinite(input.target.energyShield) ? input.target.energyShield : 0,
  );
  const damageToShield = Math.min(shield, finalTotal);
  const damageToHp = Math.max(0, finalTotal - damageToShield);

  return {
    components: results,
    totalBeforeBlock: total,
    totalAfterBlock: finalTotal,
    damageToShield,
    damageToHp,
    blocked,
    parried: false,
    avoided: false,
    critical: crit,
  };
}

/** Aggregated damage type list used by events/UI. */
export function damageTypesOf(components: readonly DamageComponent[]): readonly DamageType[] {
  const seen = new Set<DamageType>();
  for (const c of components) {
    if ((DAMAGE_TYPES as readonly string[]).includes(c.type)) seen.add(c.type);
  }
  return [...seen];
}

export function totalBaseDamage(components: readonly DamageComponent[]): number {
  let sum = 0;
  for (const c of components) sum += safeAmount(c.baseAmount);
  return sum;
}
