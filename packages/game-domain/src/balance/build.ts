import { clamp, DAMAGE_TYPES } from '../contracts/core';
import type { ContentCatalog, PlayerBuildV1, ResolvedBuild } from '../contracts/catalog';
import type { CombatantStats } from '../contracts/stats';
import type { SkillDefinitionV1 } from '../contracts/skills';
import {
  applyOpsToStats,
  emptyAccumulator,
  resolveSkill,
  supportsSkill,
  statTotal,
  type SkillModifier,
} from './modifiers';
import { hashData } from '../math/hash';
import { ACTIVE_DEFENSE, HEAL_CHARGES, WALK_SPEED } from './tuning';

export interface BuildDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly path?: string;
}

/**
 * Loadout validator (COMBAT_SYSTEM §9.1/§9.3):
 * classes are identity + starting resources, never a lock on skill access.
 */
export function validateBuild(catalog: ContentCatalog, build: PlayerBuildV1): BuildDiagnostic[] {
  const diagnostics: BuildDiagnostic[] = [];
  const forbiddenIds = ['__proto__', 'constructor', 'prototype'];
  const list = (v: unknown, cap: number): v is string[] =>
    Array.isArray(v) &&
    v.length <= cap &&
    v.every(
      (id) =>
        typeof id === 'string' && !forbiddenIds.includes(id) && /^[A-Za-z0-9._:-]{1,64}$/.test(id),
    );
  if (
    !build ||
    typeof build !== 'object' ||
    build.schemaVersion !== 1 ||
    typeof build.classId !== 'string' ||
    !Number.isInteger(build.level) ||
    build.level < 1 ||
    build.level > 50 ||
    !list(build.skillIds, 3) ||
    !list(build.passiveIds, 32) ||
    !list(build.modifierIds, 3) ||
    !list(build.artifactIds, 8) ||
    (build.equipmentIds !== undefined && !list(build.equipmentIds, 3)) ||
    Object.keys(build).some(
      (key) =>
        ![
          'schemaVersion',
          'classId',
          'level',
          'skillIds',
          'passiveIds',
          'modifierIds',
          'artifactIds',
          'equipmentIds',
        ].includes(key),
    )
  ) {
    return [
      {
        code: 'BUILD_SCHEMA',
        severity: 'error',
        message: 'Malformed build; level must be 1..50 and all lists must be bounded approved IDs.',
      },
    ];
  }
  for (const field of ['passiveIds', 'modifierIds', 'artifactIds'] as const)
    if (new Set(build[field]).size !== build[field].length)
      diagnostics.push({
        code: 'BUILD_DUPLICATE',
        severity: 'error',
        path: '/' + field,
        message: `Duplicate IDs in ${field}.`,
      });
  const slots = new Set<string>();
  for (const id of build.equipmentIds ?? []) {
    const item = catalog.items?.[id];
    if (!item || item.requiredLevel > build.level || slots.has(item.slot))
      diagnostics.push({
        code: 'EQUIPMENT_INVALID',
        severity: 'error',
        message: `Unavailable or conflicting equipment '${id}'.`,
      });
    if (item) slots.add(item.slot);
  }
  const cls = Object.hasOwn(catalog.classes, build.classId)
    ? catalog.classes[build.classId]
    : undefined;
  if (!cls) {
    diagnostics.push({
      code: 'CLASS_UNKNOWN',
      severity: 'error',
      message: `Unknown class '${build.classId}'`,
      path: '/classId',
    });
    return diagnostics;
  }
  if (build.skillIds.length !== 3) {
    diagnostics.push({
      code: 'LOADOUT_SLOT_COUNT',
      severity: 'error',
      message: 'Exactly three active skills are required in S1.',
      path: '/skillIds',
    });
  }
  if (new Set(build.skillIds).size !== build.skillIds.length) {
    diagnostics.push({
      code: 'LOADOUT_DUPLICATE',
      severity: 'error',
      message: 'The three active skill slots must be distinct.',
      path: '/skillIds',
    });
  }
  for (let i = 0; i < build.skillIds.length; i++) {
    const id = build.skillIds[i]!;
    const skill = catalog.skills[id];
    if (!skill) {
      diagnostics.push({
        code: 'SKILL_UNKNOWN',
        severity: 'error',
        message: `Unknown skill '${id}'`,
        path: `/skillIds/${i}`,
      });
      continue;
    }
    if (
      skill.slot !== 'active' ||
      (!skill.playerAvailable &&
        !Object.values(catalog.classes).some((c) => c.defaultSkillIds.includes(id)))
    ) {
      diagnostics.push({
        code: 'SKILL_NOT_PLAYER',
        severity: 'error',
        path: `/skillIds/${i}`,
        message: `Skill '${id}' is not an approved player active skill.`,
      });
    }
    if (id === cls.basicSkillId) {
      diagnostics.push({
        code: 'LOADOUT_BASIC_IN_SLOT',
        severity: 'error',
        message: 'The basic attack has its own slot and cannot occupy an active slot.',
        path: `/skillIds/${i}`,
      });
    }
    if (skill.slot === 'utility') {
      diagnostics.push({
        code: 'LOADOUT_UTILITY_IN_SLOT',
        severity: 'error',
        message: `'${id}' is a utility action, not an active skill.`,
        path: `/skillIds/${i}`,
      });
    }
    const manaCost = skill.cost.mana ?? 0;
    const secondaryCost = skill.cost.secondary ?? 0;
    if (
      secondaryCost > 0 &&
      skill.secondaryResource &&
      skill.secondaryResource !== cls.secondaryResource &&
      !build.modifierIds.includes('mod.resource.confluence') &&
      !build.passiveIds.includes('w.cross1') &&
      !(build.equipmentIds ?? []).includes('charm.focus')
    )
      diagnostics.push({
        code: 'RESOURCE_GENERATION_UNSATISFIED',
        severity: 'warning',
        path: `/skillIds/${i}`,
        message: `${skill.title} needs resource conversion. Equip Confluence or Beast Within.`,
      });
    if (manaCost > cls.baseStats.maxMana) {
      diagnostics.push({
        code: 'RESOURCE_COST_UNSATISFIED',
        severity: 'warning',
        message: `Skill '${id}' costs more mana than the class can hold.`,
        path: `/skillIds/${i}`,
      });
    }
    if (secondaryCost > cls.baseStats.maxSecondary) {
      diagnostics.push({
        code: 'RESOURCE_GENERATION_UNSATISFIED',
        severity: 'warning',
        message: `Skill '${id}' requires more ${cls.secondaryResource} than the class can hold.`,
        path: `/skillIds/${i}`,
      });
    }
  }

  const selected = new Set(build.passiveIds);
  const starting = new Set(cls.startingPassiveIds);
  for (const id of build.passiveIds) {
    if (!catalog.passives[id]) {
      diagnostics.push({
        code: 'PASSIVE_UNKNOWN',
        severity: 'error',
        message: `Unknown passive '${id}'`,
        path: `/passiveIds`,
      });
    }
  }
  // Every selected node must be reachable from a starting node through selected nodes.
  if (selected.size > 0) {
    const frontier = [...starting].filter((id) => catalog.passives[id]);
    const visited = new Set(frontier);
    while (frontier.length > 0) {
      const id = frontier.pop()!;
      for (const next of catalog.passives[id]?.connections ?? []) {
        if (!selected.has(next) || visited.has(next)) continue;
        visited.add(next);
        frontier.push(next);
      }
    }
    for (const id of selected) {
      if (!visited.has(id)) {
        diagnostics.push({
          code: 'PASSIVE_DISCONNECTED',
          severity: 'error',
          message: `Passive '${id}' is not connected to the class starting passives.`,
          path: '/passiveIds',
        });
      }
    }
  }

  let budget = 0;
  for (const id of [...build.passiveIds, ...build.modifierIds]) {
    const node = catalog.passives[id];
    const modifier = catalog.modifiers[id];
    budget += node?.cost ?? modifier?.budgetCost ?? 0;
  }
  if (budget > build.level * 2) {
    diagnostics.push({
      code: 'BUILD_BUDGET_EXCEEDED',
      severity: 'error',
      message: `Build budget ${budget} exceeds level allowance ${build.level * 2}.`,
      path: '/level',
    });
  }

  for (const id of build.modifierIds) {
    if (catalog.modifiers[id] && catalog.modifiers[id]!.kind !== 'skill')
      diagnostics.push({
        code: 'MODIFIER_NOT_SUPPORT',
        severity: 'error',
        message: `Modifier '${id}' is not an equippable support.`,
      });
    if (!catalog.modifiers[id]) {
      diagnostics.push({
        code: 'MODIFIER_UNKNOWN',
        severity: 'error',
        message: `Unknown modifier '${id}'`,
        path: '/modifierIds',
      });
    }
  }

  return diagnostics;
}

