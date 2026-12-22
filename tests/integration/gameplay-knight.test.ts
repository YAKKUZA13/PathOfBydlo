import { afterEach, describe, expect, it } from 'vitest';
import {
  cancelAction,
  respawnEntity,
  spawnMobEntity,
  startAction,
  tryStartParry,
  type Simulation,
} from '@arpg/game-simulation';
import { chase, knightArena, verdictTrial } from '../../scripts/gameplay-knight';
import { eventsOver } from '../../packages/game-simulation/test/helpers';

let current: Simulation;
function arena() {
  const a = knightArena();
  current = a.sim;
  return a;
}
afterEach(() => current?.dispose());
describe('Knight footwork', () => {
  it.each(['rime-sentry', 'crypt-channeler'])(
    'catches %s at short range without extending the blade',
    (id) => {
      expect(chase(id, 3.5).damage).toBeGreaterThan(0);
      expect(chase(id, 4).damage).toBe(0);
    },
  );
  it('stops the step and the sweep at a thin wall', () => {
    const { sim, world, player } = arena();
    world.obstacles.push({
      id: 'wall',
      kind: 'box',
      minX: 0.8,
      maxX: 0.81,
      minZ: -3,
      maxZ: 3,
      height: 4,
      broken: false,
      blocksLineOfSight: true,
      blocksProjectiles: true,
      blocksNav: true,
      destructible: false,
    });
    const enemy = spawnMobEntity(world, 'ash-stalker', 'test', 2, 0);
    enemy.ai = null;
    startAction(world, player, 'knight.cleave');
    eventsOver(sim, 18);
    expect(player.x).toBeGreaterThan(0);
    expect(player.x + player.radius).toBeLessThanOrEqual(0.80001);
    expect(enemy.hp).toBe(enemy.maxHp);
  });
  it('steers with live input and stops on cancellation', () => {
    const { sim, world, player } = arena();
    startAction(world, player, 'knight.cleave');
    eventsOver(sim, 2);
    player.aim = { kind: 'direction', value: { x: 0, z: 1 } };
    sim.step();
    expect(player.x).toBeCloseTo(0.26);
    expect(player.z).toBeCloseTo(0.13);
    cancelAction(world, player, 'dodge');
    eventsOver(sim, 8);
    expect(player.z).toBeCloseTo(0.13);
  });
});
describe('Verdict', () => {
  it('interrupts the follow-up before contact on a successful parry', () => {
    const normal = verdictTrial(false),
      counter = verdictTrial(true);
    expect(normal).toMatchObject({ contact: 49, interrupted: false, answer: false });
    expect(normal.incoming).toBeGreaterThan(0);
    expect(counter).toMatchObject({
      parries: 1,
      contact: 35,
      interrupted: true,
      answer: true,
      incoming: 0,
    });
    expect(counter.damage).toBeGreaterThan(normal.damage);
    expect(verdictTrial(true)).toEqual(counter);
  });
  it.each([
    [30, true],
    [31, false],
  ] as const)('checks the start on input tick +%i', (delay, boosted) => {
    const { sim, world, player } = arena();
    const mob = spawnMobEntity(world, 'ash-stalker', 'test', 2, -0.5);
    mob.ai = null;
    mob.aim = { kind: 'worldPoint', value: { x: 0, z: 0 } };
    startAction(world, mob, 'mob.ash_stalker_claw');
    eventsOver(sim, 13);
    expect(tryStartParry(world, player)).toBe(true);
    eventsOver(sim, 4);
    const snapshot = () => sim.getSnapshot().entities.find((e) => e.id === 'player')!;
    expect(snapshot().counterUntilTick).toBe(46);
    eventsOver(sim, delay - 1);
    expect(world.tick).toBe(16 + delay);
    expect(startAction(world, player, 'knight.verdict')).toBe(true);
    expect(player.action!.activeStartTick - world.tick).toBe(boosted ? 12 : 26);
    expect(world.actionRecords.get(player.action!.instanceId)?.damageMultiplier).toBeCloseTo(
      boosted ? 1.25 : 1,
    );
    expect(!!snapshot().action?.counter).toBe(boosted);
    expect(snapshot().counterUntilTick).toBeUndefined();
  });
  it('preserves a refused counter, consumes it once even on cancel, clears on respawn', () => {
    const { world, player } = arena();
    player.parryCounterUntilTick = 30;
    player.mana = 0;
    expect(startAction(world, player, 'knight.verdict')).toBe(false);
    expect(player.parryCounterUntilTick).toBe(30);
    player.mana = 60;
    startAction(world, player, 'knight.verdict');
    expect(player.action?.counter).toBe(true);
    expect(player.mana).toBe(40);
    cancelAction(world, player, 'dodge');
    expect(startAction(world, player, 'knight.verdict')).toBe(true);
    expect(player.action?.counter).toBeFalsy();
    expect(player.mana).toBe(20);
    player.parryCounterUntilTick = 30;
    respawnEntity(world, player, 0, 0);
    expect(player.parryCounterUntilTick).toBe(-1);
  });
});
