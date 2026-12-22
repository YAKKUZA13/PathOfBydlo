import { afterEach, describe, it, expect } from 'vitest';
import {
  spawnMobEntity,
  spawnSummonEntity,
  startAction,
  updateAi,
  type Simulation,
} from '@arpg/game-simulation';
import { makeSim, eventsOver } from '../../packages/game-simulation/test/helpers';
import { witchTrial } from '../../scripts/gameplay-witch';

let sim: Simulation | undefined;
afterEach(() => sim?.dispose());
function setup() {
  const s = (sim = makeSim());
  const world = s.debug.world();
  world.obstacles = [];
  s.debug.teleportPlayer(0, 0);
  s.debug.setPlayerResource(90, 60);
  const player = s.debug.player();
  player.aim = { kind: 'worldPoint', value: { x: 2, z: 0 } };
  const mob = spawnMobEntity(world, 'grove-guardian', 'test', 2, 0);
  mob.ai = null;
  mob.hp = 400;
  return { s, world, player, mob };
}
describe('Witch marks', () => {
  it('shows one new mark per pulse up to three', () => {
    const { s, world, player, mob } = setup();
    expect(startAction(world, player, 'witch.blood_sigil')).toBe(true);
    for (const [ticks, count] of [
      [47, undefined],
      [1, 1],
      [30, 2],
      [30, 3],
      [30, 3],
    ] as const) {
      eventsOver(s, ticks);
      expect(s.getSnapshot().entities.find((e) => e.id === mob.id)?.statusStacks.bloodMark).toBe(
        count,
      );
    }
  });
  it.each([1, 2, 3])('detonates %i marks once on a lethal hit and reaches a neighbour', (n) => {
    const { s, world, player, mob } = setup();
    mob.hp = 1;
    const neighbour = spawnMobEntity(world, 'grove-guardian', 'test', 4, 0);
    neighbour.ai = null;
    s.debug.applyStatus(mob.id, 'bloodMark', n, 240);
    expect(startAction(world, player, 'witch.abyss_detonation')).toBe(true);
    expect(eventsOver(s, 22).some((e) => e.kind === 'ComboTriggered')).toBe(false);
    const { events } = s.step();
    expect(mob.dead).toBe(true);
    expect(events.filter((e) => e.kind === 'ComboTriggered')).toEqual([
      expect.objectContaining({
        targetId: mob.id,
        center: { x: 2, z: 0 },
        radius: 2.6,
        consumedStacks: n,
      }),
    ]);
    expect(
      events.some(
        (e) =>
          e.kind === 'DamageDealt' &&
          e.targetId === neighbour.id &&
          e.actionInstanceId.startsWith('burst:'),
      ),
    ).toBe(true);
  });
  it('only redirects the experimental wisp within firing range and preserves aim', () => {
    const { s, world, player, mob } = setup();
    const far = spawnMobEntity(world, 'grove-guardian', 'test', 0, 5);
    far.ai = null;
    const wisp = spawnSummonEntity(world, player, 'summon.wisp');
    wisp.x = wisp.z = 0;
    s.debug.applyStatus(far.id, 'bloodMark', 2, 240);
    updateAi(world);
    expect(wisp.summon?.targetId).toBe(mob.id);
    Object.assign(world.setup, { wispTargeting: 'marked' });
    updateAi(world);
    expect(wisp.summon?.targetId).toBe(far.id);
    far.z = 7;
    updateAi(world);
    expect(wisp.summon?.targetId).toBe(mob.id);
    expect(player.aim).toEqual({ kind: 'worldPoint', value: { x: 2, z: 0 } });
  });
  it('replays the prepared group and accounts for the extra burst separately', () => {
    const trial = witchTrial('early', true, 42, true);
    expect(trial).toEqual(witchTrial('early', true, 42, true));
    expect(trial).toMatchObject({ outcome: 'victory', mana: 64 });
    expect(trial.comboDamage).toBeGreaterThan(0);
    expect(witchTrial('noCombo', true, 42, true).comboDamage).toBe(0);
  });
});
