import { z } from 'zod';
import { DAMAGE_TYPES, MAX_REINFORCEMENTS, MAX_REINFORCEMENT_DELAY } from '@arpg/game-domain';

/** Zod v4 strict schema for DungeonDefinitionV1 (SPEC §5.1). */
const slug = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, 'must be a lowercase slug (a-z, 0-9, . _ -)');

const finite = z.number().refine((v) => Number.isFinite(v), 'must be a finite number');

const vec3 = z.tuple([finite, finite, finite]);

const damageType = z.enum(DAMAGE_TYPES);

const tuning = {
  healthMultiplier: finite.min(0.8).max(1.6).optional(),
  damageMultiplier: finite.min(0.8).max(1.35).optional(),
  speedMultiplier: finite.min(0.85).max(1.2).optional(),
};

export const placementSchema = z.strictObject({
  id: slug,
  prefabId: slug,
  position: vec3,
  rotationY: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
});

export const encounterSchema = z.strictObject({
  id: slug,
  reinforcements: z
    .array(
      z.strictObject({
        mobId: slug,
        count: z.number().int().min(1).max(25),
        delayTicks: z.number().int().min(0).max(MAX_REINFORCEMENT_DELAY),
      }),
    )
    .max(MAX_REINFORCEMENTS)
    .optional(),
  mobId: slug,
  count: z.number().int().min(1).max(25),
  spawnZoneId: slug,
  ...tuning,
});

export const bossSelectionSchema = z.strictObject({
  resistanceDelta: z.partialRecord(damageType, finite.min(-0.15).max(0.2)).optional(),
  archetypeId: slug,
  arenaId: slug,
  selectedAbilityIds: z.tuple([slug, slug, slug]),
  damageOverrides: z.record(slug, damageType),
  healthMultiplier: finite.min(0.9).max(1.35).optional(),
  damageMultiplier: finite.min(0.8).max(1.25).optional(),
  speedMultiplier: finite.min(0.85).max(1.15).optional(),
});

export const mapRuleInstanceSchema = z.strictObject({
  ruleId: slug,
  version: z.number().int().min(1).max(99),
  parameters: z.record(z.string().min(1).max(40), finite),
});

export const enemyOverrideSchema = z.strictObject({
  damageType: damageType.optional(),
  healthMultiplier: finite.min(0.8).max(1.6).optional(),
  damageMultiplier: finite.min(0.8).max(1.35).optional(),
  speedMultiplier: finite.min(0.85).max(1.2).optional(),
  resistanceDelta: z.partialRecord(damageType, finite.min(-0.15).max(0.2)).optional(),
});

export const combatRulesSchema = z.strictObject({
  schemaVersion: z.literal(1),
  combatRulesetVersion: z.string().min(1).max(32),
  boss: bossSelectionSchema,
  enemyOverrides: z.record(slug, enemyOverrideSchema),
  mapRules: z.array(mapRuleInstanceSchema).max(8),
  rewardProposalId: slug.optional(),
});

export const dungeonDefinitionSchema = z.strictObject({
  spawnZones: z
    .array(z.strictObject({ id: slug, x: finite, z: finite, radius: finite.min(2).max(5) }))
    .max(6)
    .optional(),
  schemaVersion: z.literal(1),
  id: slug,
  revision: z.number().int().min(1).max(1_000_000),
  title: z.string().min(1).max(80),
  authorId: z.string().min(1).max(64),
  templateId: slug,
  environment: z.strictObject({
    seed: z.number().int().min(0).max(2_147_483_647),
    themeId: slug,
  }),
  placements: z.array(placementSchema).max(400),
  spawn: z.strictObject({ position: vec3 }),
  exit: z.strictObject({ position: vec3 }),
  encounters: z.array(encounterSchema).max(12),
  boss: bossSelectionSchema,
  rewardTier: z.enum(['standard', 'greater', 'cosmetic']),
  combat: combatRulesSchema.optional(),
});

export type ParsedDungeon = z.infer<typeof dungeonDefinitionSchema>;

export function pathToPointer(path: readonly PropertyKey[]): string {
  if (path.length === 0) return '';
  return (
    '/' + path.map((segment) => String(segment).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')
  );
}

export interface SchemaIssue {
  readonly code: string;
  readonly jsonPointer: string;
  readonly message: string;
}

export function parseDungeonSchema(input: unknown): {
  readonly ok: boolean;
  readonly value?: ParsedDungeon;
  readonly issues: readonly SchemaIssue[];
} {
  const result = dungeonDefinitionSchema.safeParse(input);
  if (result.success) return { ok: true, value: result.data, issues: [] };
  const issues: SchemaIssue[] = [];
  for (const issue of result.error.issues) {
    const extended = issue as typeof issue & { keys?: string[] };
    if (issue.code === 'unrecognized_keys' && extended.keys?.length) {
      for (const key of extended.keys) {
        issues.push({
          code: 'SCHEMA_UNRECOGNIZED_KEYS',
          jsonPointer: pathToPointer([...issue.path, key]),
          message: `Unrecognized field '${key}' is not allowed by DungeonDefinitionV1.`,
        });
      }
      continue;
    }
    issues.push({
      code: `SCHEMA_${issue.code.toUpperCase()}`,
      jsonPointer: pathToPointer(issue.path),
      message: issue.message,
    });
  }
  return { ok: false, issues };
}
