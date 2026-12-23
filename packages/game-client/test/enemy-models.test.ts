import { describe, expect, it } from 'vitest';
import { BOSSES, CHARACTER_RECIPES, MOBS } from '@arpg/game-content';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { compileCharacterAsset } from '@voxkera/voxel-core';
import { CHARACTER_TARGET_HEIGHT } from '../src/presentation/characters';
import { combatClip } from '../src/presentation/combat-visuals';

describe('enemy models', () => {
  const enemies = [...Object.values(MOBS), ...Object.values(BOSSES)];
  it('gives each enemy a distinct model', () => {
    expect(new Set(enemies.map((enemy) => enemy.characterId)).size).toBe(enemies.length);
  });
  it.each(enemies)('loads $id with its combat animations', (enemy) => {
    const id = enemy.characterId;
    const recipe = CHARACTER_RECIPES[id] as CharacterRecipeV1;
    expect(recipe.id).toBe(id);
    expect(CHARACTER_TARGET_HEIGHT[id]).toBeGreaterThan(0);
    expect(compileCharacterAsset(recipe).ok).toBe(true);
    const clips = recipe.clips.map((clip) => clip.id);
    const skills = MOBS[enemy.id]?.skillIds;
    const attacks = skills
      ? skills.map((skill) =>
          combatClip({ kind: 'mob', archetypeId: enemy.id }, id, undefined, skill),
        )
      : ['boss-slam', 'boss-sweep', 'boss-ring', 'boss-channel'];
    expect(clips).toEqual(expect.arrayContaining(['idle', 'walk', 'hurt', 'die', ...attacks]));
  });
});
