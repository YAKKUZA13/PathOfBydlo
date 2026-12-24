import { describe, it, expect, afterEach } from 'vitest';
import { SEED_DUNGEONS } from '@arpg/game-content';
import { spawnMobEntity, startAction, type Simulation } from '../src/index';
import { makeSim, eventsOver } from './helpers';

let sim: Simulation;
function setup() {
  sim = makeSim({ dungeon: SEED_DUNGEONS[6]!, seed: 1337 });
  const world = sim.debug.world();
  world.obstacles = [];
  sim.debug.teleportPlayer(0, 0);
  const mob = spawnMobEntity(world, 'grove-guardian', 'test', 2, 0);
  mob.aim = { kind: 'worldPoint', value: { x: 0, z: 0 } };
  return { world, mob, player: sim.debug.player() };
}
afterEach(() => sim.dispose());

describe('telegraphed geometry', () => {
  it('allows a normal walk out of the moving guardian slam', () => {
    const { mob, player } = setup();
    mob.ai!.nextDecisionTick = 0;
    sim.enqueue({ kind: 'move', tick: 0, actorId: 'player', dir: { x: -1, z: 0 } });
    const events = eventsOver(sim, 29);
    expect(events.find((e) => e.kind === 'TelegraphStarted')).toMatchObject({
      followCaster: true,
      shape: 'circle',
      radius: 2.8,
      endTick: 28,
      center: { x: 2, z: 0 },
    });
    expect(player.radius).toBe(0.42);
    expect(mob.x - player.x).toBeCloseTo(3.54, 2);
    expect(mob.action?.aimPoint).toEqual({ x: mob.x, z: mob.z });
    expect(events.some((e) => e.kind === 'DamageDealt' && e.sourceId === mob.id)).toBe(false);
  });
  it.each([
    [3.22, true],
    [3.2201, false],
    [3.54, false],
    [2.9, true],
  ] as const)('samples distance %f after leaving and returning at contact', (distance, hits) => {
    const { world, mob } = setup();
    mob.ai = null;
    expect(startAction(world, mob, 'mob.root_slam')).toBe(true);
    sim.debug.teleportPlayer(-4, 0);
    eventsOver(sim, 28);
    mob.x = 1;
    sim.debug.teleportPlayer(mob.x - distance, 0);
    const events = sim.step().events;
    expect(events.some((e) => e.kind === 'DamageDealt' && e.sourceId === mob.id)).toBe(hits);
  });
  it('locks enemy direction at the last windup snapshot even if aim changes on activation', () => {
    const { mob, world } = setup();
    mob.ai = null;
    expect(startAction(world, mob, 'mob.ash_stalker_claw')).toBe(true);
    eventsOver(sim, 15);
    mob.aim = { kind: 'direction', value: { x: 0, z: 1 } };
    sim.debug.teleportPlayer(2, 1.7);
    const snap = sim.step().snapshot.entities.find((e) => e.id === mob.id);
    expect(snap?.action?.direction).toEqual({ x: 0, z: 1 });
    mob.aim = { kind: 'direction', value: { x: 0, z: -1 } };
    expect(sim.step().events.some((e) => e.kind === 'DamageDealt' && e.sourceId === mob.id)).toBe(
      true,
    );
  });
  it('keeps manual ground aim through contact and snapshots a lethal combo at the victim', () => {
    const { world, mob, player } = setup();
    mob.ai = null;
    mob.hp = 1;
    sim.debug.applyStatus(mob.id, 'bloodMark', 2, 240);
    sim.debug.setPlayerResource(90, 60);
    player.aim = { kind: 'worldPoint', value: { x: -4, z: 0 } };
    expect(startAction(world, player, 'witch.abyss_detonation')).toBe(true);
    expect(world.events.find((e) => e.kind === 'TelegraphStarted')).toMatchObject({
      followCaster: false,
      radius: 3.2,
      center: { x: -4, z: 0 },
    });
    eventsOver(sim, 22);
    player.aim = { kind: 'worldPoint', value: { x: 3, z: 0 } };
    const combo = sim.step().events.find((e) => e.kind === 'ComboTriggered');
    expect(mob.dead).toBe(true);
    expect(sim.getSnapshot().entities.some((e) => e.id === mob.id)).toBe(false);
    expect(combo).toMatchObject({ targetId: mob.id, center: { x: 2, z: 0 } });
  });
});
