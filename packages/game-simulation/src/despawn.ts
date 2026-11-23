import type { EntityState, SimWorld } from './state';
import { emit } from './state';

export function removeEntity(
  world: SimWorld,
  entity: EntityState,
  reason: 'died' | 'expired' | 'left' | 'encounterReset' | 'broken',
): void {
  if (entity.removed) return;
  entity.removed = true;
  world.entities.delete(entity.id);
  emit(world, { kind: 'EntityDespawned', tick: world.tick, entityId: entity.id, reason });
}

export function despawnWhere(
  world: SimWorld,
  predicate: (entity: EntityState) => boolean,
  reason: 'died' | 'expired' | 'left' | 'encounterReset' | 'broken',
): number {
  let count = 0;
  for (const entity of [...world.entities.values()]) {
    if (!predicate(entity)) continue;
    removeEntity(world, entity, reason);
    count++;
  }
  return count;
}
