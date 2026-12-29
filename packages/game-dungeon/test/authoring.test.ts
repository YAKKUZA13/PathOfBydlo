import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { NavGrid, PLAYER_RADIUS } from '@arpg/game-domain';
import {
  EXPEDITION_THEMES,
  buildObstacleSources,
  generateDungeon,
  obstaclesOf,
  parseValidateCompile,
  type DungeonRequest,
} from '../src';

const example = {
  seed: 42,
  theme: 'glacier',
  title: 'Ледяной дозор',
  encounterCount: 3,
  packSize: 3,
  maxBudget: 80,
} as const;

function generate(request: DungeonRequest) {
  const result = generateDungeon(request, catalog);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result;
}

describe('agent dungeon authoring', () => {
  it.each([
    { seed: 0, theme: 'grove', templateId: 'crypt-small-v1', encounterCount: 1, packSize: 1 },
    { seed: 29, theme: 'furnace', templateId: 'crypt-wide-v1', encounterCount: 2 },
    { ...example, templateId: 'crypt-small-v1' },
    {
      seed: 663118744,
      theme: 'glacier',
      templateId: 'crypt-long-v1',
      encounterCount: 4,
      packSize: 6,
    },
    {
      seed: 2147483647,
      theme: 'grove',
      templateId: 'crypt-small-v1',
      encounterCount: 4,
      packSize: 6,
    },
  ] satisfies DungeonRequest[])('round-trips $theme / $seed in the base catalog', (request) => {
    const { definition, compiled, reachability } = generate(request);
    const json = JSON.stringify(definition);
    expect(JSON.stringify(generate(request).definition)).toBe(json);
    const roundTrip = parseValidateCompile(JSON.parse(json), catalog);
    expect(roundTrip.compiled).toEqual(compiled);
    expect(compiled.catalogHash).toBe(catalog.catalogHash);
    expect(compiled.templateId).toBe(request.templateId);
    expect(compiled.boss.archetypeId).toBe(EXPEDITION_THEMES[request.theme].boss);
    expect(compiled.encounters).toHaveLength(request.encounterCount);
    const template = catalog.templates[request.templateId]!;
    expect(
      compiled.encounters.reduce((n, encounter) => n + encounter.count, 0),
    ).toBeLessThanOrEqual(template.maxMobs);
    for (const pack of compiled.encounters) {
      expect(pack.count).toBeLessThanOrEqual(template.maxAliveMobs);
      if (request.packSize) expect(pack.count).toBe(request.packSize);
      expect(reachability.spawnZonesReachable[pack.spawnZoneId]).toBe(true);
    }
    expect(compiled.difficulty.budget).toBeLessThanOrEqual(compiled.difficulty.maxBudget);
    expect(reachability).toMatchObject({ exitReachable: true, arenaReachable: true });

    // Check the exact cells as well as the validator's proximity checks.
    const nav = NavGrid.build(
      compiled.bounds,
      0.4,
      obstaclesOf(buildObstacleSources(definition, catalog)),
      PLAYER_RADIUS,
    );
    const mask = nav.reachableFrom(compiled.spawn.x, compiled.spawn.z);
    for (const point of [...compiled.spawnZones, ...compiled.arenas, compiled.exit]) {
      const cell = nav.worldToCell(point.x, point.z);
      expect(mask[cell.row * nav.cols + cell.col]).toBe(1);
    }
  });

  it('varies the scene itself with seed, even when the pack size is fixed', () => {
    const first = generate(example).definition;
    const other = generate({ ...example, seed: 123 }).definition;
    expect(first.spawnZones).not.toEqual(other.spawnZones);
    expect(first.placements).not.toEqual(other.placements);
  });

  it.each([0, 42, 123])(
    'honors the exact budget and rejects a smaller limit at seed %i',
    (seed) => {
      const request = { ...example, seed };
      const { compiled } = generate(request);
      const maxBudget = compiled.difficulty.budget;
      expect(generate({ ...request, maxBudget }).compiled).toEqual(compiled);
      const result = generateDungeon({ ...request, maxBudget: maxBudget - 0.01 }, catalog);
      expect(result).toMatchObject({
        ok: false,
        diagnostics: [{ code: 'DIFFICULTY_BUDGET', jsonPointer: '/maxBudget' }],
      });
      expect(result).not.toHaveProperty('definition');
    },
  );

  it.each([
    ['seed', -1],
    ['seed', 2147483648],
    ['seed', 1.5],
    ['seed', '42'],
    ['theme', 'unknown'],
    ['theme', 'constructor'],
    ['templateId', 'expedition-v3-glacier-42'],
    ['encounterCount', 0],
    ['encounterCount', 5],
    ['packSize', 7],
    ['packSize', 1.5],
    ['maxBudget', 0],
    ['maxBudget', 121],
    ['title', '   '],
    ['title', 'x'.repeat(81)],
    ['placements', []],
    ['combat', {}],
  ] as const)('rejects invalid field %s = %j', (field, value) => {
    const result = generateDungeon({ ...example, [field]: value }, catalog);
    expect(result).toMatchObject({
      ok: false,
      diagnostics: [{ severity: 'error', jsonPointer: '/' + field }],
    });
  });

  it('propagates real validation diagnostics and withholds rejected drafts', () => {
    const id = 'crypt-small-v1';
    const result = generateDungeon(example, {
      ...catalog,
      templates: { ...catalog.templates, [id]: { ...catalog.templates[id]!, maxMobs: 2 } },
    });
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'MOB_BUDGET', jsonPointer: '/encounters' }),
    );
    expect(result).not.toHaveProperty('definition');
  });
});

describe('generate-dungeon CLI', () => {
  function run(input: string, ...args: string[]) {
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/generate-dungeon.ts', ...args],
      {
        cwd: fileURLToPath(new URL('../../../', import.meta.url)),
        input,
        encoding: 'utf8',
      },
    );
  }

  it('keeps the V1 document separate from the check report', () => {
    const { status, stdout, stderr } = run(JSON.stringify(example));
    expect(status, stderr).toBe(0);
    const { compiled } = parseValidateCompile(JSON.parse(stdout), catalog);
    expect(compiled?.title).toBe(example.title);
    expect(JSON.parse(stderr)).toMatchObject({
      ok: true,
      dungeonRevisionHash: compiled!.dungeonRevisionHash,
    });
  });

  it.each([
    ['{', 'INVALID_JSON'],
    ['{"seed":42}', 'REQUEST_INVALID_VALUE'],
    [JSON.stringify({ ...example, maxBudget: 1 }), 'DIFFICULTY_BUDGET'],
    ['{}', 'USAGE', '--unknown'],
  ])('produces no partial output for %s', (input, code, ...args) => {
    const { status, stdout, stderr } = run(input, ...args);
    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(JSON.parse(stderr)).toMatchObject({ ok: false, diagnostics: [{ code }] });
  });
});
