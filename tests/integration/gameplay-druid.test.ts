import { afterEach, describe, expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog, trainingDungeon } from '@arpg/game-content';
import { defaultBuildFor } from '@arpg/game-domain';
import { spawnMobEntity, startAction, type Simulation } from '@arpg/game-simulation';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { druidTrial } from '../../scripts/gameplay-druid';
import { feedbackFor } from '../../apps/web/src/combatFeedback';
let current: Simulation;
afterEach(() => current?.dispose());
function arena() {
  const sim = (current = makeSim({
    build: defaultBuildFor(catalog, 'druid'),
    dungeon: trainingDungeon('armored'),
  }));
  const world = sim.debug.world(),
    p = sim.debug.player();
  const snap = () => sim.getSnapshot().entities.find((e) => e.kind === 'player')!;
  const advance = (tick: number) => {
    while (sim.currentTick < tick) sim.step({ checksum: false });
  };
  return { sim, world, p, snap, advance };
}
describe.each(['bear', 'wolf'] as const)('Druid %s', (form) => {
  it('allows one opening form and returns to the equipped basic at the exclusive end tick', () => {
    const { sim, p, snap, advance, world } = arena();
    expect(p.secondary).toBe(10);
    expect(startAction(world, p, 'druid.entangling_roots')).toBe(false);
    expect(startAction(world, p, 'druid.form_' + form)).toBe(true);
    expect(p.secondary).toBe(0);
    advance(16);
    expect(snap().form).toBeUndefined();
    expect(sim.step().events).toContainEqual(
      expect.objectContaining({ kind: 'FormChanged', form, tick: 16 }),
    );
    expect(snap()).toMatchObject({ form, formUntilTick: 616 });
    advance(615);
    expect(startAction(world, p, 'basic')).toBe(true);
    expect(p.action?.skillId).toBe('druid.basic_' + form);
    const mob = spawnMobEntity(world, 'ash-stalker', 'fixture', p.x + 1.8, p.z);
    mob.ai = null;
    p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
    advance(616);
    expect(snap().form).toBe(form);
    const ended = sim.step().events.find((e) => e.kind === 'FormChanged')!;
    expect(feedbackFor(ended)?.text).toBe('Облик завершён');
    expect(snap().formUntilTick).toBeUndefined();
    advance(650);
    expect(mob.hp).toBeLessThan(mob.maxHp);
    expect(p.secondary).toBe(4);
    expect(startAction(world, p, 'basic')).toBe(true);
    expect(p.action?.skillId).toBe(world.setup.build.basicSkillId);
  });
  it('clears the animal attack and charge on death', () => {
    const { sim, p, world, advance, snap } = arena();
    startAction(world, p, 'druid.form_' + form);
    advance(32);
    startAction(world, p, 'basic');
    sim.debug.damagePlayer(1000);
    sim.step();
    expect(snap().form).toBeUndefined();
    expect(p.secondary).toBe(0);
    expect(p.action).toBeNull();
    expect(startAction(world, p, 'basic')).toBe(true);
    expect(p.action?.skillId).toBe('druid.basic_primal_swipe');
  });
  it('keeps roots pulsing through expiry without renewing the form', () => {
    const { sim, p, world, advance, snap } = arena();
    startAction(world, p, 'druid.form_' + form);
    advance(540);
    sim.debug.setPlayerResource(70, 20);
    const mob = spawnMobEntity(world, 'grove-guardian', 'fixture', p.x + 2, p.z);
    mob.ai = null;
    p.aim = { kind: 'worldPoint', value: { x: mob.x, z: mob.z } };
    expect(startAction(world, p, 'druid.entangling_roots')).toBe(true);
    expect(p.secondary).toBe(0);
    advance(591);
    expect(snap().formUntilTick).toBe(616);
    expect(mob.statuses.some((s) => s.statusId === 'entangled')).toBe(true);
    const hp = mob.hp;
    advance(621);
    expect(mob.hp).toBeLessThan(hp);
    expect(snap().form).toBeUndefined();
  });
  it('replays both openings from the same courtyard spawn', () => {
    const first = druidTrial(0, 42, form, 10, false);
    expect(first).toEqual(druidTrial(0, 42, form, 10, false));
    expect(first).toMatchObject({ shift: 16, outcome: 'clear' });
    expect(druidTrial(0, 42, form, 0, false).shift).toBeGreaterThan(16);
  });
});
