import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { reviewKnightAsset } from '../src/presentation/knight-review';
import { combatClip } from '../src/presentation/combat-visuals';

const source = readFileSync('assets/characters/knight.json', 'utf8');
function review(change: (recipe: CharacterRecipeV1) => void) {
  const recipe: CharacterRecipeV1 = JSON.parse(source);
  change(recipe);
  return reviewKnightAsset(JSON.stringify(recipe));
}

describe('local knight review', () => {
  it('accepts the shipped model and renamed joints without optional ornament sockets or watch', () => {
    expect(reviewKnightAsset(source).ok).toBe(true);
    const candidate = review((recipe) => {
      recipe.clips = recipe.clips.filter((c) => c.id !== 'watch');
      recipe.clips.find((c) => c.id === 'die')!.id = 'death';
      recipe.sockets = recipe.sockets.filter((s) => s.id !== 'helmet-top');
      recipe.parts.find((p) => p.id === 'torso')!.id = 'chest';
      for (const part of recipe.parts) if (part.parent === 'torso') part.parent = 'chest';
      for (const clip of recipe.clips)
        for (const track of clip.tracks) if (track.part === 'torso') track.part = 'chest';
    });
    expect(candidate.issues).toEqual([]);
    expect(candidate.ok).toBe(true);
  });

  it('preserves engine diagnostics for broken JSON, references and compilation budgets', () => {
    expect(reviewKnightAsset('{')).toMatchObject({
      ok: false,
      stage: 'engine',
      issues: [{ code: 'InvalidJson' }],
    });
    expect(
      review((r) => {
        r.sockets[0]!.part = 'missing';
      }),
    ).toMatchObject({
      stage: 'engine',
      issues: [{ path: '/sockets/0/part', code: 'UnknownPart' }],
    });
    expect(
      review((r) => {
        r.budget.maxVoxels = 1;
      }),
    ).toMatchObject({
      stage: 'engine',
      issues: [{ path: '/budget/maxVoxels', code: 'VoxelBudget' }],
    });
  });

  it('reports all missing role bindings in an engine-valid recipe', () => {
    const result = review((r) => {
      r.id = 'other';
      r.parts.find((p) => p.id === 'greatsword')!.id = 'sword';
      for (const part of r.parts) if (part.parent === 'greatsword') part.parent = 'sword';
      r.sockets = [];
      r.clips = [];
    });
    expect(result.stage).toBe('knight');
    expect(result.ok).toBe(false);
    const knight = CONTENT_CATALOG.classes.knight!;
    const skills = [knight.basicSkillId, ...knight.defaultSkillIds];
    const actions = skills.map((id) =>
      combatClip(
        { kind: 'player', archetypeId: 'knight' },
        'knight',
        CONTENT_CATALOG.skills[id],
        id,
      ),
    );
    for (const [path, code, ids] of [
      ['/id', 'RoleId', ['knight']],
      ['/parts', 'MissingPart', ['greatsword']],
      ['/sockets', 'MissingSocket', ['grip', 'blade-tip', 'hand_l', 'hand_r']],
      [
        '/clips',
        'MissingClip',
        ['idle', 'walk', 'charge', 'dodge', 'hurt', 'die', 'cast', ...actions],
      ],
    ] as const)
      for (const id of ids)
        expect(result.issues).toContainEqual({
          path,
          code,
          message: expect.stringContaining("'" + id + "'"),
        });
  });

  it('rejects detached blade landmarks, wrong loop and unsynchronized action duration', () => {
    const result = review((r) => {
      r.sockets.find((s) => s.id === 'blade-tip')!.part = 'helmet';
      r.sockets.find((s) => s.id === 'grip')!.part = 'left-leg';
      r.clips.find((c) => c.id === 'charge')!.loop = false;
      r.clips.find((c) => c.id === 'knight-cut')!.duration = 1.2;
    });
    expect(result.stage).toBe('knight');
    expect(result.issues.map((i) => i.code)).toEqual([
      'DetachedTip',
      'DetachedGrip',
      'ClipLoop',
      'CombatTiming',
    ]);
  });

  it('identifies a stationary leg even when the cape and sword move', () => {
    const result = review((r) => {
      const charge = r.clips.find((c) => c.id === 'charge')!;
      charge.tracks = charge.tracks.filter(
        (t) => !['left-leg', 'left-shin', 'left-boot'].includes(t.part),
      );
    });
    expect(result.issues).toMatchObject([
      { code: 'FrozenLeg', message: expect.stringContaining('left-leg') },
    ]);
  });

  it('detects a frozen walk, delayed hurt and a strike that moves only cloth', () => {
    const result = review((r) => {
      for (const track of r.clips.find((c) => c.id === 'walk')!.tracks)
        track.keys = track.keys.map((k) => ({ ...track.keys[0]!, time: k.time }));
      const hurt = r.clips.find((c) => c.id === 'hurt')!;
      hurt.duration = 2;
      for (const track of hurt.tracks) for (const key of track.keys) key.time += 1;
      const cut = r.clips.find((c) => c.id === 'knight-cut')!;
      cut.tracks = cut.tracks.filter((t) => t.part === 'left-cloak');
    });
    expect(result.stage).toBe('knight');
    expect(result.issues).toHaveLength(3);
    for (const id of ['walk', 'hurt', 'knight-cut'])
      expect(result.issues).toContainEqual({
        path: expect.stringMatching(/^\/clips\/\d+\/tracks$/),
        code: 'NoMotion',
        message: expect.stringContaining(id),
      });
  });
});

it('hashes the exact local file and refuses a bad role before starting Chromium', () => {
  const directory = mkdtempSync(join(tmpdir(), 'knight-review-'));
  try {
    const file = join(directory, 'candidate.json');
    const bytes = Buffer.from('\uFEFF' + source.replace('"charge"', '"missing-charge"') + '\r\n');
    writeFileSync(file, bytes);
    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/knight-asset-review.ts',
        file,
        '--capture',
        join(directory, 'out'),
      ],
      { encoding: 'utf8' },
    );
    expect(run.status, run.stderr).toBe(1);
    expect(JSON.parse(run.stdout)).toMatchObject({
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
      stage: 'knight',
      issues: [{ code: 'MissingClip', message: "Missing 'charge'" }],
    });
    expect(readFileSync(join(directory, 'out', 'report.json'), 'utf8')).toBe(run.stdout);
    expect(readFileSync(file)).toEqual(bytes);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
