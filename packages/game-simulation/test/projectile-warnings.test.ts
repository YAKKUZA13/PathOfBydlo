import { afterEach, expect, it } from 'vitest';
import { SEED_DUNGEONS } from '@arpg/game-content';
import { startAction, spawnAttackForAction, type Simulation } from '../src';
import { makeSim } from './helpers';

let sim: Simulation;
afterEach(() => sim.dispose());
function cast(ring = false) {
  sim = makeSim({
    dungeon: SEED_DUNGEONS.find((d) => d.id === (ring ? 'crypt-of-ashes' : 'ember-vault'))!,
  });
  sim.debug.spawnBossNow();
  const w = sim.debug.world(),
    boss = sim.debug.entities().find((e) => e.kind === 'boss')!;
  w.obstacles = [];
  boss.aim = { kind: 'direction', value: { x: 0, z: 1 } };
  expect(
    startAction(
      w,
      boss,
      ring ? 'chaos-construct.skill.radial_shards' : 'ember-widow.skill.aimed_volley',
    ),
  ).toBe(true);
  const warnings = () =>
    sim.getSnapshot().entities.find((e) => e.id === boss.id)!.action!.trajectories!;
  return { w, boss, warnings };
}
it.each([true, false])('predicts every shot from the actual modified cast (ring %s)', (ring) => {
  const { w, boss, warnings } = cast(ring);
  const before = sim.getStateHash();
  const rays = warnings();
  expect(rays).toHaveLength(ring ? 12 : 5);
  expect(sim.getStateHash()).toBe(before);
  spawnAttackForAction(w, boss, boss.action!);
  const shots = sim.debug.entities().filter((e) => e.projectile);
  expect(shots).toHaveLength(rays.length);
  rays.forEach((ray, i) => {
    const entity = shots[i]!,
      shot = entity.projectile!;
    expect(shot.direction).toEqual(ray.direction);
    expect(shot.radius).toBe(ray.radius);
    expect(Math.hypot(entity.x - boss.x, entity.z - boss.z)).toBeCloseTo(ray.offset);
    expect(ray.length).toBeCloseTo((shot.speed * shot.remainingTicks) / 60);
    const next = rays[(i + 1) % rays.length]!.direction;
    if (ring || i < rays.length - 1)
      expect(
        (Math.acos(next.x * ray.direction.x + next.z * ray.direction.z) * 180) / Math.PI,
      ).toBeCloseTo(ring ? 30 : 6.5);
  });
});
it('clips each ray at swept sphere contact and restores its reach when the wall breaks', () => {
  const { w, boss, warnings } = cast();
  const full = warnings();
  const wall = {
    id: 'post',
    kind: 'box' as const,
    minX: boss.x - 0.1,
    maxX: boss.x + 0.1,
    minZ: boss.z + 6,
    maxZ: boss.z + 7,
    height: 2,
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    destructible: true,
    broken: false,
  };
  w.obstacles = [wall];
  const rays = warnings(),
    center = rays[2]!;
  expect(center.length + center.radius + center.offset).toBeCloseTo(6);
  expect(rays[0]).toEqual(full[0]);
  w.obstacles = [{ ...wall, broken: true }];
  expect(warnings()).toEqual(full);
  w.obstacles = [{ ...wall, blocksProjectiles: false }];
  expect(warnings()).toEqual(full);
});

it('uses the live gate state for the scene and the lane lengths', async () => {
  const { w, warnings } = cast();
  const { activateArenaGate, deactivateArenaGate } = await import('../src/world');
  const boss = sim.debug.entities().find((e) => e.kind === 'boss')!;
  deactivateArenaGate(w);
  w.gateSpec = { x: boss.x, z: boss.z + 5, width: 8, depth: 0.4, height: 2 };
  activateArenaGate(w);
  expect(sim.getSnapshot().arenaGateClosed).toBe(true);
  expect(warnings().every((lane) => lane.length < 5)).toBe(true);
  deactivateArenaGate(w);
  expect(sim.getSnapshot().arenaGateClosed).toBe(false);
  expect(warnings().every((lane) => lane.length > 15)).toBe(true);
});

it('publishes the next actual zone pulse rather than inferring it from duration', () => {
  sim = makeSim();
  const player = sim.debug.player(),
    w = sim.debug.world();
  w.obstacles = [];
  expect(startAction(w, player, 'witch.blood_sigil')).toBe(true);
  const active = player.action!.activeStartTick;
  for (let i = 0; i <= active; i++) sim.step();
  const zone = () => sim.getSnapshot().entities.find((e) => e.zone)!;
  expect(zone().faction).toBe('player');
  expect(zone().zone?.nextPulseTick).toBe(active + 30);
  for (let i = 0; i < 30; i++) sim.step();
  expect(zone().zone?.nextPulseTick).toBe(active + 60);
});