/** Preview on the actual weapon and three equipped slots, even before spending points. */
export function modifierTargets(catalog: ContentCatalog, build: PlayerBuildV1, id: string) {
  const mod = catalog.modifiers[id],
    cls = catalog.classes[build.classId];
  if (!mod || !cls) return [];
  const basic = basicIdFor(catalog, build);
  return [basic, ...build.skillIds].flatMap((skillId) => {
    const skill = catalog.skills[skillId];
    if (!skill) return [];
    if (id === 'mod.resource.confluence') {
      const converts =
        build.passiveIds.includes('w.cross1') || build.equipmentIds?.includes('charm.focus');
      return !converts &&
        (skill.cost.secondary ?? 0) > 0 &&
        skill.secondaryResource &&
        skill.secondaryResource !== cls.secondaryResource
        ? [skill]
        : [];
    }
    return supportsSkill(skill, mod) ? [skill] : [];
  });
}

function basicIdFor(catalog: ContentCatalog, build: PlayerBuildV1) {
  return (
    build.equipmentIds?.map((id) => catalog.items?.[id]?.basicSkillId).find(Boolean) ??
    catalog.classes[build.classId]!.basicSkillId
  );
}

/** Apply equipment geometry before modifiers, without mutating shared definitions. */
export function weaponSkill(
  skill: SkillDefinitionV1,
  basicId: string | undefined,
): SkillDefinitionV1 {
  const hit = skill.hit;
  if (!hit) return skill;
  const shape = hit.hitShape;
  if (skill.id === 'ranger.basic_crossbow' && shape.kind === 'projectileSphere') {
    return { ...skill, hit: { ...hit, maxTargets: 1, hitShape: { ...shape, pierce: false } } };
  }
  if (
    skill.id === 'ranger.spear_sweep' &&
    basicId === 'ranger.basic_spear' &&
    shape.kind === 'arcSector'
  ) {
    return { ...skill, hit: { ...hit, hitShape: { ...shape, angleDeg: 360 } } };
  }
  return skill;
}

