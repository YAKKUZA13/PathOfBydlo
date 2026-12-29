import { templateForDungeon } from '@arpg/game-domain';
import {
  circleOverlapsObstacle,
  DAMAGE_TYPES,
  encounterBatches,
  encounterCount,
  MAX_REINFORCEMENTS,
  MAX_REINFORCEMENT_DELAY,
  hashData,
  NavGrid,
  PLAYER_RADIUS,
  type AabbObstacle,
  type ContentCatalog,
  type DifficultyAssessment,
  type DungeonDefinitionV1,
  type HazardCoverageReport,
  type ReachabilityReport,
  type ValidationDiagnostic,
  type ValidationResult,
} from '@arpg/game-domain';
import {
  buildObstacleSources,
  obstaclesOf,
  placedFootprintInside,
  placeResidents,
} from './geometry';

const NAV_CELL = 0.5;
export const MAX_DIFFICULTY_BUDGET = 120;
const MAX_RULE_BUDGET = 12;
const SOFT_HP_BUDGET = 15_000;
const HARD_HP_BUDGET = 60_000;
const MIN_SAFE_AREA_PCT = 0.25;

function ptr(...segments: readonly (string | number)[]): string {
  return '/' + segments.map(String).join('/');
}

class Diagnostics {
  readonly items: ValidationDiagnostic[] = [];

  error(code: string, jsonPointer: string, message: string, suggestedFix?: string): void {
    this.items.push({ code, jsonPointer, severity: 'error', message, suggestedFix });
  }

  warning(code: string, jsonPointer: string, message: string, suggestedFix?: string): void {
    this.items.push({ code, jsonPointer, severity: 'warning', message, suggestedFix });
  }

  info(code: string, jsonPointer: string, message: string): void {
    this.items.push({ code, jsonPointer, severity: 'info', message });
  }
}

interface HazardAbilityInfo {
  readonly abilityId: string;
  readonly skillId: string;
  readonly radius: number;
  readonly weight: number;
  readonly selfCentered: boolean;
  readonly avoidance: string;
}

function selectedHazardInfo(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
  arenaCenter: { x: number; z: number },
): HazardAbilityInfo[] {
  const archetype = catalog.bosses[definition.boss.archetypeId];
  if (!archetype) return [];
  const out: HazardAbilityInfo[] = [];
  for (const abilityId of definition.boss.selectedAbilityIds) {
    const ability = archetype.abilities.find((a) => a.abilityId === abilityId);
    if (!ability) continue;
    const skill = catalog.skills[ability.skillId];
    if (!skill?.hit) continue;
    const avoidance = skill.hit.avoidance;
    const isHazard = avoidance === 'groundHazard' || avoidance === 'persistentArea';
    if (!isHazard) continue;
    const shape = skill.hit.hitShape;
    const radius =
      skill.telegraph?.radius ??
      (shape.kind === 'disk' || shape.kind === 'groundZone' ? shape.radius : 0);
    if (radius <= 0) continue;
    out.push({
      abilityId,
      skillId: skill.id,
      radius,
      // Persistent zones are partly avoidable by walking out; transient bursts
      // are close to full-area denial for the instant they detonate.
      weight: avoidance === 'persistentArea' ? 0.7 : 0.85,
      selfCentered: skill.targeting === 'self',
      avoidance,
    });
  }
  return out;
}

export function assessHazardCoverage(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): HazardCoverageReport | undefined {
  const template = templateForDungeon(definition, catalog);
  const arena = template?.arenas.find((a) => a.id === definition.boss.arenaId);
  if (!arena) return undefined;
  const hazards = selectedHazardInfo(definition, catalog, arena);
  const arenaArea = Math.PI * arena.radius * arena.radius;
  if (hazards.length === 0) {
    return { arenaArea, safeAreaPct: 1, maxSimultaneousHazards: 0 };
  }

  const step = 0.5;
  const offsets = [0, -0.45, 0.45];
  let worstSafe = 1;

  for (const ox of offsets) {
    for (const oz of offsets) {
      const center = { x: arena.x + arena.radius * ox, z: arena.z + arena.radius * oz };
      let free = 0;
      let total = 0;
      for (let x = arena.x - arena.radius; x <= arena.x + arena.radius; x += step) {
        for (let z = arena.z - arena.radius; z <= arena.z + arena.radius; z += step) {
          if (Math.hypot(x - arena.x, z - arena.z) > arena.radius) continue;
          total++;
          let covered = false;
          for (const hazard of hazards) {
            const radius = hazard.radius * hazard.weight;
            if (Math.hypot(x - center.x, z - center.z) <= radius) {
              covered = true;
              break;
            }
          }
          if (!covered) free++;
        }
      }
      const safe = total > 0 ? free / total : 0;
      if (safe < worstSafe) worstSafe = safe;
    }
  }

  return {
    arenaArea,
    safeAreaPct: worstSafe,
    maxSimultaneousHazards: hazards.length,
  };
}

