import { afterEach, describe, expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { defaultBuildFor } from '@arpg/game-domain';
import { spawnMobEntity, startAction, type Simulation } from '@arpg/game-simulation';
import { makeSim, eventsOver } from '../../packages/game-simulation/test/helpers';
import { opening, pinTrial, rangerBuild, weaponTrial } from '../../scripts/gameplay-ranger';
import { feedbackFor } from '../../apps/web/src/combatFeedback';

let current: Simulation | undefined;
afterEach(() => {
  current?.dispose();
  current = undefined;
});
function setup() {
  const sim = (current = makeSim({ build: defaultBuildFor(catalog, 'ranger') }));
  const world = sim.debug.world(),
    p = sim.debug.player();
  world.obstacles = [];
  sim.debug.teleportPlayer(0, 0);
  p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  const spawn = (distance: number) => {
    const enemy = spawnMobEntity(world, 'ash-stalker', 'test', distance, 0);
    enemy.ai = null;
    return enemy;
  };
  return { sim, world, p, spawn };
}
describe('Ranger equipment and opening focus', () => {
  it('keeps the piercing lane for the bow and the armored single-target lead for bolts', () => {
    const bow = weaponTrial('hunting-bow', 'line'),
      bolt = weaponTrial('crossbow', 'line');
    expect(bow.targets).toBe(3);
    expect(bolt.targets).toBe(1);
    expect(bow.damage).toBeGreaterThan(bolt.damage);
    expect(weaponTrial('crossbow', 'armor').damage).toBeGreaterThan(
      weaponTrial('hunting-bow', 'armor').damage,
    );
    expect(rangerBuild('crossbow').armorPenetration).toBe(0.1);
    expect(
      rangerBuild('crossbow').skills.find((s) => s.id === 'ranger.pinning_arrow')?.hit?.maxTargets,
    ).toBe(3);
  });
  it('covers the rear with an equipped spear only and preserves the catalog', () => {
    expect(weaponTrial('spear', 'surrounded').targets).toBe(4);
    expect(weaponTrial('hunting-bow', 'surrounded').targets).toBe(3);
    expect(catalog.skills['ranger.spear_sweep']?.hit?.hitShape).toMatchObject({ angleDeg: 200 });
  });
  it('spends 12 focus and 18 mana once and respects immunity on the second target', () => {
    const { sim, world, p, spawn } = setup();
    const targets = [2, 4, 6, 8].map(spawn);
    targets[1]!.statusImmunities = new Map([['entangled', 200]]);
    expect(p.secondary).toBe(12);
    expect(startAction(world, p, 'ranger.shrapnel_volley')).toBe(false);
    expect(startAction(world, p, 'ranger.pinning_arrow')).toBe(true);
    expect(p.mana).toBe(p.maxMana - 18);
    expect(p.secondary).toBe(0);
    const events = eventsOver(sim, 48);
    expect(targets.map((e) => e.hp < e.maxHp)).toEqual([true, true, true, false]);
    expect(events.filter((e) => feedbackFor(e)?.cue === 'pin')).toHaveLength(2);
    expect(targets.map((e) => e.statuses.some((s) => s.statusId === 'entangled'))).toEqual([
      true,
      false,
      true,
      false,
    ]);
    sim.debug.damagePlayer(1000);
    sim.step();
    expect(p.secondary).toBe(0);
  });
  it('delays a pursuer compared to the identical shot without slow', () => {
    const control = pinTrial(false),
      pin = pinTrial(true);
    expect(pin.hit).toBe(control.hit);
    expect(pin.applied).toBe(pin.hit);
    expect(pin.contact).toBeGreaterThan(control.contact!);
  });
  it('fires earlier with focus and repeats the same command sequence', () => {
    const result = opening('hunting-bow', 12);
    expect(result).toEqual(opening('hunting-bow', 12));
    expect(result.active).toBeLessThan(opening('hunting-bow', 0).active!);
  });
  it('keeps one direct hit and identical noncritical volley damage as overlap changes', () => {
    const damage = [1.05, 1.5, 3, 5].map((d) => {
      const { sim, world, p, spawn } = setup();
      p.critChance = 0;
      p.secondary = 20;
      const target = spawn(d);
      expect(startAction(world, p, 'ranger.shrapnel_volley')).toBe(true);
      const events = eventsOver(sim, 50);
      const hits = events.flatMap((e) =>
        e.kind === 'DamageDealt' &&
        e.targetId === target.id &&
        e.actionInstanceId.startsWith('player:')
          ? [e.amount]
          : [],
      );
      expect(hits).toHaveLength(1);
      sim.dispose();
      current = undefined;
      return hits[0];
    });
    expect(new Set(damage).size).toBe(1);
  });
});
