import asset0 from '../../../assets/characters/abyss-wisp.json';
import asset1 from '../../../assets/characters/ash-stalker.json';
import asset2 from '../../../assets/characters/bone-tyrant.json';
import asset3 from '../../../assets/characters/chaos-construct.json';
import asset4 from '../../../assets/characters/crypt-channeler.json';
import asset5 from '../../../assets/characters/druid-bear.json';
import asset6 from '../../../assets/characters/druid-wolf.json';
import asset7 from '../../../assets/characters/druid.json';
import asset8 from '../../../assets/characters/ember-widow.json';
import asset9 from '../../../assets/characters/frost-warden.json';
import asset10 from '../../../assets/characters/ranger.json';
import asset11 from '../../../assets/characters/witch.json';
import manifest from '../../../vendor/voxkera/manifest.json';
import { COMBAT_TUNING as tuning } from '@arpg/game-domain';
import {
  DAMAGE_TYPES,
  hashData,
  isDamageType,
  type ContentCatalog,
  type SkillDefinitionV1,
} from '@arpg/game-domain';
import { STATUSES } from './statuses';
import { WITCH_SKILLS } from './skills/witch';
import { MOB_SKILLS } from './skills/mobs';
import { BOSS_MECHANIC_SKILLS } from './skills/boss';
import { CLASS_SKILLS } from './skills/classes';
import { MOBS, SUMMONS } from './mobs';
import { BOSSES, BOSS_ARCHETYPE_SKILLS } from './bosses';
import { PREFABS } from './prefabs';
import { TEMPLATES } from './templates';
import { MAP_RULES } from './map-rules';
import { PASSIVES, PASSIVE_MODIFIERS, SKILL_MODIFIERS } from './passives';
import { REWARDS } from './rewards';
import { CLASSES } from './classes';
import { ITEMS } from './items';

export interface ContentDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly path: string;
}

const ALL_SKILLS: Record<string, SkillDefinitionV1> = {
  ...WITCH_SKILLS,
  ...MOB_SKILLS,
  ...BOSS_MECHANIC_SKILLS,
  ...CLASS_SKILLS,
  ...BOSS_ARCHETYPE_SKILLS,
};

const MAX_EFFECT_RADIUS = 12;
const MAX_VOLLEY = 24;
const MAX_DURATION_TICKS = 1800;