export function assessDifficulty(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
  valid: boolean,
): DifficultyAssessment {
  const template = templateForDungeon(definition, catalog);
  let mobHp = 0;
  let mobs = 0;
  let placementCost = 0;
  for (const placement of definition.placements) {
    const prefab = catalog.prefabs[placement.prefabId];
    placementCost += prefab?.budgetCost ?? 0;
  }
  for (const encounter of definition.encounters) {
    for (const batch of encounterBatches(encounter)) {
      const mob = catalog.mobs[batch.mobId];
      if (!mob?.stats) continue;
      mobs += batch.count;
      if (template?.exploration?.optionalSpawnZoneIds.includes(encounter.spawnZoneId)) continue;
      const override = definition.combat?.enemyOverrides[batch.mobId];
      const health = encounter.healthMultiplier ?? override?.healthMultiplier ?? 1;
      mobHp +=
        mob.stats.maxHp *
        health *
        batch.count *
        (encounter.damageMultiplier ?? override?.damageMultiplier ?? 1) *
        (encounter.speedMultiplier ?? override?.speedMultiplier ?? 1);
    }
  }
  const archetype = catalog.bosses[definition.boss.archetypeId];
  let bossHp = 0;
  let threat = 0;
  let abilityDamage = 0;
  if (archetype) {
    bossHp = archetype.stats.maxHp * (definition.boss.healthMultiplier ?? 1);
    for (const abilityId of definition.boss.selectedAbilityIds) {
      const ability = archetype.abilities.find((a) => a.abilityId === abilityId);
      if (!ability) continue;
      threat += ability.threatBudgetCost;
      const skill = catalog.skills[ability.skillId];
      const damage = skill?.hit?.damage.reduce((sum, c) => sum + c.baseAmount, 0) ?? 0;
      abilityDamage += damage;
    }
  }

  let ruleBudget = 0;
  const rules = definition.combat?.mapRules ?? [];
  for (const rule of rules) {
    ruleBudget += catalog.mapRules[rule.ruleId]?.budgetCost ?? 0;
  }

  const budget =
    mobHp / 100 +
    bossHp / 200 +
    threat +
    abilityDamage / 10 +
    ruleBudget +
    placementCost * 0.5 +
    (template ? template.maxEncounters * 0.5 : 0);

  const tier: DifficultyAssessment['tier'] =
    budget < 20 ? 'trivial' : budget < 45 ? 'standard' : budget < 85 ? 'hard' : 'extreme';

  const warnings: ValidationDiagnostic[] = [];
  if (mobs > (template?.maxMobs ?? 25)) {
    warnings.push({
      code: 'DIFFICULTY_MOB_BUDGET',
      jsonPointer: '/encounters',
      severity: 'warning',
      message: `Mob count ${mobs} exceeds template budget ${template?.maxMobs ?? 25}.`,
    });
  }

  return {
    tier,
    budget: Math.round(budget * 100) / 100,
    maxBudget: MAX_DIFFICULTY_BUDGET,
    warnings,
    validity: valid ? 'valid' : 'invalid',
    confidence: 'static',
    catalogHash: catalog.catalogHash,
  };
}

/**
 * Full semantic validation (COMBAT_SYSTEM §13.5).
 * Every diagnostic is machine-actionable: code + JSON pointer + message + fix.
 */
