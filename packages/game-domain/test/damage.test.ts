import { describe, expect, it } from 'vitest';
import {
  computeDamage,
  effectiveResistance,
  armorReduction,
  emptyResistances,
  EMPTY_SCALING,
  type DamageScaling,
  type DamageTargetState,
} from '../src/index';

function target(overrides: Partial<DamageTargetState> = {}): DamageTargetState {
  return {
    armor: 0,
    resistances: emptyResistances(0),
    energyShield: 0,
    hp: 100,
    ...overrides,
  };
}

function scaling(overrides: Partial<DamageScaling> = {}): DamageScaling {
  return { ...EMPTY_SCALING, ...overrides };
}

/** COMBAT_SYSTEM §18.1 — Headless basic math table. */
describe('damage pipeline §18.1', () => {
  it('physical armor: base100, +20% increased, 1.5x more, armor 450 => 144 before block', () => {
    const result = computeDamage({
      components: [{ type: 'physical', baseAmount: 100, tags: [] }],
      scaling: scaling({ increasedPct: 0.2, moreMultipliers: [1.5] }),
      target: target({ armor: 450 }),
      critRoll: 0.99,
    });
    expect(result.totalBeforeBlock).toBeCloseTo(144, 6);
    expect(result.damageToHp).toBeCloseTo(144, 6);
    expect(result.components[0]!.armorReduction).toBeCloseTo(0.2, 10);
  });

  it('block physical: previous hit with frontal guard 65% => 50.4', () => {
    const result = computeDamage({
      components: [{ type: 'physical', baseAmount: 100, tags: [] }],
      scaling: scaling({ increasedPct: 0.2, moreMultipliers: [1.5] }),
      target: target({ armor: 450 }),
      blockActive: true,
      blockReduction: 0.65,
      critRoll: 0.99,
    });
    expect(result.blocked).toBe(true);
    expect(result.totalAfterBlock).toBeCloseTo(50.4, 6);
    expect(result.damageToHp).toBeCloseTo(50.4, 6);
  });

  it('fire resist 25%: fire100 => 75', () => {
    const result = computeDamage({
      components: [{ type: 'fire', baseAmount: 100, tags: [] }],
      scaling: scaling(),
      target: target({ resistances: { ...emptyResistances(0), fire: 0.25 } }),
      critRoll: 0.99,
    });
    expect(result.damageToHp).toBeCloseTo(75, 6);
  });

  it('negative abyss resistance -25% => 125', () => {
    const result = computeDamage({
      components: [{ type: 'abyss', baseAmount: 100, tags: [] }],
      scaling: scaling(),
      target: target({ resistances: { ...emptyResistances(0), abyss: -0.25 } }),
      critRoll: 0.99,
    });
    expect(result.damageToHp).toBeCloseTo(125, 6);
  });

  it('penetration 10% vs 40% lightning resistance => 70', () => {
    const result = computeDamage({
      components: [{ type: 'lightning', baseAmount: 100, tags: [] }],
      scaling: scaling({ penetration: { lightning: 0.1 } }),
      target: target({ resistances: { ...emptyResistances(0), lightning: 0.4 } }),
      critRoll: 0.99,
    });
    expect(result.damageToHp).toBeCloseTo(70, 6);
  });

  it('mixed components mitigate individually then sum: fire100@50% + blood100@0% => 150', () => {
    const result = computeDamage({
      components: [
        { type: 'fire', baseAmount: 100, tags: [] },
        { type: 'blood', baseAmount: 100, tags: [] },
      ],
      scaling: scaling(),
      target: target({ resistances: { ...emptyResistances(0), fire: 0.5 } }),
      critRoll: 0.99,
    });
    expect(result.damageToHp).toBeCloseTo(150, 6);
  });

  it('shield absorbs before HP: damage50, shield30, hp100 => shield0 hp80', () => {
    const result = computeDamage({
      components: [{ type: 'physical', baseAmount: 50, tags: [] }],
      scaling: scaling(),
      target: target({ energyShield: 30, hp: 100 }),
      critRoll: 0.99,
    });
    expect(result.damageToShield).toBeCloseTo(30, 6);
    expect(result.damageToHp).toBeCloseTo(20, 6);
    expect(30 - result.damageToShield).toBe(0);
    expect(100 - result.damageToHp).toBe(80);
  });

  it('parry negates a parryable hit entirely', () => {
    const result = computeDamage({
      components: [{ type: 'physical', baseAmount: 500, tags: [] }],
      scaling: scaling(),
      target: target({ armor: 100 }),
      parried: true,
      critRoll: 0.99,
    });
    expect(result.parried).toBe(true);
    expect(result.damageToHp).toBe(0);
    expect(result.damageToShield).toBe(0);
  });

  it('crit multiplies by critMultiplier with a deterministic roll', () => {
    const crit = computeDamage({
      components: [{ type: 'nature', baseAmount: 100, tags: [] }],
      scaling: scaling({ critChance: 1, critMultiplier: 1.5 }),
      target: target(),
      critRoll: 0,
    });
    expect(crit.critical).toBe(true);
    expect(crit.damageToHp).toBeCloseTo(150, 6);

    const noCrit = computeDamage({
      components: [{ type: 'nature', baseAmount: 100, tags: [] }],
      scaling: scaling({ critChance: 0, critMultiplier: 1.5 }),
      target: target(),
      critRoll: 0,
    });
    expect(noCrit.critical).toBe(false);
    expect(noCrit.damageToHp).toBeCloseTo(100, 6);
  });

  it('resistance is capped at 75% and floored at -50%', () => {
    expect(effectiveResistance(2, 0)).toBeCloseTo(0.75, 10);
    expect(effectiveResistance(-2, 0)).toBeCloseTo(-0.5, 10);
    const capped = computeDamage({
      components: [{ type: 'chaos', baseAmount: 100, tags: [] }],
      scaling: scaling(),
      target: target({ resistances: { ...emptyResistances(0), chaos: 2 } }),
      critRoll: 0.99,
    });
    expect(capped.damageToHp).toBeCloseTo(25, 6);
  });

  it('armor reduction is capped at 75% and never applies to elements', () => {
    expect(armorReduction(1e12, 100)).toBeCloseTo(0.75, 10);
    const fire = computeDamage({
      components: [{ type: 'fire', baseAmount: 100, tags: [] }],
      scaling: scaling(),
      target: target({ armor: 1e12 }),
      critRoll: 0.99,
    });
    expect(fire.damageToHp).toBeCloseTo(100, 6);
  });

  it('clamps NaN/Infinity and negative amounts safely', () => {
    const result = computeDamage({
      components: [
        { type: 'physical', baseAmount: Number.NaN, tags: [] },
        { type: 'fire', baseAmount: Number.POSITIVE_INFINITY, tags: [] },
        { type: 'cold', baseAmount: -10, tags: [] },
        { type: 'lightning', baseAmount: 20, tags: [] },
      ],
      scaling: scaling({ increasedPct: Number.NaN, moreMultipliers: [Number.NaN, 2] }),
      target: target(),
      critRoll: 0.99,
    });
    expect(Number.isFinite(result.totalBeforeBlock)).toBe(true);
    expect(result.damageToHp).toBeGreaterThan(0);
    expect(result.damageToHp).toBeLessThanOrEqual(40);
  });

  it('increased and reduced are additive and clamp at zero', () => {
    const result = computeDamage({
      components: [{ type: 'blood', baseAmount: 100, tags: [] }],
      scaling: scaling({ increasedPct: 0.1, reducedPct: 0.9 }),
      target: target(),
      critRoll: 0.99,
    });
    expect(result.damageToHp).toBeCloseTo(20, 6);
  });
});
