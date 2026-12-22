import { describe, it, expect } from 'vitest';
import {
  CONTENT_CATALOG as catalog,
  trainingTargets,
  trainingDungeon,
  isTrainingTarget,
  type TrainingTarget,
} from '@arpg/game-content';
import {
  defaultBuildFor,
  resolveBuild,
  modifierTargets,
  MANA_REGEN_PER_TICK,
  resolveSkill,
} from '@arpg/game-domain';
import { spawnMobEntity, startAction } from '@arpg/game-simulation';
import { compileDungeon } from '@arpg/game-dungeon';
import { makeSim, stepFor } from '../../packages/game-simulation/test/helpers';
import { compareBuild } from '../../scripts/gameplay-builds';

const split = 'mod.skill.split_bolt',
  focus = 'mod.skill.focused_cast',
  knight = defaultBuildFor(catalog, 'knight');
const classes = Object.keys(catalog.classes);
describe('support compatibility', () => {
  it('keeps old melee builds valid and skips the whole projectile modifier', () => {
    const legacy = { ...knight, modifierIds: [split] };
    const r = resolveBuild(catalog, legacy);
    expect(modifierTargets(catalog, legacy, split)).toEqual([]);
    expect(Object.values(r.skillDamageMultipliers)).toEqual([1, 1, 1, 1]);
    expect(r.damagePct).toBe(resolveBuild(catalog, knight).damagePct);
    expect(resolveSkill(r.basicSkill, [catalog.modifiers[split]!])).toEqual(
      resolveSkill(r.basicSkill, []),
    );
  });
  it('tracks weapon replacement and actual projectile geometry, including a volley', () => {
    const bow = { ...knight, equipmentIds: ['weapon.hunting-bow'], modifierIds: [split, focus] };
    const r = resolveBuild(catalog, bow);
    expect(modifierTargets(catalog, bow, split).map((s) => s.id)).toEqual([r.basicSkillId]);
    expect(r.basicSkill.hit?.volley?.count).toBe(2);
    expect(r.skillDamageMultipliers[r.basicSkillId]).toBe(0.85);
    expect(r.basicSkill.cost.mana).toBe(0);
    expect(r.skills.every((s) => r.skillDamageMultipliers[s.id] === 1.2)).toBe(true);
    const spear = {
      ...defaultBuildFor(catalog, 'ranger'),
      equipmentIds: ['weapon.spear'],
      modifierIds: [split],
    };
    expect(modifierTargets(catalog, spear, split).map((s) => s.id)).toEqual([
      'ranger.shrapnel_volley',
      'ranger.pinning_arrow',
    ]);
    const ranger = resolveBuild(catalog, spear);
    expect(ranger.skills[0]!.hit?.volley?.count).toBe(5);
    expect(ranger.skillDamageMultipliers[ranger.basicSkillId]).toBe(1);
  });
  it('lists only skills needing conversion when another source does not cover it', () => {
    const cross = {
      ...knight,
      skillIds: ['knight.cleave', 'knight.verdict', 'ranger.pinning_arrow'] as const,
    };
    expect(modifierTargets(catalog, cross, 'mod.resource.confluence').map((s) => s.id)).toEqual([
      'ranger.pinning_arrow',
    ]);
    expect(
      modifierTargets(
        catalog,
        { ...cross, equipmentIds: ['charm.focus'] },
        'mod.resource.confluence',
      ),
    ).toEqual([]);
  });
  it.each(classes)('allows %s to recover from zero with a real basic hit', (classId) => {
    const build = { ...defaultBuildFor(catalog, classId), modifierIds: [focus] };
    const r = resolveBuild(catalog, build);
    const targets = modifierTargets(catalog, build, focus);
    expect(r.basicSkill.cost.mana).toBe(0);
    expect(r.skillDamageMultipliers[r.basicSkillId]).toBe(1);
    for (const skill of r.skills) {
      const base = catalog.skills[skill.id]!;
      expect(targets.includes(base)).toBe(!!base.hit?.damage.length);
      expect(skill.cost.mana).toBe((base.cost.mana ?? 0) + (targets.includes(base) ? 4 : 0));
      expect(r.skillDamageMultipliers[skill.id]).toBe(targets.includes(base) ? 1.2 : 1);
    }
    const sim = makeSim({ build }),
      w = sim.debug.world(),
      p = sim.debug.player();
    w.obstacles = [];
    Object.assign(p, { x: 0, z: 0, mana: 0, aim: { kind: 'direction', value: { x: 1, z: 0 } } });
    const mob = spawnMobEntity(w, 'ash-stalker', 'test', 1.55, 0);
    mob.ai!.nextDecisionTick = 100;
    expect(startAction(w, p, 'basic')).toBe(true);
    expect(p.mana).toBe(0);
    stepFor(sim, 24);
    expect(mob.hp).toBeLessThan(mob.maxHp);
    const gain = r.basicSkill.effects.find(
      (e) => e.kind === 'grantResource' && e.resource === 'mana',
    );
    expect(gain?.kind).toBe('grantResource');
    expect(p.mana).toBeCloseTo(
      24 * MANA_REGEN_PER_TICK + (gain?.kind === 'grantResource' ? gain.amount : 0),
    );
    sim.dispose();
  });
});
describe('local practice', () => {
  it('replays an incompatible support with the same combat results under matched randomness', () => {
    const reference = compareBuild(knight, 'light', 'rotation', 42, true);
    const variant = compareBuild(
      { ...knight, modifierIds: [split] },
      'light',
      'rotation',
      42,
      true,
    );
    expect(variant.initialRng).toEqual(reference.initialRng);
    expect(variant.casts).toEqual(reference.casts);
    expect(variant.damage).toBe(reference.damage);
    expect(variant.firstHit).toBe(reference.firstHit);
  });
  it('only exposes the four local scenarios and ends before the boss', () => {
    expect(isTrainingTarget('constructor')).toBe(false);
    for (const key of Object.keys(trainingTargets) as TrainingTarget[]) {
      const d = compileDungeon(trainingDungeon(key), catalog);
      expect(d.encounters[0]?.count).toBe(key === 'mixed' ? 2 : 1);
      const row = compareBuild(knight, key, 'basic');
      expect(row.outcome).toBe('victory');
      expect(Object.keys(row.casts)).toEqual(['knight.basic_cut']);
      expect(row).toEqual(compareBuild(knight, key, 'basic'));
    }
  });
  it.each(classes)('actually activates all three %s slots on the endurance target', (classId) => {
    const row = compareBuild(defaultBuildFor(catalog, classId), 'light', 'rotation', 42, true);
    expect(row.allSlotsUsed).toBe(true);
    expect(row.damage).toBeGreaterThan(0);
  });
});
