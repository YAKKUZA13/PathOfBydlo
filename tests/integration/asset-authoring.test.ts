import { describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { CHARACTER_RECIPES } from '@arpg/game-content';
import { hashString } from '@arpg/game-domain';
import { DEFAULT_PRESENTATION } from '@arpg/game-client';
import {
  editRecipe,
  editStyle,
  sourcePath,
  type RecipeEdit,
  type StyleEdit,
} from '../../apps/web/src/asset-edits';
import { frameSource } from '../../apps/web/frame-source';

const character = 'ash-stalker';
const mob = CHARACTER_RECIPES[character] as CharacterRecipeV1;
const knight = CHARACTER_RECIPES.knight as CharacterRecipeV1;
const wall: StyleEdit = {
  kind: 'wall',
  wall: 'ash-courtyard-v1/gallery-parapet',
  scale: 1.15,
  merlon: 0.45,
};
const blade: RecipeEdit = { kind: 'blade', character: 'knight', scale: [1.45, 1, 1] };
const key: RecipeEdit = {
  kind: 'key',
  character,
  clip: 'idle',
  part: 'spine',
  index: 0,
  delta: [0.3, 0, 0],
};
const box: RecipeEdit = {
  kind: 'box',
  character,
  part: 'head',
  material: 'gold',
  min: [-2, 16, 6],
  max: [2, 18, 10],
};
describe('typed visual edits', () => {
  it('keeps pivots, sockets, the sword grip and all combat events', () => {
    const next = editRecipe(knight, blade).source;
    expect(next.sockets).toEqual(knight.sockets);
    expect(next.clips).toEqual(knight.clips);
    expect(next.parts.map((p) => p.pivot)).toEqual(knight.parts.map((p) => p.pivot));
    expect(next.parts.find((p) => p.id === 'sword-hand')).toEqual(
      knight.parts.find((p) => p.id === 'sword-hand'),
    );
    expect(next.parts.find((p) => p.id === 'greatsword')).not.toEqual(
      knight.parts.find((p) => p.id === 'greatsword'),
    );
  });
  it('keeps loop endpoints together without retiming clips', () => {
    const clip = editRecipe(mob, key).source.clips[0]!;
    const keys = clip.tracks[0]!.keys;
    expect(keys[0]!.rotation).toEqual(keys.at(-1)!.rotation);
    expect(keys[0]!.rotation).not.toEqual(mob.clips[0]!.tracks[0]!.keys[0]!.rotation);
    expect(clip.duration).toBe(mob.clips[0]!.duration);
    expect(clip.events).toEqual(mob.clips[0]!.events);
  });
  it('refuses unattached details, over-budget recipes, invalid keys and unsafe sizes', () => {
    expect(() => editRecipe(mob, { ...box, min: [32, 32, 32], max: [33, 33, 33] })).toThrow(
      /касаться/,
    );
    expect(() => editRecipe({ ...mob, budget: { ...mob.budget, maxVoxels: 10 } }, box)).toThrow();
    expect(() => editRecipe(mob, { ...key, index: 300 })).toThrow();
    expect(() => editRecipe(mob, { ...key, delta: [0, 0, 20] })).toThrow();
    expect(() =>
      editRecipe(mob, { kind: 'resize', character, part: 'head', scale: [0, 1, 1] }),
    ).toThrow();
    expect(() => editStyle(DEFAULT_PRESENTATION, { ...wall, wall: 'missing' })).toThrow();
    expect(() =>
      editStyle(DEFAULT_PRESENTATION, { kind: 'weapon', weapon: 'bow', scale: 10 }),
    ).toThrow();
    expect(() => editStyle(DEFAULT_PRESENTATION, { ...wall, merlon: 2 })).toThrow();
    expect(() => sourcePath({ ...box, character: '../other' })).toThrow();
  });
  it('touches only the requested wall or weapon', () => {
    const next = editStyle(DEFAULT_PRESENTATION, wall).source;
    expect(next.walls[wall.wall]).toEqual([1.15, 0.45]);
    expect(DEFAULT_PRESENTATION.walls[wall.wall]).toEqual([1, 0]);
    expect(next.weapons).toEqual(DEFAULT_PRESENTATION.weapons);
    const gear = editStyle(next, { kind: 'weapon', weapon: 'bow', scale: 1.35 }).source;
    expect(gear.weapons.bow).toBe(1.35);
    expect(gear.walls).toEqual(next.walls);
  });
});
it('confirms only one prepared edit and preserves competing file changes on write and undo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pob-source-'));
  cpSync('assets', join(dir, 'assets'), { recursive: true });
  const server = createServer(frameSource(dir)).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error();
    const origin = 'http://127.0.0.1:' + address.port;
    const post = async (body: object, from = origin) =>
      fetch(origin + '/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Frame-Source': '1', origin: from },
        body: JSON.stringify(body),
      });
    const hash = (v: unknown) => hashString(JSON.stringify(v));
    for (const patch of [blade, wall]) {
      const file = sourcePath(patch),
        path = join(dir, file),
        before = readFileSync(path, 'utf8');
      const original = JSON.parse(before);
      const after =
        patch.kind === 'blade'
          ? editRecipe(original, patch).source
          : editStyle(original, patch).source;
      const input = { action: 'prepare', patch, base: hash(original), result: hash(after) };
      expect((await post(input, 'https://example.com')).status).toBe(403);
      expect((await post({ ...input, result: 'wrong' })).status).toBe(409);
      const plan = await (await post(input)).json();
      expect(plan.file).toBe(file);
      const write = { action: 'write', file, token: plan.token, confirm: true };
      expect((await post({ ...write, confirm: false })).status).toBe(400);
      expect((await post({ ...write, file: 'assets/wrong.json' })).status).toBe(400);
      expect(readFileSync(path, 'utf8')).toBe(before);
      writeFileSync(path, before + ' ');
      expect((await post(write)).status).toBe(409);
      expect(readFileSync(path, 'utf8')).toBe(before + ' ');
      writeFileSync(path, before);
      expect((await post(write)).status).toBe(200);
      expect((await post(write)).status).toBe(409);
      const actual = readFileSync(path, 'utf8');
      expect(JSON.parse(actual)).toEqual(after);
      const undo = { ...write, action: 'undo' };
      writeFileSync(path, actual + ' ');
      expect((await post(undo)).status).toBe(409);
      expect(readFileSync(path, 'utf8')).toBe(actual + ' ');
      writeFileSync(path, actual);
      expect((await post(undo)).status).toBe(200);
      expect(readFileSync(path, 'utf8')).toEqual(before);
      expect((await post(undo)).status).toBe(409);
    }
    const path = join(dir, sourcePath(blade));
    rmSync(path);
    symlinkSync(join(dir, sourcePath(wall)), path);
    expect((await post({ action: 'prepare', patch: blade })).status).toBe(400);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
