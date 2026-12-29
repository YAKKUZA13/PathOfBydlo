import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { generateDungeon } from '@arpg/game-dungeon';

it('binds knight review to the supplied dungeon and fails closed on invalid levels', () => {
  const dir = mkdtempSync(join(tmpdir(), 'knight-dungeon-'));
  const file = join(dir, 'level.json');
  const run = (source: string, status: number) => {
    writeFileSync(file, source);
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/knight-asset-review.ts',
        'assets/characters/knight.json',
        '--dungeon',
        file,
      ],
      { encoding: 'utf8' },
    );
    expect(result.status, result.stderr).toBe(status);
    return JSON.parse(result.stdout);
  };
  try {
    const draft = generateDungeon({ seed: 17, theme: 'glacier' }, CONTENT_CATALOG);
    if (!draft.ok) throw new Error(JSON.stringify(draft.diagnostics));
    const source = JSON.stringify(draft.definition) + '\n';
    expect(run(source, 0)).toMatchObject({
      ok: true,
      dungeon: {
        seed: 17,
        sha256: createHash('sha256').update(source).digest('hex'),
        dungeonRevisionHash: draft.compiled.dungeonRevisionHash,
      },
    });
    expect(run('{', 1)).toMatchObject({
      ok: false,
      stage: 'dungeon',
      issues: [{ code: 'InvalidDungeonJson' }],
    });
    expect(run(JSON.stringify({ ...draft.definition, templateId: 'missing' }), 1)).toMatchObject({
      ok: false,
      stage: 'dungeon',
      issues: expect.arrayContaining([expect.objectContaining({ severity: 'error' })]),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