export function validateDungeon(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): ValidationResult {
  const diags = new Diagnostics();
  const template = templateForDungeon(definition, catalog);

  if (!template) {
    diags.error(
      'TEMPLATE_UNKNOWN',
      ptr('templateId'),
      `Unknown template '${definition.templateId}'.`,
      'Choose an approved template from the catalog.',
    );
    return { valid: false, diagnostics: diags.items };
  }

  if (definition.environment.themeId !== template.themeId) {
    diags.warning(
      'THEME_MISMATCH',
      ptr('environment', 'themeId'),
      `Theme '${definition.environment.themeId}' differs from template theme '${template.themeId}'.`,
      `Use '${template.themeId}'.`,
    );
  }

  const bounds = template.bounds;
  const inside = (x: number, z: number, margin = 0): boolean =>
    x >= bounds.minX + margin &&
    x <= bounds.maxX - margin &&
    z >= bounds.minZ + margin &&
    z <= bounds.maxZ - margin;

  if (definition.encounters.length > template.maxEncounters)
    diags.error('ENCOUNTER_CAP', '/encounters', `Maximum ${template.maxEncounters} encounters.`);
  if (new Set(template.spawnZones.map((z) => z.id)).size !== template.spawnZones.length)
    diags.error('SPAWN_ZONE_DUPLICATE', '/spawnZones', 'Spawn zone IDs must be unique.');
  for (const zone of template.spawnZones) {
    if (!inside(zone.x, zone.z, zone.radius) || zone.radius < 2 || zone.radius > 5)
      diags.error(
        'SPAWN_ZONE_BOUNDS',
        '/spawnZones',
        'Enemy spawn zones must fit the map, radius 2..5.',
      );
    if (
      Math.hypot(zone.x - definition.spawn.position[0], zone.z - definition.spawn.position[2]) <
      zone.radius + 0.42
    )
      diags.error(
        'ENEMY_AT_PLAYER_SPAWN',
        '/spawnZones',
        'Move enemy spawn away from the player spawn.',
      );
  }
  // ---- spawn / exit ----
  const spawnX = definition.spawn.position[0];
  const spawnZ = definition.spawn.position[2];
  const exitX = definition.exit.position[0];
  const exitZ = definition.exit.position[2];
  if (!inside(spawnX, spawnZ, PLAYER_RADIUS)) {
    diags.error(
      'SPAWN_OUT_OF_BOUNDS',
      ptr('spawn', 'position'),
      'Spawn is outside the template bounds.',
    );
  }
  if (!inside(exitX, exitZ, PLAYER_RADIUS)) {
    diags.error(
      'EXIT_OUT_OF_BOUNDS',
      ptr('exit', 'position'),
      'Exit is outside the template bounds.',
    );
  }
  if (Math.abs(definition.spawn.position[1] - template.floorY) > 1) {
    diags.error(
      'SPAWN_FLOOR_MISMATCH',
      ptr('spawn', 'position'),
      'Spawn Y is not on the walkable floor.',
    );
  }
  if (Math.abs(definition.exit.position[1] - template.floorY) > 1) {
    diags.error(
      'EXIT_FLOOR_MISMATCH',
      ptr('exit', 'position'),
      'Exit Y is not on the walkable floor.',
    );
  }

  // ---- placements ----
  if (definition.placements.length > template.maxPlacements) {
    diags.error(
      'PLACEMENT_CAP',
      ptr('placements'),
      `Template allows ${template.maxPlacements} placements, got ${definition.placements.length}.`,
    );
  }
  const placementIds = new Set<string>();
  const sources = buildObstacleSources(definition, catalog);
  for (let i = 0; i < definition.placements.length; i++) {
    const placement = definition.placements[i]!;
    const base = ptr('placements', i);
    if (placementIds.has(placement.id)) {
      diags.error(
        'PLACEMENT_DUPLICATE_ID',
        `${base}/id`,
        `Duplicate placement id '${placement.id}'.`,
      );
    }
    placementIds.add(placement.id);
    if (!placement.prefabId.startsWith('crypt-') && !placement.prefabId.startsWith('stone-')) {
      diags.warning(
        'PLACEMENT_THEME',
        `${base}/prefabId`,
        `Prefab '${placement.prefabId}' is not a crypt theme prop.`,
      );
    }
    const prefab = catalog.prefabs[placement.prefabId];
    if (!prefab) {
      diags.error(
        'PREFAB_UNKNOWN',
        `${base}/prefabId`,
        `Unknown prefab '${placement.prefabId}'.`,
        'Pick a prefab from the approved catalog.',
      );
      continue;
    }
    if (!template.allowedPrefabIds.includes(placement.prefabId)) {
      diags.error(
        'PREFAB_NOT_ALLOWED',
        `${base}/prefabId`,
        `Prefab '${placement.prefabId}' is not allowed by template '${template.id}'.`,
      );
    }
    if (!prefab.allowedInUGC) {
      diags.error(
        'PREFAB_NOT_UGC',
        `${base}/prefabId`,
        `Prefab '${placement.prefabId}' is not allowed in UGC.`,
      );
    }
    const rotation = ((Math.round(placement.rotationY / 90) % 4) + 4) % 4;
    const swapped = rotation % 2 === 1;
    const width = swapped ? prefab.collider.depth : prefab.collider.width;
    const depth = swapped ? prefab.collider.width : prefab.collider.depth;
    if (
      !placedFootprintInside(
        placement.position[0],
        placement.position[2],
        prefab.collider.shape === 'circle' ? prefab.collider.radius * 2 : width,
        prefab.collider.shape === 'circle' ? prefab.collider.radius * 2 : depth,
        bounds,
      )
    ) {
      diags.error(
        'PREFAB_OUT_OF_BOUNDS',
        `${base}/position`,
        `Placement '${placement.id}' extends outside the map bounds.`,
      );
    }
    const source = sources.find((s) => s.compiled.placementId === placement.id);
    if (source && prefab.blocksNav) {
      if (circleOverlapsObstacle(spawnX, spawnZ, PLAYER_RADIUS, source.obstacle)) {
        diags.error(
          'SPAWN_OBSTRUCTED',
          ptr('spawn', 'position'),
          `Spawn is blocked by '${placement.id}'.`,
        );
      }
      if (circleOverlapsObstacle(exitX, exitZ, PLAYER_RADIUS, source.obstacle)) {
        diags.error(
          'EXIT_OBSTRUCTED',
          ptr('exit', 'position'),
          `Exit is blocked by '${placement.id}'.`,
        );
      }
    }
    if (source) {
      for (const zone of template.spawnZones) {
        if (circleOverlapsObstacle(zone.x, zone.z, zone.radius, source.obstacle)) {
          diags.warning(
            'SPAWN_ZONE_OBSTRUCTED',
            `${base}/position`,
            `Placement '${placement.id}' overlaps spawn zone '${zone.id}'.`,
          );
        }
      }
    }
  }

  const solidSources = sources.filter((s) => s.obstacle.blocksNav && !s.obstacle.destructible);
  for (let i = 0; i < solidSources.length; i++) {
    for (let j = i + 1; j < solidSources.length; j++) {
      const a = solidSources[i]!.compiled;
      const b = solidSources[j]!.compiled;
      if (a.shape !== 'box' || b.shape !== 'box') continue;
      const overlapX =
        Math.min(a.x + a.width / 2, b.x + b.width / 2) -
        Math.max(a.x - a.width / 2, b.x - b.width / 2);
      const overlapZ =
        Math.min(a.z + a.depth / 2, b.z + b.depth / 2) -
        Math.max(a.z - a.depth / 2, b.z - b.depth / 2);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      const smaller = Math.min(a.width * a.depth, b.width * b.depth);
      if (smaller > 0 && (overlapX * overlapZ) / smaller > 0.4) {
        diags.warning(
          'PLACEMENT_OVERLAP',
          ptr('placements'),
          `Placements '${a.placementId}' and '${b.placementId}' overlap heavily.`,
          'Separate them to keep collision predictable.',
        );
      }
    }
  }

  // ---- encounters ----
  const encounterIds = new Set<string>();
  let totalMobs = 0;
  for (let i = 0; i < definition.encounters.length; i++) {
    const encounter = definition.encounters[i]!;
    const base = ptr('encounters', i);
    if (encounterIds.has(encounter.id)) {
      diags.error(
        'ENCOUNTER_DUPLICATE_ID',
        `${base}/id`,
        `Duplicate encounter id '${encounter.id}'.`,
      );
    }
    encounterIds.add(encounter.id);
    const count = encounterCount(encounter);
    let areaUsed = 0;
    if ((encounter.reinforcements?.length ?? 0) > MAX_REINFORCEMENTS)
      diags.error('BATCH_CAP', base + '/reinforcements', 'Too many reinforcements.');
    for (const [index, batch] of encounterBatches(encounter).entries()) {
      const path = index === 0 ? base : base + '/reinforcements/' + (index - 1);
      const mob = catalog.mobs[batch.mobId];
      if (!mob?.stats) diags.error('MOB_UNKNOWN', path + '/mobId', `Unknown mob '${batch.mobId}'.`);
      else areaUsed += batch.count * Math.PI * mob.radius * mob.radius;
      if (!Number.isInteger(batch.count) || batch.count < 1 || batch.count > 25)
        diags.error('BATCH_COUNT', path + '/count', 'Invalid mob count.');
      if (
        !Number.isInteger(batch.delayTicks) ||
        batch.delayTicks < 0 ||
        batch.delayTicks > MAX_REINFORCEMENT_DELAY
      )
        diags.error('BATCH_DELAY', path + '/delayTicks', 'Invalid reinforcement delay.');
    }
    const zone = template.spawnZones.find((z) => z.id === encounter.spawnZoneId);
    if (!zone) {
      diags.error(
        'SPAWN_ZONE_UNKNOWN',
        `${base}/spawnZoneId`,
        `Unknown spawn zone '${encounter.spawnZoneId}' for template '${template.id}'.`,
      );
    } else {
      const area = Math.PI * zone.radius * zone.radius;

      if (areaUsed > area * 0.75) {
        diags.warning(
          'SPAWN_ZONE_TIGHT',
          `${base}/count`,
          `Encounter '${encounter.id}' may not fit ${count} mobs in '${zone.id}'.`,
          'Lower the count or use a larger zone.',
        );
      }
    }
    if (count > template.maxAliveMobs) {
      diags.error(
        'ENCOUNTER_ALIVE_CAP',
        `${base}/count`,
        `Encounter '${encounter.id}' exceeds the alive mob cap ${template.maxAliveMobs}.`,
      );
    }
    totalMobs += count;
  }
  if (totalMobs > template.maxMobs) {
    diags.error(
      'MOB_BUDGET',
      ptr('encounters'),
      `Total mobs ${totalMobs} exceed the template budget ${template.maxMobs}.`,
    );
  }
  if (totalMobs > template.maxAliveMobs) {
    diags.warning(
      'ALIVE_CAP_NOTE',
      ptr('encounters'),
      `${totalMobs} mobs total; at most ${template.maxAliveMobs} may be alive at once.`,
    );
  }

  if (definition.encounters.length === 0) {
    diags.warning('NO_ENCOUNTERS', ptr('encounters'), 'Map has no regular encounters.');
  }

  const usedMobs = new Set(definition.encounters.flatMap(encounterBatches).map((e) => e.mobId));
  for (const [mobId, override] of Object.entries(definition.combat?.enemyOverrides ?? {})) {
    if (!catalog.mobs[mobId]) {
      diags.error(
        'ENEMY_OVERRIDE_UNKNOWN',
        ptr('combat', 'enemyOverrides', mobId),
        `Unknown mob '${mobId}'.`,
      );
    } else if (!usedMobs.has(mobId)) {
      diags.warning(
        'ENEMY_OVERRIDE_UNUSED',
        ptr('combat', 'enemyOverrides', mobId),
        `Override for '${mobId}' has no encounter.`,
      );
    }
    if (override.resistanceDelta) {
      for (const [type, delta] of Object.entries(override.resistanceDelta)) {
        if (!(DAMAGE_TYPES as readonly string[]).includes(type)) {
          diags.error(
            'RESIST_TYPE_UNKNOWN',
            ptr('combat', 'enemyOverrides', mobId, 'resistanceDelta'),
            `Unknown damage type '${type}'.`,
          );
        }
        if (typeof delta === 'number' && (delta < -0.15 || delta > 0.2)) {
          diags.error(
            'RESIST_DELTA_CAP',
            ptr('combat', 'enemyOverrides', mobId, 'resistanceDelta', type),
            'Resistance delta outside -15..+20 percentage points.',
          );
        }
      }
    }
  }

  if (definition.combat && definition.combat.boss) {
    const a = definition.boss;
    const b = definition.combat.boss;
    if (
      a.archetypeId !== b.archetypeId ||
      a.arenaId !== b.arenaId ||
      a.selectedAbilityIds.join(',') !== b.selectedAbilityIds.join(',')
    ) {
      diags.error(
        'BOSS_BLOCK_MISMATCH',
        ptr('combat', 'boss'),
        'Top-level boss block and combat.boss disagree.',
        'Copy the same archetype, arena and three ability ids.',
      );
    }
    if (definition.combat.combatRulesetVersion !== catalog.combatRulesetVersion) {
      diags.warning(
        'RULESET_VERSION',
        ptr('combat', 'combatRulesetVersion'),
        `Ruleset '${definition.combat.combatRulesetVersion}' differs from catalog '${catalog.combatRulesetVersion}'.`,
      );
    }
    if (definition.combat.rewardProposalId) {
      const proposal = catalog.rewards[definition.combat.rewardProposalId];
      if (!proposal) {
        diags.error(
          'REWARD_PROPOSAL_UNKNOWN',
          ptr('combat', 'rewardProposalId'),
          `Unknown reward proposal '${definition.combat.rewardProposalId}'.`,
        );
      } else if (proposal.tier !== definition.rewardTier) {
        diags.warning(
          'REWARD_TIER_MISMATCH',
          ptr('combat', 'rewardProposalId'),
          `Proposal tier '${proposal.tier}' differs from rewardTier '${definition.rewardTier}'.`,
        );
      }
    }
  }

  // ---- boss loadout ----
  const arena = template.arenas.find((a) => a.id === definition.boss.arenaId);
  if (!arena) {
    diags.error(
      'ARENA_UNKNOWN',
      ptr('boss', 'arenaId'),
      `Unknown arena '${definition.boss.arenaId}' for template '${template.id}'.`,
    );
  }
  const archetype = catalog.bosses[definition.boss.archetypeId];
  if (!archetype) {
    diags.error(
      'BOSS_UNKNOWN',
      ptr('boss', 'archetypeId'),
      `Unknown boss archetype '${definition.boss.archetypeId}'.`,
    );
  } else {
    const selected = definition.boss.selectedAbilityIds;
    if (new Set(selected).size !== 3) {
      diags.error(
        'BOSS_LOADOUT_DUPLICATE',
        ptr('boss', 'selectedAbilityIds'),
        'The boss loadout must contain three distinct ability ids.',
      );
    }
    for (let i = 0; i < selected.length; i++) {
      const abilityId = selected[i]!;
      const ability = archetype.abilities.find((a) => a.abilityId === abilityId);
      if (!ability) {
        diags.error(
          'BOSS_ABILITY_NOT_IN_POOL',
          ptr('boss', 'selectedAbilityIds', i),
          `Ability '${abilityId}' is not part of '${archetype.id}' (pool of 9).`,
          `Allowed: ${archetype.abilities.map((a) => a.abilityId).join(', ')}`,
        );
        continue;
      }
      const override = definition.boss.damageOverrides[abilityId];
      if (override && !ability.allowedDamageTypes.includes(override)) {
        diags.error(
          'BOSS_DAMAGE_OVERRIDE_DENIED',
          ptr('boss', 'damageOverrides', abilityId),
          `Damage type '${override}' is not compatible with '${abilityId}'.`,
          `Allowed: ${ability.allowedDamageTypes.join(', ')}`,
        );
      }
      if (!override) {
        diags.info(
          'BOSS_DAMAGE_DEFAULT',
          ptr('boss', 'damageOverrides', abilityId),
          `No override for '${abilityId}'; default '${ability.allowedDamageTypes[0]}' will be used.`,
        );
      }
    }
    for (const key of Object.keys(definition.boss.damageOverrides)) {
      if (!selected.includes(key)) {
        diags.error(
          'BOSS_DAMAGE_OVERRIDE_ORPHAN',
          ptr('boss', 'damageOverrides', key),
          `Damage override '${key}' does not match a selected ability.`,
        );
      }
    }

    const selectedEntries = selected
      .map((id) => archetype.abilities.find((a) => a.abilityId === id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    const hasCounterplay = selectedEntries.some((entry) => {
      const skill = catalog.skills[entry.skillId];
      const avoidance = skill?.hit?.avoidance;
      return avoidance === 'dodgeableStrike' || avoidance === 'dodgeableProjectile';
    });
    if (selectedEntries.length === 3 && !hasCounterplay) {
      diags.error(
        'BOSS_NO_COUNTERPLAY',
        ptr('boss', 'selectedAbilityIds'),
        'All three selected abilities are guaranteed-area hazards; the player has no dodge/strike counterplay.',
        'Include at least one dodgeable strike or projectile ability.',
      );
    }
  }

  // ---- map rules ----
  const rules = definition.combat?.mapRules ?? [];
  const ruleBudget = rules.reduce(
    (sum, rule) => sum + (catalog.mapRules[rule.ruleId]?.budgetCost ?? 0),
    0,
  );
  if (ruleBudget > MAX_RULE_BUDGET) {
    diags.error(
      'RULE_BUDGET',
      ptr('combat', 'mapRules'),
      `Rule budget ${ruleBudget} exceeds ${MAX_RULE_BUDGET}.`,
    );
  }
  const seenRules = new Set<string>();
  for (let i = 0; i < rules.length; i++) {
    const instance = rules[i]!;
    const base = ptr('combat', 'mapRules', i);
    const ruleDef = catalog.mapRules[instance.ruleId];
    if (!ruleDef) {
      diags.error('RULE_UNKNOWN', `${base}/ruleId`, `Unknown map rule '${instance.ruleId}'.`);
      continue;
    }
    if (!ruleDef.repeatable && seenRules.has(instance.ruleId)) {
      diags.error('RULE_DUPLICATE', `${base}/ruleId`, `Rule '${instance.ruleId}' cannot repeat.`);
    }
    seenRules.add(instance.ruleId);
    if (instance.version !== ruleDef.version) {
      diags.error(
        'RULE_VERSION',
        `${base}/version`,
        `Rule '${instance.ruleId}' supports version ${ruleDef.version}, got ${instance.version}.`,
      );
    }
    const known = new Set(ruleDef.params.map((p) => p.name));
    for (const name of Object.keys(instance.parameters)) {
      if (!known.has(name)) {
        diags.error(
          'RULE_PARAM_UNKNOWN',
          `${base}/parameters/${name}`,
          `Unknown parameter '${name}'.`,
        );
      }
    }
    for (const param of ruleDef.params) {
      const value = instance.parameters[param.name];
      if (value === undefined) {
        diags.error(
          'RULE_PARAM_MISSING',
          `${base}/parameters/${param.name}`,
          `Missing parameter '${param.name}'.`,
        );
        continue;
      }
      if (!Number.isFinite(value)) {
        diags.error(
          'RULE_PARAM_FINITE',
          `${base}/parameters/${param.name}`,
          `Parameter '${param.name}' must be finite.`,
        );
        continue;
      }
      if (param.kind === 'int' && !Number.isInteger(value)) {
        diags.error(
          'RULE_PARAM_INT',
          `${base}/parameters/${param.name}`,
          `Parameter '${param.name}' must be an integer.`,
        );
      }
      if (value < param.min || value > param.max) {
        diags.error(
          'RULE_PARAM_RANGE',
          `${base}/parameters/${param.name}`,
          `Parameter '${param.name}' outside ${param.min}..${param.max}.`,
        );
      }
    }
    if (instance.ruleId === 'hazard_periodic_pulse') {
      const cx = instance.parameters.centerX;
      const cz = instance.parameters.centerZ;
      if (typeof cx === 'number' && typeof cz === 'number' && !inside(cx, cz, 0)) {
        diags.error(
          'RULE_HAZARD_OUT_OF_BOUNDS',
          `${base}/parameters`,
          'Hazard center outside the map bounds.',
        );
      }
      if (typeof cx === 'number' && typeof cz === 'number') {
        const distSpawn = Math.hypot(cx - spawnX, cz - spawnZ);
        if (distSpawn < (instance.parameters.radius ?? 0) + PLAYER_RADIUS) {
          diags.error(
            'RULE_HAZARD_AT_SPAWN',
            `${base}/parameters`,
            'Periodic hazard overlaps the spawn point; players may be hit before moving.',
          );
        }
      }
    }
  }

  // ---- reachability ----
  const intactSources = sources;
  const intactObstacles = obstaclesOf(intactSources);
  const nav = NavGrid.build(bounds, NAV_CELL, intactObstacles, PLAYER_RADIUS);
  if (nav.isBlockedCell(nav.worldToCell(spawnX, spawnZ).col, nav.worldToCell(spawnX, spawnZ).row)) {
    diags.error('SPAWN_BLOCKED', ptr('spawn', 'position'), 'Spawn cell is not walkable.');
  }
  const mask = nav.reachableFrom(spawnX, spawnZ);
  if (template.exploration) {
    const gate = template.arenaGates.find(
      (candidate) => candidate.arenaId === definition.boss.arenaId,
    );
    const closedGate: AabbObstacle | undefined = gate
      ? {
          id: 'closed-arena-gate',
          kind: 'box',
          minX: gate.x - gate.width / 2,
          maxX: gate.x + gate.width / 2,
          minZ: gate.z - gate.depth / 2,
          maxZ: gate.z + gate.depth / 2,
          height: gate.height,
          blocksNav: true,
          blocksProjectiles: true,
          blocksLineOfSight: true,
          destructible: false,
          broken: false,
        }
      : undefined;
    if (closedGate) nav.setObstacleBlocked(closedGate, true, PLAYER_RADIUS);
    const outsideArena = nav.reachableFrom(spawnX, spawnZ);
    const reachable = ({ x, z }: { x: number; z: number }) => {
      const cell = nav.worldToCell(x, z);
      return outsideArena[cell.row * nav.cols + cell.col] === 1;
    };
    if (!reachable(template.exploration.bossApproach))
      diags.error(
        'CHECKPOINT_UNREACHABLE',
        '/placements',
        'The checkpoint before the arena must be reachable with the gate closed.',
      );
    const positions = placeResidents(definition, catalog, template.spawnZones, intactObstacles);
    for (const [index, encounter] of definition.encounters.entries()) {
      const points = positions.get(encounter.id);
      if (points && (points.length !== encounterCount(encounter) || !points.every(reachable)))
        diags.error(
          'RESIDENT_SPAWN_BLOCKED',
          ptr('encounters', index),
          'Each resident needs a clear position reachable before the arena opens.',
        );
    }
    if (closedGate) nav.setObstacleBlocked(closedGate, false, PLAYER_RADIUS);
  }
  const exitReachable = nav.isPointReachable(mask, exitX, exitZ, 1);
  const arenaReachable = arena ? nav.isPointReachable(mask, arena.x, arena.z, 2) : false;
  const zoneReach: Record<string, boolean> = {};
  for (const zone of template.spawnZones) {
    zoneReach[zone.id] = nav.isPointReachable(mask, zone.x, zone.z, 2);
  }
  if (!exitReachable) {
    diags.error(
      'EXIT_UNREACHABLE',
      ptr('exit', 'position'),
      'The exit is not reachable from the spawn with the current geometry.',
      'Move blocking placements or open a corridor.',
    );
  }
  if (arena && !arenaReachable) {
    diags.error(
      'ARENA_UNREACHABLE',
      ptr('boss', 'arenaId'),
      `Arena '${arena.id}' is not reachable from the spawn.`,
    );
  }
  for (const [zoneId, reachable] of Object.entries(zoneReach)) {
    if (!reachable) {
      diags.error(
        'SPAWN_ZONE_UNREACHABLE',
        ptr('encounters'),
        `Spawn zone '${zoneId}' is not reachable from the spawn.`,
      );
    }
  }

  const destructibles = intactObstacles.filter((o) => o.destructible);
  if (destructibles.length > 0) {
    const brokenIds = new Set(destructibles.map((o) => o.id));
    const brokenNav = NavGrid.build(
      bounds,
      NAV_CELL,
      obstaclesOf(intactSources, brokenIds),
      PLAYER_RADIUS,
    );
    const brokenMask = brokenNav.reachableFrom(spawnX, spawnZ);
    const exitBroken = brokenNav.isPointReachable(brokenMask, exitX, exitZ, 1);
    const arenaBroken = arena ? brokenNav.isPointReachable(brokenMask, arena.x, arena.z, 2) : false;
    const hasBreakableRule = rules.some((r) => r.ruleId === 'breakable_cover');
    if (hasBreakableRule && (!exitBroken || !arenaBroken)) {
      diags.error(
        'BREAKABLE_COVER_UNREACHABLE',
        ptr('combat', 'mapRules'),
        'Destroying all destructibles must still leave the exit and arena reachable.',
      );
    }
    if (!hasBreakableRule) {
      diags.info(
        'DESTRUCTIBLES_NO_RULE',
        ptr('placements'),
        'Destructibles present without the breakable_cover rule; they are ordinary breakable props.',
      );
    }
    for (const destructible of destructibles) {
      if (destructible.kind === 'box') {
        if (circleOverlapsObstacle(spawnX, spawnZ, PLAYER_RADIUS, destructible)) {
          diags.error(
            'SPAWN_OBSTRUCTED',
            ptr('spawn', 'position'),
            'Spawn overlaps a destructible obstacle.',
          );
        }
      }
    }
  }

  const hazards = assessHazardCoverage(definition, catalog);
  if (hazards && hazards.safeAreaPct < MIN_SAFE_AREA_PCT) {
    diags.error(
      'HAZARD_COVERAGE',
      ptr('boss', 'selectedAbilityIds'),
      `Selected boss abilities leave only ${Math.round(hazards.safeAreaPct * 100)}% of the arena safe; minimum is ${MIN_SAFE_AREA_PCT * 100}%.`,
      'Replace one area-denial ability with a dodgeable strike/projectile.',
    );
  }

  let totalHp = 0;
  for (const encounter of definition.encounters) {
    for (const batch of encounterBatches(encounter)) {
      const mob = catalog.mobs[batch.mobId];
      if (mob?.stats)
        totalHp +=
          mob.stats.maxHp *
          (encounter.healthMultiplier ??
            definition.combat?.enemyOverrides[batch.mobId]?.healthMultiplier ??
            1) *
          batch.count;
    }
  }
  if (archetype) totalHp += archetype.stats.maxHp * (definition.boss.healthMultiplier ?? 1);
  if (totalHp > HARD_HP_BUDGET) {
    diags.error(
      'HP_BUDGET_HARD',
      ptr('encounters'),
      `Total effective HP ${Math.round(totalHp)} exceeds hard budget ${HARD_HP_BUDGET}.`,
    );
  } else if (totalHp > SOFT_HP_BUDGET) {
    diags.warning(
      'HP_BUDGET_SOFT',
      ptr('encounters'),
      `Total effective HP ${Math.round(totalHp)} exceeds soft budget ${SOFT_HP_BUDGET}.`,
    );
  }

  const errors = diags.items.filter((d) => d.severity === 'error').length;
  const valid = errors === 0;
  const reachability: ReachabilityReport = {
    exitReachable,
    arenaReachable,
    spawnZonesReachable: zoneReach,
    checkedCells: nav.cols * nav.rows,
  };
  const difficulty = assessDifficulty(definition, catalog, valid);

  return {
    valid,
    diagnostics: diags.items,
    reachability,
    hazards,
    difficulty,
  };
}

/** Stable hash over the authored definition and the catalog it was checked against. */
export function dungeonRevisionHash(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): string {
  return hashData({ definition, catalogHash: catalog.catalogHash, schemaVersion: 1 });
}

export function contentHashOf(definition: DungeonDefinitionV1): string {
  return hashData(definition);
}