export function validateContent(catalog: ContentCatalog): ContentDiagnostic[] {
  const diagnostics: ContentDiagnostic[] = [];
  const err = (code: string, message: string, path: string): void => {
    diagnostics.push({ code, severity: 'error', message, path });
  };
  const warn = (code: string, message: string, path: string): void => {
    diagnostics.push({ code, severity: 'warning', message, path });
  };

  for (const [key, skill] of Object.entries(catalog.skills)) {
    if (skill.id !== key)
      err('SKILL_ID_MISMATCH', `Skill key '${key}' != id '${skill.id}'`, `/skills/${key}`);
    if (skill.phases.activeTicks < 1)
      err('SKILL_ACTIVE_ZERO', `Skill '${key}' has no active tick`, `/skills/${key}/phases`);
    if (skill.movement.speedMultiplier < 0 || skill.movement.speedMultiplier > 1) {
      err(
        'SKILL_MOVE_MULTIPLIER',
        `Skill '${key}' move multiplier out of range`,
        `/skills/${key}/movement`,
      );
    }
    if (skill.cooldownTicks < 0)
      err('SKILL_COOLDOWN', `Skill '${key}' negative cooldown`, `/skills/${key}/cooldownTicks`);
    if (skill.hit) {
      const volley = skill.hit.volley?.count ?? 1;
      if (volley < 1 || volley > MAX_VOLLEY) {
        err(
          'SKILL_VOLLEY_CAP',
          `Skill '${key}' volley count outside 1..${MAX_VOLLEY}`,
          `/skills/${key}/hit/volley`,
        );
      }
      if (skill.hit.knockbackDistance < 0 || skill.hit.knockbackDistance > 3) {
        err(
          'SKILL_KNOCKBACK_CAP',
          `Skill '${key}' knockback outside 0..3`,
          `/skills/${key}/hit/knockbackDistance`,
        );
      }
      for (const component of skill.hit.damage) {
        if (!isDamageType(component.type)) {
          err(
            'SKILL_DAMAGE_TYPE',
            `Skill '${key}' has unknown damage type`,
            `/skills/${key}/hit/damage`,
          );
        }
        if (component.baseAmount < 0 || component.baseAmount > 1000) {
          err(
            'SKILL_DAMAGE_CAP',
            `Skill '${key}' component outside 0..1000`,
            `/skills/${key}/hit/damage`,
          );
        }
      }
      const shape = skill.hit.hitShape;
      if ('durationTicks' in shape && shape.durationTicks > MAX_DURATION_TICKS) {
        err(
          'SKILL_DURATION_CAP',
          `Skill '${key}' zone duration exceeds cap`,
          `/skills/${key}/hit/hitShape`,
        );
      }
    }
    for (const effect of skill.effects) {
      switch (effect.kind) {
        case 'applyStatus':
          if (!catalog.statuses[effect.statusId]) {
            err(
              'EFFECT_STATUS_UNKNOWN',
              `Skill '${key}' references unknown status '${effect.statusId}'`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'consumeStatus':
          if (!catalog.statuses[effect.statusId]) {
            err(
              'EFFECT_STATUS_UNKNOWN',
              `Skill '${key}' consumes unknown status '${effect.statusId}'`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'spawnZone':
          if (effect.radius > MAX_EFFECT_RADIUS) {
            err(
              'EFFECT_RADIUS_CAP',
              `Skill '${key}' zone radius exceeds cap`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'dealAreaDamage':
          if (effect.radius > MAX_EFFECT_RADIUS) {
            err(
              'EFFECT_RADIUS_CAP',
              `Skill '${key}' burst radius exceeds cap`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'spawnSummon':
          if (!catalog.summons[effect.summonId]) {
            err(
              'EFFECT_SUMMON_UNKNOWN',
              `Skill '${key}' references unknown summon`,
              `/skills/${key}/effects`,
            );
          }
          if (effect.maxCount > 3) {
            err(
              'EFFECT_SUMMON_CAP',
              `Skill '${key}' summon count exceeds 3`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'spawnProjectile':
          if (effect.count > MAX_VOLLEY) {
            err(
              'EFFECT_PROJECTILE_CAP',
              `Skill '${key}' projectile count exceeds ${MAX_VOLLEY}`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'grantResource':
          if (effect.amount < 0 || effect.amount > 50) {
            err(
              'EFFECT_RESOURCE_CAP',
              `Skill '${key}' resource grant outside 0..50`,
              `/skills/${key}/effects`,
            );
          }
          break;
        case 'heal':
          if ((effect.pctMaxHp ?? 0) > 0.5) {
            err(
              'EFFECT_HEAL_CAP',
              `Skill '${key}' heal exceeds 50% max life`,
              `/skills/${key}/effects`,
            );
          }
          break;
      }
    }
    if (skill.telegraph && skill.telegraph.warningTicks !== undefined) {
      if (skill.telegraph.warningTicks < 0)
        err('SKILL_TELEGRAPH', `Skill '${key}' negative telegraph`, `/skills/${key}/telegraph`);
    }
  }

  for (const [mobId, mob] of Object.entries(catalog.mobs)) {
    for (const skillId of mob.skillIds) {
      if (!catalog.skills[skillId])
        err(
          'MOB_SKILL_UNKNOWN',
          `Mob '${mobId}' references unknown skill '${skillId}'`,
          `/mobs/${mobId}/skillIds`,
        );
    }
    for (const type of DAMAGE_TYPES) {
      const resist = mob.stats.resistances[type];
      if (!Number.isFinite(resist) || resist < -0.5 || resist > 0.75) {
        err(
          'MOB_RESIST_CAP',
          `Mob '${mobId}' resistance ${type} out of bounds`,
          `/mobs/${mobId}/stats/resistances`,
        );
      }
    }
    if (mob.radius <= 0 || mob.radius > 2)
      err('MOB_RADIUS', `Mob '${mobId}' radius out of bounds`, `/mobs/${mobId}/radius`);
  }

  for (const [bossId, boss] of Object.entries(catalog.bosses)) {
    if (boss.abilities.length !== 9) {
      err(
        'BOSS_POOL_SIZE',
        `Boss '${bossId}' must define exactly 9 abilities, found ${boss.abilities.length}`,
        `/bosses/${bossId}/abilities`,
      );
    }
    const seen = new Set<string>();
    for (const ability of boss.abilities) {
      if (seen.has(ability.abilityId)) {
        err(
          'BOSS_ABILITY_DUPLICATE',
          `Boss '${bossId}' duplicate ability '${ability.abilityId}'`,
          `/bosses/${bossId}/abilities`,
        );
      }
      seen.add(ability.abilityId);
      if (!catalog.skills[ability.skillId]) {
        err(
          'BOSS_SKILL_UNKNOWN',
          `Boss '${bossId}' references unknown skill '${ability.skillId}'`,
          `/bosses/${bossId}/abilities`,
        );
      }
      if (ability.allowedDamageTypes.length === 0) {
        err(
          'BOSS_ALLOWED_TYPES_EMPTY',
          `Boss '${bossId}' ability '${ability.abilityId}' has no allowed damage types`,
          `/bosses/${bossId}/abilities`,
        );
      }
      for (const type of ability.allowedDamageTypes) {
        if (!isDamageType(type)) {
          err(
            'BOSS_ALLOWED_TYPE',
            `Boss '${bossId}' ability '${ability.abilityId}' has invalid damage type`,
            `/bosses/${bossId}/abilities`,
          );
        }
      }
    }
    for (const type of DAMAGE_TYPES) {
      const resist = boss.stats.resistances[type];
      if (!Number.isFinite(resist) || resist < -0.5 || resist > 0.75) {
        err(
          'BOSS_RESIST_CAP',
          `Boss '${bossId}' resistance ${type} out of bounds`,
          `/bosses/${bossId}/stats/resistances`,
        );
      }
    }
  }

  for (const [prefabId, prefab] of Object.entries(catalog.prefabs)) {
    const recipe = prefab.buildingRecipe as
      | { format_version?: number; units?: unknown[] }
      | undefined;
    if (!recipe || recipe.format_version !== 3 || !Array.isArray(recipe.units)) {
      err(
        'PREFAB_RECIPE_INVALID',
        `Prefab '${prefabId}' does not carry a RecipeV3 document`,
        `/prefabs/${prefabId}/buildingRecipe`,
      );
    }
    if (prefab.kind === 'destructible' && !prefab.destructible) {
      err(
        'PREFAB_DESTRUCTIBLE_CONFIG',
        `Prefab '${prefabId}' is destructible without a destructible block`,
        `/prefabs/${prefabId}`,
      );
    }
    if (prefab.collider.height <= 0) {
      err(
        'PREFAB_HEIGHT',
        `Prefab '${prefabId}' has non-positive height`,
        `/prefabs/${prefabId}/collider`,
      );
    }
  }

  for (const [templateId, template] of Object.entries(catalog.templates)) {
    for (const prefabId of template.allowedPrefabIds) {
      if (!catalog.prefabs[prefabId]) {
        err(
          'TEMPLATE_PREFAB_UNKNOWN',
          `Template '${templateId}' allows unknown prefab '${prefabId}'`,
          `/templates/${templateId}/allowedPrefabIds`,
        );
      }
    }
    if (
      template.bounds.maxX <= template.bounds.minX ||
      template.bounds.maxZ <= template.bounds.minZ
    ) {
      err(
        'TEMPLATE_BOUNDS',
        `Template '${templateId}' has empty bounds`,
        `/templates/${templateId}/bounds`,
      );
    }
    if (template.spawnZones.length === 0) {
      warn(
        'TEMPLATE_NO_SPAWN_ZONES',
        `Template '${templateId}' has no spawn zones`,
        `/templates/${templateId}`,
      );
    }
  }

  for (const [classId, cls] of Object.entries(catalog.classes)) {
    const basic = catalog.skills[cls.basicSkillId];
    if (!basic)
      err(
        'CLASS_BASIC_UNKNOWN',
        `Class '${classId}' has unknown basic skill`,
        `/classes/${classId}/basicSkillId`,
      );
    else if (basic.slot !== 'basic')
      err(
        'CLASS_BASIC_SLOT',
        `Class '${classId}' basic skill is not slot 'basic'`,
        `/classes/${classId}/basicSkillId`,
      );
    for (const skillId of cls.defaultSkillIds) {
      const skill = catalog.skills[skillId];
      if (!skill)
        err(
          'CLASS_SKILL_UNKNOWN',
          `Class '${classId}' default skill '${skillId}' unknown`,
          `/classes/${classId}/defaultSkillIds`,
        );
      else if (skill.slot !== 'active')
        err(
          'CLASS_SKILL_SLOT',
          `Class '${classId}' default skill '${skillId}' is not active`,
          `/classes/${classId}/defaultSkillIds`,
        );
    }
    for (const passiveId of cls.startingPassiveIds) {
      if (!catalog.passives[passiveId]) {
        err(
          'CLASS_PASSIVE_UNKNOWN',
          `Class '${classId}' starting passive '${passiveId}' unknown`,
          `/classes/${classId}/startingPassiveIds`,
        );
      }
    }
  }

  for (const [nodeId, node] of Object.entries(catalog.passives)) {
    if (!catalog.modifiers[node.modifierId]) {
      err(
        'PASSIVE_MODIFIER_UNKNOWN',
        `Passive '${nodeId}' references unknown modifier`,
        `/passives/${nodeId}/modifierId`,
      );
    }
    for (const connection of node.connections) {
      if (!catalog.passives[connection]) {
        warn(
          'PASSIVE_CONNECTION_UNKNOWN',
          `Passive '${nodeId}' connects to unknown node '${connection}'`,
          `/passives/${nodeId}/connections`,
        );
      }
    }
  }

  for (const combo of catalog.combos) {
    if (!catalog.skills[combo.sourceSkillId]) {
      err(
        'COMBO_SKILL_UNKNOWN',
        `Combo '${combo.id}' references unknown skill`,
        `/combos/${combo.id}`,
      );
    }
    if (!catalog.statuses[combo.requiresStatusId]) {
      err(
        'COMBO_STATUS_UNKNOWN',
        `Combo '${combo.id}' references unknown status`,
        `/combos/${combo.id}`,
      );
    }
  }

  for (const [ruleId, rule] of Object.entries(catalog.mapRules)) {
    if (rule.ruleId !== ruleId)
      err(
        'RULE_ID_MISMATCH',
        `Rule key '${ruleId}' != ruleId '${rule.ruleId}'`,
        `/mapRules/${ruleId}`,
      );
    for (const param of rule.params) {
      if (param.min > param.max)
        err(
          'RULE_PARAM_RANGE',
          `Rule '${ruleId}' param '${param.name}' min > max`,
          `/mapRules/${ruleId}/params`,
        );
      if (param.default < param.min || param.default > param.max) {
        err(
          'RULE_PARAM_DEFAULT',
          `Rule '${ruleId}' param '${param.name}' default out of range`,
          `/mapRules/${ruleId}/params`,
        );
      }
    }
  }

  for (const [rewardId, reward] of Object.entries(catalog.rewards)) {
    if (reward.id !== rewardId)
      err('REWARD_ID_MISMATCH', `Reward key '${rewardId}' != id`, `/rewards/${rewardId}`);
    if (reward.kind !== 'cosmetic')
      err('REWARD_KIND', `Reward '${rewardId}' is not cosmetic`, `/rewards/${rewardId}`);
  }

  for (const [summonId, summon] of Object.entries(catalog.summons)) {
    if (summon.maxHp <= 0)
      err('SUMMON_HP', `Summon '${summonId}' has non-positive HP`, `/summons/${summonId}`);
  }

  return diagnostics;
}

function buildCatalog(): ContentCatalog {
  const rulesetHash = hashData(
    Object.fromEntries(Object.entries(tuning).filter(([, v]) => typeof v !== 'function')),
  );
  const assetManifestHash = hashData({
    engine: manifest,
    characters: [
      asset0,
      asset1,
      asset2,
      asset3,
      asset4,
      asset5,
      asset6,
      asset7,
      asset8,
      asset9,
      asset10,
      asset11,
    ],
  });
  const withoutHash = {
    dodgeTravelProfile: 'roll',
    rulesetHash,
    assetManifestHash,
    items: ITEMS,
    version: 'content-0.2.0',
    combatRulesetVersion: 'combat-0.2',
    skills: ALL_SKILLS,
    statuses: STATUSES,
    combos: [
      {
        schemaVersion: 1,
        id: 'combo.blood_mark_detonation',
        title: 'Marked Detonation',
        sourceSkillId: 'witch.abyss_detonation',
        requiresStatusId: 'bloodMark',
        consumeMaxStacks: 3,
        radius: 2.6,
        damagePerStack: [
          { type: 'abyss', baseAmount: 16 },
          { type: 'blood', baseAmount: 8 },
        ],
        maxStacksScaled: 3,
        maxTriggerDepth: 3,
        maxTriggeredEffectsPerTick: 4,
        oncePerActionTarget: true,
        internalCooldownTicks: 6,
      },
    ],
    mobs: MOBS,
    bosses: BOSSES,
    summons: SUMMONS,
    prefabs: PREFABS,
    templates: TEMPLATES,
    mapRules: MAP_RULES,
    modifiers: { ...PASSIVE_MODIFIERS, ...SKILL_MODIFIERS },
    passives: PASSIVES,
    classes: CLASSES,
    rewards: REWARDS,
  } as const;
  return {
    ...withoutHash,
    catalogHash: hashData(withoutHash),
  };
}

/** The one canonical content catalog shared by client, server and tests. */
export const CONTENT_CATALOG: ContentCatalog = buildCatalog();

export function catalogDiagnostics(): ContentDiagnostic[] {
  return validateContent(CONTENT_CATALOG);
}
