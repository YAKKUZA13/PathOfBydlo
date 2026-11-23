import { describe, expect, it } from 'vitest';
import { spawnMobEntity } from '../src/state';
import type { Simulation } from '../src/index';
import { eventsOver, makeSim, stepFor } from './helpers';

function killAllMobs(sim: Simulation): void {
  for (const entity of sim.debug.entities()) {
    if (entity.kind === 'mob' && !entity.dead) sim.debug.kill(entity.id);
  }
}

function clearRegularRooms(sim: Simulation): void {
  sim.debug.teleportPlayer(-11, 0);
  eventsOver(sim, 2);
  killAllMobs(sim);
  eventsOver(sim, 3);

  sim.debug.teleportPlayer(2, 0);
  eventsOver(sim, 3);
  killAllMobs(sim);
  eventsOver(sim, 3);

  sim.debug.teleportPlayer(2, 0);
  eventsOver(sim, 3);
  killAllMobs(sim);
  eventsOver(sim, 3);
}

describe('UGC acceptance flow (headless)', () => {
  it('clears two rooms, opens the boss arena, kills the boss and completes the run', () => {
    const sim = makeSim({ seed: 2024 });
    sim.debug.teleportPlayer(-11, 0);
    const firstEvents = eventsOver(sim, 2);
    expect(sim.getSnapshot().entities.some((e) => e.kind === 'mob')).toBe(true);
    expect(
      firstEvents.some((e) => e.kind === 'EncounterStarted' && e.encounterId === 'wave-1'),
    ).toBe(true);

    killAllMobs(sim);
    const clearEvents = eventsOver(sim, 3);
    expect(
      clearEvents.some((e) => e.kind === 'EncounterCleared' && e.encounterId === 'wave-1'),
    ).toBe(true);

    clearRegularRooms(sim);
    const world = sim.debug.world();
    expect(world.encounterRuntimes.get('wave-2')!.status).toBe('cleared');
    expect(world.encounterRuntimes.get('wave-3')!.status).toBe('cleared');

    sim.debug.teleportPlayer(17, 0);
    eventsOver(sim, 3);
    expect(world.bossSpawned).toBe(true);
    expect(sim.getSnapshot().entities.some((e) => e.kind === 'boss')).toBe(true);
    expect(world.gateObstacle).not.toBeNull();

    sim.debug.kill('boss');
    const endEvents = eventsOver(sim, 3);
    expect(sim.getSnapshot().outcome).toBe('victory');
    expect(endEvents.some((e) => e.kind === 'RunCompleted' && e.outcome === 'victory')).toBe(true);
    expect(world.gateObstacle).toBeNull();
    const result = sim.getResult();
    expect(result?.outcome).toBe('victory');
    expect(result!.stateHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('seals the arena during the boss fight', () => {
    const sim = makeSim();
    clearRegularRooms(sim);
    sim.debug.teleportPlayer(17, 0);
    eventsOver(sim, 2);
    const gate = sim.debug.world().obstacles.find((o) => o.id === 'arena-gate');
    expect(gate).toBeDefined();
    sim.debug.teleportPlayer(12.2, 0);
    sim.enqueue({ kind: 'move', tick: sim.currentTick, actorId: 'player', dir: { x: -1, z: 0 } });
    eventsOver(sim, 20);
    expect(sim.debug.player().x).toBeGreaterThan(11.9);
  });

  it('resets the boss and attempts after a player death', () => {
    const sim = makeSim();
    clearRegularRooms(sim);
    sim.debug.teleportPlayer(17, 0);
    eventsOver(sim, 2);
    const boss = sim.debug.entity('boss')!;
    boss.hp = boss.maxHp * 0.4;
    eventsOver(sim, 2);
    expect(boss.boss!.phase).toBe(2);
    const attemptsBefore = sim.debug.attempts();
    sim.debug.damagePlayer(100_000);
    eventsOver(sim, 2);
    expect(sim.debug.attempts()).toBe(attemptsBefore - 1);
    expect(sim.debug.entity('boss')?.hp).toBe(sim.debug.entity('boss')?.maxHp);
    expect(sim.debug.entity('boss')?.boss?.phase).toBe(1);
    expect(sim.debug.world().checkpointX).toBeGreaterThan(12);
    const player = sim.debug.player();
    expect(player.dead).toBe(false);
    expect(player.hp).toBe(player.maxHp);
  });

  it('fails after the third death', () => {
    const sim = makeSim();
    for (let attempt = 0; attempt < 3; attempt++) {
      sim.debug.damagePlayer(100_000);
      eventsOver(sim, 2);
    }
    expect(sim.getSnapshot().outcome).toBe('defeat');
    expect(sim.debug.attempts()).toBe(0);
    expect(
      sim.debug.world().events.some((e) => e.kind === 'RunCompleted' && e.outcome === 'defeat'),
    ).toBe(true);
    expect(sim.getResult()?.outcome).toBe('defeat');
  });
});

describe('combo: blood mark -> abyss detonation', () => {
  it('consumes stacks, triggers once and stays within depth cap', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.debug.setPlayerResource(90, 60);
    const world = sim.debug.world();
    const mob = spawnMobEntity(world, 'ash-stalker', 'test', 2, 0);
    if (mob.ai) mob.ai.nextDecisionTick = 1_000_000;
    mob.hp = 400;
    mob.maxHp = 400;

    sim.debug.applyStatus(mob.id, 'bloodMark', 2, 240);
    sim.enqueue({
      kind: 'aim',
      tick: 0,
      actorId: 'player',
      target: { kind: 'worldPoint', value: { x: 2, z: 0 } },
    });
    sim.enqueue({
      kind: 'action-start',
      tick: 0,
      actorId: 'player',
      actionId: 'witch.abyss_detonation',
    });
    const events = eventsOver(sim, 26);

    const combos = events.filter((e) => e.kind === 'ComboTriggered');
    expect(combos).toHaveLength(1);
    const target = sim.debug.entity(mob.id);
    expect(target).toBeDefined();
    const mark = target!.statuses.find((s) => s.statusId === 'bloodMark');
    expect(mark?.stacks ?? 0).toBe(0);
    expect(target!.hp).toBeLessThan(400);
    // Depth is bounded: the burst itself never re-triggers a combo this tick.
    for (const combo of combos) {
      if (combo.kind === 'ComboTriggered') expect(combo.chainDepth).toBeLessThanOrEqual(3);
    }
  });

  it('applies the mark from a blood sigil zone hit', () => {
    const sim = makeSim();
    sim.debug.teleportPlayer(0, 0);
    sim.debug.setPlayerResource(90, 60);
    const world = sim.debug.world();
    const mob = spawnMobEntity(world, 'ash-stalker', 'test', 2, 0);
    if (mob.ai) mob.ai.nextDecisionTick = 1_000_000;
    mob.hp = 500;
    mob.maxHp = 500;
    sim.enqueue({
      kind: 'aim',
      tick: 0,
      actorId: 'player',
      target: { kind: 'worldPoint', value: { x: 2, z: 0 } },
    });
    sim.enqueue({
      kind: 'action-start',
      tick: 0,
      actorId: 'player',
      actionId: 'witch.blood_sigil',
    });
    eventsOver(sim, 90);
    const mark = sim.debug.entity(mob.id)?.statuses.find((s) => s.statusId === 'bloodMark');
    expect(mark).toBeDefined();
    expect(mark!.stacks).toBeGreaterThan(0);
  });
});

describe('destructibles', () => {
  it('breaks once, updates the nav grid and keeps a broken flag in the snapshot', () => {
    const sim = makeSim();
    const destructible = sim.debug.entity('destructible_p-cracked')!;
    expect(destructible).toBeDefined();
    sim.debug.kill(destructible.id);
    const events = eventsOver(sim, 2);
    expect(
      events.filter((e) => e.kind === 'ObjectDestroyed' && e.entityId === destructible.id),
    ).toHaveLength(1);
    const after = sim.debug.entity(destructible.id)!;
    expect(after.destructible!.broken).toBe(true);
    const obstacle = sim.debug.world().obstacles.find((o) => o.id === 'placement:p-cracked')!;
    expect(obstacle.broken).toBe(true);
    // Attacking it again cannot emit a second destruction event.
    sim.debug.kill(destructible.id);
    const second = eventsOver(sim, 2);
    expect(second.filter((e) => e.kind === 'ObjectDestroyed')).toHaveLength(0);
  });
});
