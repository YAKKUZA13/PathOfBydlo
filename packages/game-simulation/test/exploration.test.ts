import { CONTENT_CATALOG, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { defaultBuildFor, type Vec2 } from '@arpg/game-domain';
import { describe, expect, it } from 'vitest';
import type { Simulation } from '../src';
import { eventsOver, makeSim } from './helpers';

function courtyard() {
  return makeSim({
    dungeon: CRYPT_OF_ASHES_COURTYARD,
    build: defaultBuildFor(CONTENT_CATALOG, 'ranger'),
  });
}

function fire(sim: Simulation, point: Vec2) {
  const command = { tick: sim.currentTick, actorId: 'player' };
  sim.enqueue({ ...command, kind: 'aim', target: { kind: 'worldPoint', value: point } });
  sim.enqueue({ ...command, kind: 'action-start', actionId: 'ranger.basic_piercing_shot' });
  return eventsOver(sim, 50);
}

describe('Ash Courtyard exploration', () => {
  it('lets a stationary Ranger hit a resident 11 units away before the resident aggroes', () => {
    const sim = courtyard();
    const initial = sim.getSnapshot();
    const player = initial.entities.find((e) => e.kind === 'player')!;
    const enemy = initial.entities.find((e) => e.encounterId === 'court-watch')!;
    expect(initial.entities.filter((e) => e.kind === 'mob')).toHaveLength(6);
    expect(enemy.pose.position.x - player.pose.position.x).toBe(11);
    eventsOver(sim, 60);
    expect(sim.debug.entity(enemy.id)?.x).toBe(enemy.pose.position.x);
    const events = fire(sim, enemy.pose.position);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'DamageDealt', sourceId: 'player', targetId: enemy.id }),
    );
    expect(sim.debug.entity(enemy.id)?.ai?.attackTargetId).toBe('player');
    expect(sim.debug.player().x).toBe(player.pose.position.x);
    expect(sim.debug.player().z).toBe(player.pose.position.z);
  });

  it('honors manual aim and cover even though the residents already exist', () => {
    const sim = courtyard();
    const enemy = sim.getSnapshot().entities.find((e) => e.encounterId === 'court-watch')!;
    expect(fire(sim, { x: -7, z: 3 }).some((e) => e.kind === 'DamageDealt')).toBe(false);
    sim.debug.teleportPlayer(-7, -11);
    expect(fire(sim, enemy.pose.position).some((e) => e.kind === 'DamageDealt')).toBe(false);
    const actor = sim.debug.entity(enemy.id)!;
    expect(actor.hp).toBe(actor.maxHp);
    expect(actor.ai?.attackTargetId).toBeNull();
  });

  it('repopulates incomplete groups, keeps cleared groups, and opens and reseals the arena correctly', () => {
    const sim = courtyard();
    const residents = () => sim.getSnapshot().entities.filter((e) => e.kind === 'mob');
    const clear = (id: string) => {
      for (const entity of residents().filter((e) => e.encounterId === id))
        sim.debug.kill(entity.id);
      eventsOver(sim, 1);
    };
    expect(sim.getSnapshot().exploration).toEqual({
      requiredGroupsRemaining: 2,
      arenaGateClosed: true,
    });
    clear('court-watch');
    const partial = residents().find((e) => e.encounterId === 'forecourt')!;
    sim.debug.kill(partial.id);
    eventsOver(sim, 1);
    sim.debug.damagePlayer(100_000);
    eventsOver(sim, 1);
    expect(sim.debug.player().x).toBe(-18);
    expect(residents().map((e) => e.encounterId)).toEqual([
      'forecourt',
      'forecourt',
      'ossuary',
      'ossuary',
    ]);

    clear('forecourt');
    expect(sim.getSnapshot().exploration).toEqual({
      requiredGroupsRemaining: 0,
      arenaGateClosed: false,
    });
    expect(sim.getSnapshot().runBonuses).toEqual(['court-watch', 'forecourt']);
    expect(residents()).toHaveLength(2);
    sim.debug.teleportPlayer(20, 0);
    eventsOver(sim, 1);
    expect(sim.getSnapshot().exploration?.arenaGateClosed).toBe(true);

    sim.debug.damagePlayer(100_000);
    eventsOver(sim, 1);
    expect(sim.debug.player().x).toBe(13.3);
    expect(sim.getSnapshot().exploration?.arenaGateClosed).toBe(false);
    expect(residents()).toHaveLength(2);
    expect(sim.debug.entity('boss')).toBeUndefined();
    sim.debug.teleportPlayer(20, 0);
    eventsOver(sim, 1);
    sim.debug.kill('boss');
    const events = [...sim.step().events, ...sim.step().events];
    expect(events.filter((e) => e.kind === 'RunCompleted')).toHaveLength(1);
    expect(sim.getResult()?.outcome).toBe('victory');
  });
});
