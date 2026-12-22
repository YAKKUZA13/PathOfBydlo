import { clamp } from '../contracts/core';
import type { ModifierDefinitionV1, ModifierOp, ModifiableStat } from '../contracts/catalog';
import type { ResolvedSkill, SkillDefinitionV1, SkillTag } from '../contracts/skills';
import { hashData } from '../math/hash';

const MAX_EXTRA_PROJECTILES = 12;
const MAX_PHASE_DELTA = 60;

export type StatAccumulator = {
  adds: Record<string, number>;
  multipliers: Record<string, number>;
};

export function emptyAccumulator(): StatAccumulator {
  return { adds: {}, multipliers: {} };
}

export function applyOpsToStats(acc: StatAccumulator, ops: readonly ModifierOp[]): void {
  for (const op of ops) {
    if (op.op === 'addStat') {
      acc.adds[op.stat] = (acc.adds[op.stat] ?? 0) + op.value;
    } else if (op.op === 'multiplyStat') {
      acc.multipliers[op.stat] = (acc.multipliers[op.stat] ?? 1) * op.value;
    }
  }
}

export function statTotal(acc: StatAccumulator, stat: ModifiableStat, base: number): number {
  const add = acc.adds[stat] ?? 0;
  const mul = acc.multipliers[stat] ?? 1;
  return clamp((base + add) * mul, 0, 1_000_000);
}

export interface SkillModifier {
  readonly id: string;
  readonly ops: readonly ModifierOp[];
}

/** A support is atomic: its trade-off only applies with its benefit. */
export function supportsSkill(base: SkillDefinitionV1, modifier: SkillModifier) {
  if (modifier.id === 'mod.skill.split_bolt')
    return (
      base.hit?.hitShape.kind === 'projectileSphere' &&
      (base.hit.volley?.count ?? 1) < MAX_EXTRA_PROJECTILES
    );
  if (modifier.id === 'mod.skill.focused_cast')
    return base.slot === 'active' && !!base.hit?.damage.length;
  return true;
}

/**
 * Bounded, deterministic skill resolution (COMBAT_SYSTEM §9.4/§9.5):
 * validate → base skill → modifiers in stable id order → immutable snapshot + hash.
 * Content JSON can never install callbacks here.
 */
export function resolveSkill(
  base: SkillDefinitionV1,
  modifiers: readonly SkillModifier[],
): ResolvedSkill {
  const sorted = modifiers
    .filter((mod) => supportsSkill(base, mod))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let cooldownTicks = base.cooldownTicks;
  let extraProjectiles = base.hit?.volley?.count ?? 1;
  let damageMultiplier = 1;
  const addedTags: SkillTag[] = [];
  const phases = {
    windupTicks: base.phases.windupTicks,
    activeTicks: base.phases.activeTicks,
    recoveryTicks: base.phases.recoveryTicks,
  };
  const cost = { mana: base.cost.mana ?? 0, secondary: base.cost.secondary ?? 0 };
  let projectileCountExplicit = false;

  for (const modifier of sorted) {
    for (const op of modifier.ops) {
      switch (op.op) {
        case 'changeCooldown':
          cooldownTicks = Math.max(0, Math.round(clamp(cooldownTicks + op.value, 0, 3600)));
          break;
        case 'changeProjectileCount':
          extraProjectiles = clamp(
            Math.round(extraProjectiles + op.value),
            1,
            MAX_EXTRA_PROJECTILES,
          );
          projectileCountExplicit = true;
          break;
        case 'addTag':
          if (isSkillTag(op.tag) && !addedTags.includes(op.tag)) addedTags.push(op.tag);
          break;
        case 'changePhaseTicks': {
          const delta = clamp(Math.round(op.value), -MAX_PHASE_DELTA, MAX_PHASE_DELTA);
          const current = phases[op.phase];
          phases[op.phase] = Math.max(op.phase === 'activeTicks' ? 1 : 0, current + delta);
          break;
        }
        case 'changeCost':
          if (op.resource === 'mana') cost.mana = Math.max(0, cost.mana + op.value);
          else cost.secondary = Math.max(0, cost.secondary + op.value);
          break;
        case 'addStat':
          if (op.stat === 'damagePct') damageMultiplier *= 1 + op.value;
          break;
        case 'multiplyStat':
          if (op.stat === 'damagePct') damageMultiplier *= op.value;
          break;
      }
    }
  }

  const effective: SkillDefinitionV1 = {
    ...base,
    phases,
    cooldownTicks,
    cost,
    tags: addedTags.length > 0 ? [...base.tags, ...addedTags] : base.tags,
    hit: base.hit
      ? {
          ...base.hit,
          volley:
            projectileCountExplicit && base.hit.hitShape.kind === 'projectileSphere'
              ? { spreadDeg: 12, pattern: 'arc', ...base.hit.volley, count: extraProjectiles }
              : base.hit.volley,
        }
      : undefined,
  };

  return {
    skill: effective,
    hash: hashData({
      skillId: base.id,
      cooldownTicks,
      phases,
      cost,
      damageMultiplier,
      extraProjectiles,
      addedTags,
      modifiers: sorted.map((m) => m.id),
    }),
    cooldownTicks,
    cost,
    damageMultiplier: clamp(damageMultiplier, 0.01, 100),
    extraProjectiles,
    addedTags,
  };
}

const SKILL_TAGS: readonly SkillTag[] = [
  'spell',
  'attack',
  'projectile',
  'area',
  'summon',
  'blood',
  'abyss',
  'nature',
  'curse',
  'mark',
  'movement',
  'guard',
  'shapeshift',
];

export function isSkillTag(value: string): value is SkillTag {
  return (SKILL_TAGS as readonly string[]).includes(value);
}

export function findModifier(
  modifiers: Readonly<Record<string, ModifierDefinitionV1>>,
  id: string,
): ModifierDefinitionV1 | undefined {
  return modifiers[id];
}