export function resolveBuild(catalog: ContentCatalog, build: PlayerBuildV1): ResolvedBuild {
  const errors = validateBuild(catalog, build).filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(errors.map((d) => d.code + ': ' + d.message).join('; '));
  const cls = Object.hasOwn(catalog.classes, build.classId)
    ? catalog.classes[build.classId]
    : undefined;
  if (!cls) throw new Error(`Unknown class '${build.classId}'`);

  const acc = emptyAccumulator();
  for (const id of build.equipmentIds ?? []) {
    const item = catalog.items?.[id];
    if (item) applyOpsToStats(acc, item.ops);
  }
  for (const id of build.passiveIds) {
    const node = catalog.passives[id];
    if (!node) continue;
    const modifier = catalog.modifiers[node.modifierId];
    if (modifier) applyOpsToStats(acc, modifier.ops);
  }
  for (const id of build.modifierIds) {
    const modifier = catalog.modifiers[id];
    if (modifier)
      applyOpsToStats(
        acc,
        modifier.ops.filter(
          (op) => !((op.op === 'addStat' || op.op === 'multiplyStat') && op.stat === 'damagePct'),
        ),
      );
  }

  const base = cls.baseStats;
  const resistances = { ...base.resistances };
  for (const type of DAMAGE_TYPES) {
    resistances[type] = clamp(resistances[type], -0.5, 0.75);
  }
  const stats: CombatantStats = {
    level: Math.max(1, Math.round(build.level)),
    maxHp: Math.max(1, statTotal(acc, 'maxHp', base.maxHp)),
    maxMana: Math.max(0, statTotal(acc, 'maxMana', base.maxMana)),
    maxSecondary: Math.max(0, statTotal(acc, 'maxSecondary', base.maxSecondary)),
    armor: Math.max(0, statTotal(acc, 'armor', base.armor)),
    energyShieldMax: Math.max(0, statTotal(acc, 'energyShieldMax', base.energyShieldMax)),
    critChance: clamp(statTotal(acc, 'critChance', base.critChance), 0, 1),
    critMultiplier: Math.max(1, statTotal(acc, 'critMultiplier', base.critMultiplier)),
    resistances,
  };

  const skillModifiers: SkillModifier[] = [];
  for (const id of build.modifierIds) {
    const modifier = catalog.modifiers[id];
    if (modifier) skillModifiers.push({ id: modifier.id, ops: modifier.ops });
  }

  const basicId = basicIdFor(catalog, build);
  const skills: SkillDefinitionV1[] = [];
  const skillDamageMultipliers: Record<string, number> = {};
  for (const id of build.skillIds) {
    const skill = catalog.skills[id];
    if (!skill) throw new Error(`Unknown skill '${id}' in build`);
    const resolved = resolveSkill(weaponSkill(skill, basicId), skillModifiers);
    skills.push(resolved.skill);
    skillDamageMultipliers[id] = resolved.damageMultiplier;
  }
  const basicBase = catalog.skills[basicId];
  if (!basicBase) throw new Error(`Unknown basic skill '${cls.basicSkillId}'`);
  const basicResolved = resolveSkill(weaponSkill(basicBase, basicId), skillModifiers);
  skillDamageMultipliers[basicId] = basicResolved.damageMultiplier;

  return {
    build,
    hash: hashData({
      classId: build.classId,
      level: build.level,
      skillIds: build.skillIds,
      passiveIds: [...build.passiveIds].sort(),
      modifierIds: [...build.modifierIds].sort(),
      artifactIds: [...build.artifactIds].sort(),
      equipmentIds: [...(build.equipmentIds ?? [])].sort(),
      catalogHash: catalog.catalogHash,
    }),
    classId: cls.id,
    stats,
    moveSpeed: statTotal(acc, 'moveSpeed', WALK_SPEED),
    damagePct: statTotal(acc, 'damagePct', 0),
    guardReduction: clamp(statTotal(acc, 'guardReduction', ACTIVE_DEFENSE.guardReduction), 0, 0.95),
    healCharges: Math.max(0, Math.round(statTotal(acc, 'healCharges', HEAL_CHARGES))),
    basicSkillId: basicId,
    penetration: clamp(statTotal(acc, 'penetration', 0), 0, 0.5),
    armorPenetration: clamp(statTotal(acc, 'armorPenetration', 0), 0, 0.5),
    basicSkill: basicResolved.skill,
    skills,
    skillDamageMultipliers,
    resourceOnBasicHit: { ...cls.resourceOnBasicHit },
    secondaryResource: cls.secondaryResource,
    convertsResources:
      build.modifierIds.includes('mod.resource.confluence') ||
      build.passiveIds.includes('w.cross1') ||
      (build.equipmentIds ?? []).includes('charm.focus'),
    canGuard: cls.canGuard,
    canParry: cls.canParry,
  };
}

export function defaultBuildFor(catalog: ContentCatalog, classId: string): PlayerBuildV1 {
  const cls = catalog.classes[classId];
  if (!cls) throw new Error(`Unknown class '${classId}'`);
  return {
    schemaVersion: 1,
    classId,
    level: 10,
    skillIds: [cls.defaultSkillIds[0]!, cls.defaultSkillIds[1]!, cls.defaultSkillIds[2]!],
    passiveIds: [...cls.startingPassiveIds],
    modifierIds: [],
    artifactIds: [],
  };
}
