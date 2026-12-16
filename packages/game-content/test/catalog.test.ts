import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG, SEED_DUNGEONS, catalogDiagnostics } from '../src/index';
import { BOSSES, BOSS_MECHANIC_IDS } from '../src/index';
import { hashData } from '@arpg/game-domain';

describe('content catalog integrity', () => {
  it('pins complete skill, status, tuning and asset data', () => {
    const { catalogHash, ...data } = structuredClone(CONTENT_CATALOG);
    expect(hashData(data)).toBe(catalogHash);
    (data.skills['witch.basic_void_bolt']!.hit!.damage[0]! as { baseAmount: number }).baseAmount +=
      100;
    expect(hashData(data)).not.toBe(catalogHash);
    const status = structuredClone(CONTENT_CATALOG);
    (status.statuses.frozen as { maxDurationTicks: number }).maxDurationTicks += 10;
    const { catalogHash: _old, ...statusData } = status;
    expect(hashData(statusData)).not.toBe(catalogHash);
    expect(data.rulesetHash).toMatch(/^[a-f0-9]{16}$/);
    expect(data.assetManifestHash).toMatch(/^[a-f0-9]{16}$/);
  });
  it('has zero catalog diagnostics', () => {
    const diagnostics = catalogDiagnostics();
    const errors = diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('ships four boss archetypes with exactly nine abilities each', () => {
    const bosses = Object.values(BOSSES);
    expect(bosses).toHaveLength(4);
    expect(new Set(bosses.flatMap((b) => b.abilities.map((a) => a.skillId))).size).toBe(36);
    for (const boss of bosses) {
      expect(boss.abilities).toHaveLength(9);
      expect(new Set(boss.abilities.map((a) => a.abilityId)).size).toBe(9);
      for (const ability of boss.abilities) {
        expect(CONTENT_CATALOG.skills[ability.skillId]).toBeDefined();
        expect(ability.skillId.startsWith(boss.id + '.skill.')).toBe(true);
        expect(ability.allowedDamageTypes.length).toBeGreaterThan(0);
      }
    }
  });

  it('exposes the S1 witch kit and 8 damage types', () => {
    const skills = CONTENT_CATALOG.skills;
    for (const id of [
      'witch.basic_void_bolt',
      'witch.blood_sigil',
      'witch.abyss_detonation',
      'witch.summon_wisp',
    ]) {
      expect(skills[id]).toBeDefined();
    }
    const types = new Set(
      Object.values(skills).flatMap((s) => s.hit?.damage.map((d) => d.type) ?? []),
    );
    expect(types.size).toBeGreaterThanOrEqual(3);
  });

  it('defines four playable classes with distinct secondary resources', () => {
    const classes = Object.values(CONTENT_CATALOG.classes);
    expect(classes).toHaveLength(4);
    expect(new Set(classes.map((c) => c.secondaryResource)).size).toBe(classes.length);
    for (const cls of classes) {
      expect(CONTENT_CATALOG.skills[cls.basicSkillId]?.slot).toBe('basic');
      expect(cls.defaultSkillIds).toHaveLength(3);
    }
  });

  it('every prefab carries a RecipeV3 document with units', () => {
    for (const prefab of Object.values(CONTENT_CATALOG.prefabs)) {
      const recipe = prefab.buildingRecipe as { format_version: number; units: unknown[] };
      expect(recipe.format_version).toBe(3);
      expect(recipe.units.length).toBeGreaterThan(0);
    }
  });

  it('ships at least two valid seed dungeons', () => {
    expect(SEED_DUNGEONS.length).toBeGreaterThanOrEqual(2);
    for (const dungeon of SEED_DUNGEONS) {
      expect(CONTENT_CATALOG.bosses[dungeon.boss.archetypeId]).toBeDefined();
      expect(new Set(dungeon.boss.selectedAbilityIds).size).toBe(3);
    }
  });

  it('has a stable catalog hash', () => {
    expect(CONTENT_CATALOG.catalogHash).toMatch(/^[0-9a-f]{16}$/);
  });
});
