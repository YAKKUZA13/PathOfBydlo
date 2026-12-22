import {
  ATTEMPTS_PER_RUN,
  encounterCount,
  encounterBatches,
  templateForDungeon,
  type CompiledBoss,
  type CompiledDungeon,
  type CompiledEncounter,
  type ContentCatalog,
  type DamageType,
  type DungeonDefinitionV1,
  type ValidationDiagnostic,
} from '@arpg/game-domain';
import { buildObstacleSources, obstaclesOf, placeResidents } from './geometry';
import { contentHashOf, dungeonRevisionHash, validateDungeon } from './validation';

export class DungeonValidationError extends Error {
  constructor(
    readonly diagnostics: readonly ValidationDiagnostic[],
    message = 'Dungeon failed validation',
  ) {
    super(message);
    this.name = 'DungeonValidationError';
  }
}

function resolveBoss(definition: DungeonDefinitionV1, catalog: ContentCatalog): CompiledBoss {
  const archetype = catalog.bosses[definition.boss.archetypeId];
  if (!archetype)
    throw new DungeonValidationError([
      {
        code: 'BOSS_UNKNOWN',
        jsonPointer: '/boss/archetypeId',
        severity: 'error',
        message: `Unknown boss archetype '${definition.boss.archetypeId}'.`,
      },
    ]);
  const combatBoss = definition.combat?.boss;
  const abilities = definition.boss.selectedAbilityIds.map((abilityId) => {
    const entry = archetype.abilities.find((a) => a.abilityId === abilityId);
    if (!entry) {
      throw new DungeonValidationError([
        {
          code: 'BOSS_ABILITY_NOT_IN_POOL',
          jsonPointer: '/boss/selectedAbilityIds',
          severity: 'error',
          message: `Ability '${abilityId}' is not in the archetype pool.`,
        },
      ]);
    }
    const override =
      definition.boss.damageOverrides[abilityId] ??
      combatBoss?.damageOverrides[abilityId] ??
      entry.allowedDamageTypes[0] ??
      'physical';
    if (!entry.allowedDamageTypes.includes(override)) {
      throw new DungeonValidationError([
        {
          code: 'BOSS_DAMAGE_OVERRIDE_DENIED',
          jsonPointer: `/boss/damageOverrides/${abilityId}`,
          severity: 'error',
          message: `Damage type '${override}' is not allowed for '${abilityId}'.`,
        },
      ]);
    }
    return {
      abilityId,
      skillId: entry.skillId,
      damageType: override as DamageType,
      entry,
    };
  });

  return {
    archetypeId: archetype.id,
    arenaId: definition.boss.arenaId,
    abilityIds: [
      definition.boss.selectedAbilityIds[0],
      definition.boss.selectedAbilityIds[1],
      definition.boss.selectedAbilityIds[2],
    ],
    abilities,
    healthMultiplier: definition.boss.healthMultiplier ?? 1,
    damageMultiplier: definition.boss.damageMultiplier ?? 1,
    speedMultiplier: definition.boss.speedMultiplier ?? 1,
    resistanceDelta: definition.boss.resistanceDelta ?? {},
    ai: archetype.ai,
    poolAbilityIds: archetype.abilities.map((a) => a.abilityId),
  };
}

/**
 * Deterministic compile: author JSON + approved catalog -> gameplay contract.
 * Published revisions pin the resulting revision hash and catalog hash.
 */
export function compileDungeon(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): CompiledDungeon {
  const validation = validateDungeon(definition, catalog);
  if (!validation.valid) {
    throw new DungeonValidationError(validation.diagnostics);
  }
  const template = templateForDungeon(definition, catalog);
  if (!template) throw new Error('Template disappeared during compile');
  const sources = buildObstacleSources(definition, catalog);
  const exploration = template.exploration;
  const residentPositions = exploration
    ? placeResidents(definition, catalog, template.spawnZones, obstaclesOf(sources))
    : undefined;

  const encounters: CompiledEncounter[] = definition.encounters.map((encounter) => {
    const zone = template.spawnZones.find((z) => z.id === encounter.spawnZoneId)!;
    const tuning = (mobId: string) => {
      const override = definition.combat?.enemyOverrides[mobId];
      return {
        damageType: override?.damageType,
        healthMultiplier: encounter.healthMultiplier ?? override?.healthMultiplier ?? 1,
        damageMultiplier: encounter.damageMultiplier ?? override?.damageMultiplier ?? 1,
        speedMultiplier: encounter.speedMultiplier ?? override?.speedMultiplier ?? 1,
        resistanceDelta: override?.resistanceDelta ?? {},
      };
    };
    return {
      encounterId: encounter.id,
      mobId: encounter.mobId,
      ...tuning(encounter.mobId),
      count: encounterCount(encounter),
      ...(encounter.reinforcements?.length
        ? {
            batches: encounterBatches(encounter)
              .sort((a, b) => a.delayTicks - b.delayTicks)
              .map((b) => ({ ...b, ...tuning(b.mobId) })),
          }
        : {}),
      spawnZoneId: encounter.spawnZoneId,
      spawnZone: { x: zone.x, z: zone.z, radius: zone.radius },
      ...(exploration && {
        initialPositions: residentPositions!.get(encounter.id)!,
        optional: exploration.optionalSpawnZoneIds.includes(zone.id),
      }),
    };
  });

  const boss = resolveBoss(definition, catalog);

  const difficulty = validation.difficulty!;
  const compiled: CompiledDungeon = {
    schemaVersion: 1,
    id: definition.id,
    revision: definition.revision,
    title: definition.title,
    authorId: definition.authorId,
    templateId: definition.templateId,
    ...(exploration && { exploration }),
    themeId: template.themeId,
    floorY: template.floorY,
    bounds: { ...template.bounds },
    spawn: { x: definition.spawn.position[0], z: definition.spawn.position[2] },
    exit: { x: definition.exit.position[0], z: definition.exit.position[2] },
    obstacles: sources.map((s) => s.compiled),
    spawnZones: template.spawnZones.map((z) => ({ id: z.id, x: z.x, z: z.z, radius: z.radius })),
    arenas: template.arenas.map((a) => ({ id: a.id, x: a.x, z: a.z, radius: a.radius })),
    encounters,
    boss,
    mapRules: (definition.combat?.mapRules ?? []).map((rule) => ({
      ruleId: rule.ruleId,
      version: rule.version,
      parameters: { ...rule.parameters },
    })),
    rewardTier: definition.rewardTier,
    catalogHash: catalog.catalogHash,
    contentHash: contentHashOf(definition),
    dungeonRevisionHash: dungeonRevisionHash(definition, catalog),
    difficulty,
    attemptsPerRun: ATTEMPTS_PER_RUN,
    maxAliveMobs: template.maxAliveMobs,
  };
  return compiled;
}

export function compileDungeonOrDiagnostics(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): { readonly compiled?: CompiledDungeon; readonly diagnostics: readonly ValidationDiagnostic[] } {
  const validation = validateDungeon(definition, catalog);
  if (!validation.valid) return { diagnostics: validation.diagnostics };
  return { compiled: compileDungeon(definition, catalog), diagnostics: validation.diagnostics };
}
