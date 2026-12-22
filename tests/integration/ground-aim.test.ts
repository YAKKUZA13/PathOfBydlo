import { afterEach, expect, it, vi } from 'vitest';
import {
  CAMPAIGN_DUNGEONS,
  CONTENT_CATALOG,
  CRYPT_OF_ASHES_COURTYARD,
  TERRACES,
} from '@arpg/game-content';
import { defaultBuildFor, hasLineOfSight, type AabbObstacle } from '@arpg/game-domain';
import {
  activateArenaGate,
  deactivateArenaGate,
  breakDestructibleObstacle,
  groundCastFailure,
  spawnMobEntity,
  startAction,
  type Simulation,
} from '@arpg/game-simulation';
import { parseCommands } from '../../apps/server/src/commands';
import { skillReadiness } from '../../apps/web/src/components/combatHud';
import { GamepadInput, KeyboardMouseInput, TouchInput } from '../../packages/game-client/src/input';
import { makeSim, eventsOver } from '../../packages/game-simulation/test/helpers';

const sigil = 'witch.blood_sigil';
const wall: AabbObstacle = {
  kind: 'box',
  id: 'wall',
  minX: 2,
  maxX: 2.2,
  minZ: -2,
  maxZ: 2,
  height: 2,
  blocksNav: true,
  blocksProjectiles: true,
  blocksLineOfSight: true,
  broken: false,
  destructible: false,
};
let sim: Simulation;
afterEach(() => {
  sim.dispose();
  vi.unstubAllGlobals();
});
function setup(druid = false) {
  sim = makeSim({ build: defaultBuildFor(CONTENT_CATALOG, druid ? 'druid' : 'witch') });
  sim.debug.teleportPlayer(0, 0);
  sim.debug.setPlayerResource(90, 60);
  const w = sim.debug.world(),
    p = sim.debug.player();
  w.obstacles = [wall];
  p.aim = { kind: 'worldPoint', value: { x: 7, z: 0 } };
  return { w, p };
}
it('rejects the server batch cast at 20.26, then hits the same courtyard mob after repositioning', () => {
  sim = makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD });
  const p = sim.debug.player(),
    t = sim.debug.entity('mob_0006')!;
  expect(Math.hypot(t.x - p.x, t.z - p.z)).toBeCloseTo(20.26, 2);
  expect(hasLineOfSight(p, t, sim.debug.world().obstacles)).toBe(false);
  const cast = () => {
    const base = { tick: sim.currentTick, actorId: 'player' };
    for (const c of parseCommands([
      { ...base, kind: 'aim', target: { kind: 'worldPoint', value: { x: t.x, z: t.z } } },
      { ...base, kind: 'action-start', actionId: sigil },
    ]))
      sim.enqueue(c);
    return eventsOver(sim, 100);
  };
  expect(cast().some((e) => e.kind === 'ActionStarted' && e.actorId === 'player')).toBe(false);
  expect(t.hp).toBe(90);
  expect(p.mana).toBe(p.maxMana);
  sim.debug.teleportPlayer(t.x - 3, t.z);
  expect(cast().some((e) => e.kind === 'DamageDealt' && e.targetId === t.id)).toBe(true);
  expect(t.hp).toBeLessThan(90);
});
it.each([sigil, 'witch.abyss_detonation', 'druid.entangling_roots'])(
  'validates %s before either cost or cooldown',
  (skill) => {
    const { w, p } = setup(skill.startsWith('druid'));
    const before = [p.mana, p.secondary];
    const diag = {};
    expect(startAction(w, p, skill, diag)).toBe(false);
    expect(diag).toMatchObject({ reason: 'blocked' });
    w.obstacles = [];
    p.aim = { kind: 'worldPoint', value: { x: 12.01, z: 0 } };
    expect(startAction(w, p, skill, diag)).toBe(false);
    expect(diag).toMatchObject({ reason: 'out-of-range' });
    expect([p.mana, p.secondary]).toEqual(before);
    expect(p.cooldowns.has(skill)).toBe(false);
    p.aim = { kind: 'worldPoint', value: { x: 12, z: 0 } };
    expect(startAction(w, p, skill)).toBe(true);
  },
);
it('allows casting over actual low cover but not inside it, unlike a short wall', () => {
  sim = makeSim({ dungeon: CRYPT_OF_ASHES_COURTYARD });
  const w = sim.debug.world();
  const cover = w.obstacles.find((o) => o.lowCover)!;
  expect(cover.lowCover).toBe(true);
  w.obstacles = [{ ...wall, lowCover: cover.lowCover, height: 1.4 }];
  const a = { x: 0, z: 0 },
    b = { x: 4, z: 0 };
  expect(hasLineOfSight(a, b, w.obstacles)).toBe(false);
  expect(groundCastFailure(w, a, b)).toBeUndefined();
  expect(groundCastFailure(w, a, { x: 2.1, z: 0 })).toBe('blocked');
  w.obstacles = [{ ...wall, height: 1.4 }];
  expect(groundCastFailure(w, a, b)).toBe('blocked');
});
it('uses current gate and breakable state', () => {
  const { w, p } = setup();
  w.obstacles = [{ ...wall, destructible: true }];
  const to = { x: 5, z: 0 };
  expect(groundCastFailure(w, p, to)).toBe('blocked');
  breakDestructibleObstacle(w, wall.id);
  expect(groundCastFailure(w, p, to)).toBeUndefined();
  deactivateArenaGate(w);
  w.gateSpec = { x: 2, z: 0, width: 1, depth: 3, height: 2 };
  activateArenaGate(w);
  expect(groundCastFailure(w, p, to)).toBe('blocked');
  deactivateArenaGate(w);
  expect(groundCastFailure(w, p, to)).toBeUndefined();
});
it('allows visible ground along a real stair', () => {
  const level = TERRACES.find((l) => l.tiles.some((t) => t.from !== t.to))!;
  sim = makeSim({ dungeon: CAMPAIGN_DUNGEONS.find((d) => d.templateId === level.template.id)! });
  const { x, z } = level.tiles.find((t) => t.from !== t.to)!;
  expect(groundCastFailure(sim.debug.world(), { x, z: z - 1 }, { x, z: z + 1 })).toBeUndefined();
});
it('refunds an invalid retarget at activation and emits no zone', () => {
  const { w, p } = setup();
  w.obstacles = [];
  expect(startAction(w, p, sigil)).toBe(true);
  expect(p.mana).toBeLessThan(90);
  p.aim = { kind: 'worldPoint', value: { x: 15, z: 0 } };
  const events = eventsOver(sim, 25);
  expect(events.find((e) => e.kind === 'ActionCancelled')).toMatchObject({
    reason: 'out-of-range',
    spent: { mana: 0 },
  });
  expect(events.some((e) => e.kind === 'ZoneSpawned')).toBe(false);
  expect(p.mana).toBe(90);
  expect(p.cooldowns.has(sigil)).toBe(false);
});
it('keeps pulses from leaking across walls', () => {
  const { w, p } = setup();
  p.aim = { kind: 'worldPoint', value: { x: 1.6, z: 0 } };
  const mob = spawnMobEntity(w, 'ash-stalker', 'test', 3, 0);
  mob.ai = null;
  expect(startAction(w, p, sigil)).toBe(true);
  expect(eventsOver(sim, 55).some((e) => e.kind === 'DamageDealt' && e.targetId === mob.id)).toBe(
    false,
  );
  w.obstacles = [];
  expect(eventsOver(sim, 35).some((e) => e.kind === 'DamageDealt' && e.targetId === mob.id)).toBe(
    true,
  );
});
it('also blocks boss point abilities', () => {
  const { w } = setup();
  sim.debug.spawnBossNow();
  const boss = sim.debug.entities().find((e) => e.kind === 'boss')!;
  Object.assign(boss, { x: 0, z: 0, aim: { kind: 'worldPoint', value: { x: 4, z: 0 } } });
  const skill = w.dungeon.boss.abilities.find(
    (a) => w.catalog.skills[a.skillId]?.targeting === 'worldPoint',
  )!;
  const diag = {};
  expect(startAction(w, boss, skill.skillId, diag)).toBe(false);
  expect(diag).toMatchObject({ reason: 'blocked' });
});
it.each(['mouse', 'stick', 'touch'])(
  'shares the same preview and authoritative point via %s',
  (device) => {
    const { p, w } = setup();
    const canvas = new EventTarget();
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('navigator', {
      getGamepads: () => [{ connected: true, axes: [0, 0, 0.5, 0], buttons: [] }],
    });
    const mouse = new KeyboardMouseInput({
      canvas: canvas as HTMLCanvasElement,
      toWorld: () => ({ x: 7, z: 0 }),
    });
    const touch = new TouchInput();
    touch.setAimPoint({ x: 7, z: 0 });
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'mouse' }));
    const input = device === 'mouse' ? mouse : device === 'stick' ? new GamepadInput() : touch;
    const aim = input.sample(0, 'player').find((c) => c.kind === 'aim');
    expect(aim).toBeDefined();
    for (const c of parseCommands([aim])) sim.enqueue(c);
    const player = sim.step().snapshot.entities.find((e) => e.id === 'player')!;
    expect(player.groundAim?.point.x).toBeCloseTo(7);
    expect(skillReadiness(w.setup.build.skills.find((s) => s.id === sigil)!, player)).toMatchObject(
      { available: false, reason: 'Точка закрыта' },
    );
    expect(startAction(w, p, sigil)).toBe(false);
    expect(p.mana).toBe(90);
    w.obstacles = [];
    expect(startAction(w, p, sigil)).toBe(true);
    expect(p.action?.aimPoint).toEqual(player.groundAim?.point);
    mouse.dispose();
  },
);
