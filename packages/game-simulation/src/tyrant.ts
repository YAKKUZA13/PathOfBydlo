import { SIM_HZ, sweepCircleHit, sweepObstacleContact, type Vec2 } from '@arpg/game-domain';
import { clampToBounds } from './world';
import { groundCastFailure } from './combat';
import { baseSpeedOf } from './movement';
import { summarizeStatuses } from './status';
import type { EntityState, SimWorld } from './state';

export const MIASMA = 'bone-tyrant.miasma';
export const SLAM = 'bone-tyrant.arc_slam';
export const RUPTURE = 'bone-tyrant.rupture';

// Reserve a straight walking route before committing the warning. Each candidate
// moves the pool to one side and leaves the opposite side for the player.
export function tyrantPlacement(world: SimWorld, boss: EntityState, player: EntityState) {
  const skill = world.catalog.skills['bone-tyrant.skill.miasma']!;
  const pool = skill.hit?.hitShape;
  if (pool?.kind !== 'groundZone') return;
  const threats = [...world.entities.values()].filter(
    (e) => e.zone?.danger && e.faction === 'enemy',
  );
  if (threats.some((e) => e.zone?.ownerId === boss.id)) return;
  const clearance =
    world.dungeon.boss.abilities.reduce((r, a) => {
      const hit = world.catalog.skills[a.skillId]?.hit?.hitShape;
      return (a.abilityId === SLAM || a.abilityId === RUPTURE) &&
        (hit?.kind === 'disk' || hit?.kind === 'arcSector')
        ? Math.max(r, hit.radius)
        : r;
    }, boss.radius) +
    player.radius +
    0.15;
  const status = summarizeStatuses(world, player);
  if (status.actionLocked || player.knockback) return;
  const speed = baseSpeedOf(world, player) * status.movementMultiplier;
  // Budget sixteen ticks for reaction and acceleration.
  const reach = (speed * (skill.phases.windupTicks + pool.intervalTicks - 16)) / SIM_HZ;
  const offset = pool.radius * 0.5;
  const minimum = pool.radius + player.radius + 0.2 - offset;
  if (reach < minimum) return;
  const heading = Math.atan2(player.z - boss.z, player.x - boss.x);
  for (const turn of [-90, 90, -60, 60, -30, 30, 0]) {
    const angle = heading + (turn * Math.PI) / 180;
    const along = (length: number): Vec2 => ({
      x: player.x + Math.cos(angle) * length,
      z: player.z + Math.sin(angle) * length,
    });
    const center = along(-offset);
    if (groundCastFailure(world, boss, center)) continue;
    for (let travel = minimum; travel <= reach; travel += 0.25) {
      const exit = along(travel);
      const bounded = clampToBounds(world, exit.x, exit.z, player.radius);
      if (bounded.x !== exit.x || bounded.z !== exit.z) break;
      if (Math.hypot(exit.x - boss.x, exit.z - boss.z) < clearance) continue;
      if (
        world.obstacles.some(
          (o) => o.blocksNav && !o.broken && sweepObstacleContact(player, exit, player.radius, o),
        )
      )
        break;
      if (threats.some((e) => sweepCircleHit(player, exit, player.radius, e))) break;
      return { center, exit };
    }
  }
  return;
}
