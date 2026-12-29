import { z } from 'zod';
import {
  hashData,
  type CompiledDungeon,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type PlacementV1,
  type ReachabilityReport,
  type SpawnZoneDefinition,
  type ValidationDiagnostic,
} from '@arpg/game-domain';
import { DungeonValidationError } from './compile';
import { EXPEDITION_THEMES, generateExpedition } from './expedition';
import { parseValidateCompile } from './pipeline';
import { dungeonDefinitionSchema, pathToPointer } from './schema';
import { MAX_DIFFICULTY_BUDGET } from './validation';

/** Parameters for a local draft. Only the normal V1 definition is serialized. */
export const dungeonRequestSchema = z.strictObject({
  seed: dungeonDefinitionSchema.shape.environment.shape.seed,
  theme: z.enum(Object.keys(EXPEDITION_THEMES) as (keyof typeof EXPEDITION_THEMES)[]),
  templateId: z
    .enum(['crypt-small-v1', 'crypt-wide-v1', 'crypt-long-v1'])
    .default('crypt-small-v1'),
  title: z.string().trim().min(1).max(80).optional(),
  encounterCount: z.int().min(1).max(4).default(3),
  packSize: z.int().min(1).max(6).optional(),
  maxBudget: z.number().positive().max(MAX_DIFFICULTY_BUDGET).optional(),
});

export type DungeonRequest = z.input<typeof dungeonRequestSchema>;

export type DungeonGenerationResult =
  | {
      ok: true;
      definition: DungeonDefinitionV1;
      compiled: CompiledDungeon;
      reachability: ReachabilityReport;
      diagnostics: readonly ValidationDiagnostic[];
    }
  | { ok: false; diagnostics: readonly ValidationDiagnostic[] };

function failure(code: string, jsonPointer: string, message: string): DungeonGenerationResult {
  return { ok: false, diagnostics: [{ severity: 'error', code, jsonPointer, message }] };
}

function composeDraft(
  request: z.output<typeof dungeonRequestSchema>,
  catalog: ContentCatalog,
): DungeonDefinitionV1 {
  const { seed, theme, templateId, encounterCount, packSize } = request;
  const template = catalog.templates[templateId]!;
  const { dungeon } = generateExpedition(seed, catalog, theme);
  const rooms = dungeon.expedition!.rooms.filter((room) => room.kind === 'combat');
  const placements: PlacementV1[] = [];
  const spawnZones: SpawnZoneDefinition[] = [];

  // The expedition's temporary template is unavailable to UGC readers. Fold its
  // first packs into the two pre-arena halls, leaving the central doors clear.
  const firstHallCount = Math.max(1, Math.floor(encounterCount / 2));
  const encounters = dungeon.encounters.slice(0, encounterCount).map((pack, i) => {
    const room = rooms[i]!;
    const first = i < firstHallCount;
    const hallStart = first ? 0 : firstHallCount;
    const paired = (first ? firstHallCount : encounterCount - firstHallCount) === 2;
    const anchor = template.spawnZones[first ? 0 : 1]!;
    const side = rooms[hallStart]!.z < 0 ? -1 : 1;
    const facing = i === hallStart ? side : -side;
    const x = anchor.x + (room.width - 16) / 4;
    const z = facing * (paired ? 5 + (room.depth - 10) / 8 : 1);
    const radius = Math.min(3.5, room.depth / 4);
    spawnZones.push({ id: room.id, x, z, radius });

    const flank = (room.landmark?.x ?? room.x) < room.x ? -1 : 1;
    const outer = z + facing * (radius + 2);
    const add = (prefabId: string, px: number, pz: number, rotationY: 0 | 90 = 0) =>
      placements.push({
        id: `${room.id}-${placements.length}`,
        prefabId,
        position: [px, template.floorY, pz],
        rotationY,
      });
    add('crypt-pillar-01', x + flank * 3, outer);
    add('crypt-brazier', x - flank * 3, outer);
    add('stone-barricade', x, paired ? outer : -outer, room.width > 16 ? 90 : 0);
    return {
      id: pack.encounterId,
      spawnZoneId: room.id,
      mobId: pack.mobId,
      count: packSize ?? pack.count,
    };
  });

  const title = request.title ?? dungeon.title;
  const { startPoint, exitPoint, floorY } = template;
  return {
    schemaVersion: 1,
    id: `agent-${theme}-${seed}-${hashData({ templateId, title, encounters })}`,
    revision: 1,
    title,
    authorId: 'agent',
    templateId,
    environment: { seed, themeId: template.themeId },
    spawn: { position: [startPoint.x, floorY, startPoint.z] },
    exit: { position: [exitPoint.x, floorY, exitPoint.z] },
    placements,
    spawnZones,
    encounters,
    // Use V1 defaults for tuning. Internal expedition multipliers can fall outside UGC ranges.
    boss: {
      archetypeId: dungeon.boss.archetypeId,
      selectedAbilityIds: dungeon.boss.abilityIds,
      arenaId: template.arenas[0]!.id,
      damageOverrides: {},
    },
    rewardTier: 'standard',
  };
}

export function generateDungeon(input: unknown, catalog: ContentCatalog): DungeonGenerationResult {
  const parsed = dungeonRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      diagnostics: parsed.error.issues.flatMap((issue) => {
        const paths =
          issue.code === 'unrecognized_keys'
            ? issue.keys.map((key) => [...issue.path, key])
            : [issue.path];
        return paths.map((path) => ({
          severity: 'error' as const,
          code: `REQUEST_${issue.code.toUpperCase()}`,
          jsonPointer: pathToPointer(path),
          message: issue.message,
        }));
      }),
    };
  }
  const request = parsed.data;
  if (!catalog.templates[request.templateId])
    return failure('TEMPLATE_UNKNOWN', '/templateId', 'Template is missing from this catalog.');

  let draft: DungeonDefinitionV1;
  try {
    draft = composeDraft(request, catalog);
  } catch (error) {
    if (error instanceof DungeonValidationError)
      return { ok: false, diagnostics: error.diagnostics };
    return failure('GENERATION_FAILED', '', error instanceof Error ? error.message : String(error));
  }

  const { parsed: result, compiled, validation } = parseValidateCompile(draft, catalog);
  if (!result.definition || !compiled || !validation?.reachability)
    return { ok: false, diagnostics: validation?.diagnostics ?? result.diagnostics };

  const { budget, maxBudget } = compiled.difficulty;
  const limit = request.maxBudget ?? maxBudget;
  if (budget > limit)
    return failure(
      'DIFFICULTY_BUDGET',
      '/maxBudget',
      `Difficulty budget ${budget} exceeds ${limit}. Reduce packSize or encounterCount.`,
    );

  return {
    ok: true,
    definition: result.definition,
    compiled,
    reachability: validation.reachability,
    diagnostics: validation.diagnostics,
  };
}
