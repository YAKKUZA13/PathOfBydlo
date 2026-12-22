import { it, expect, afterEach, vi } from 'vitest';
import { CONTENT_CATALOG as catalog, SEED_DUNGEONS } from '@arpg/game-content';
import { defaultBuildFor, type CombatEvent, type HitResolution } from '@arpg/game-domain';
import { startAction, spawnMobEntity, type Simulation } from '@arpg/game-simulation';
import { makeSim, eventsOver } from '../../packages/game-simulation/test/helpers';
import { combatCues, playCombatAudio } from '../../apps/web/src/combatAudio';
import { collectFeedback, feedbackFor } from '../../apps/web/src/combatFeedback';

let sim: Simulation | undefined;
afterEach(() => {
  sim?.dispose();
  sim = undefined;
});
const base = { tick: 0, sourceId: 'mob', targetId: 'player', actionInstanceId: 'mob:1' };
function hit(resolution: HitResolution): CombatEvent {
  return { ...base, kind: 'HitResolved', resolution, damageTypes: [], critical: false };
}
const alert: CombatEvent = {
  ...base,
  kind: 'TelegraphStarted',
  telegraphId: 'hazard',
  shape: 'circle',
  center: { x: 0, z: 0 },
  radius: 2,
  angleDeg: 360,
  endTick: 45,
  colorKey: 'nature',
  walkOut: true,
};
const block = hit({ result: 'blocked', damageToShield: 0, damageToHp: 1 });
const parry = hit({ result: 'parried', parryId: 'p' });
const miss: CombatEvent = { ...base, kind: 'AttackMissed', sourceId: 'player' };
const cues = (events: CombatEvent[]) => combatCues(events, null, catalog.skills);

it('uses distinct signals and expires feedback on simulation time', () => {
  const events = [
    block,
    parry,
    miss,
    hit({ result: 'hit', damageToShield: 0, damageToHp: 3 }),
    hit({ result: 'avoided', reason: 'dodgeWindow' }),
  ];
  expect(events.map((e) => cues([e])[0])).toEqual(['block', 'parry', 'miss', 'body', 'avoid']);
  expect(new Set(events.map((e) => feedbackFor(e)?.text)).size).toBe(events.length);
  const seen = collectFeedback([], events, 0);
  expect(seen.map((e) => e.cue)).toEqual(['parry', 'block']);
  expect(collectFeedback(seen, [], 48)).toEqual([]);
});
it('keeps the ground warning audible regardless of event order and suppresses friendly warnings', () => {
  expect(cues([{ ...alert, sourceId: 'player' }])).toEqual([]);
  const mixed = [parry, block, miss, { ...alert, walkOut: false }, alert, alert];
  expect(cues(mixed)).toEqual(['exit']);
  expect(cues(mixed.reverse())).toEqual(['exit']);
  expect(cues([block, block, parry, miss])).toEqual(['parry', 'block']);
});
it('limits rapid lower priority cues across separate render batches', () => {
  const param = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  };
  const osc = { frequency: param, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  const audio = {
    state: 'running',
    currentTime: 0,
    createOscillator: () => osc,
    createGain: () => ({ gain: param, connect: vi.fn() }),
  };
  for (const [time, event] of [
    [0, miss],
    [0.01, alert],
    [0.02, block],
    [0.12, alert],
    [0.2, parry],
  ] as const) {
    audio.currentTime = time;
    playCombatAudio(audio as unknown as AudioContext, [event], null, catalog.skills);
  }
  expect(osc.start.mock.calls.flat()).toEqual([0, 0.01, 0.2]);
});
it('emits healing only for a spent charge and reports actual healing at the cap', () => {
  sim = makeSim();
  const cmd = { kind: 'use-heal', tick: 0, actorId: 'player' } as const;
  sim.enqueue(cmd);
  expect(sim.step().events.some((e) => e.kind === 'HealingUsed')).toBe(false);
  sim.debug.damagePlayer(12);
  sim.enqueue({ ...cmd, tick: 1 });
  const events = sim.step().events.filter((e) => e.kind === 'HealingUsed');
  expect(events).toEqual([
    { kind: 'HealingUsed', tick: 1, actorId: 'player', amount: 12, charges: 0 },
  ]);
  expect(cues(events)).toEqual(['heal']);
});
it.each([true, false])(
  'waits for a whole volley and never reports a hit as a miss (target %s)',
  (present) => {
    sim = makeSim({ build: defaultBuildFor(catalog, 'ranger') });
    const p = sim.debug.player(),
      w = sim.debug.world();
    w.obstacles = [];
    sim.debug.teleportPlayer(0, 0);
    p.secondary = 50;
    p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
    if (present) spawnMobEntity(w, 'ash-stalker', 'test', 3, 0).ai = null;
    expect(startAction(w, p, 'ranger.shrapnel_volley')).toBe(true);
    const id = p.action!.instanceId;
    const relevant = eventsOver(sim, 80).filter(
      (e) => 'actionInstanceId' in e && e.actionInstanceId === id,
    );
    const misses = relevant.filter((e) => e.kind === 'AttackMissed');
    expect(misses).toHaveLength(present ? 0 : 1);
    expect(relevant.some((e) => e.kind === 'HitResolved')).toBe(present);
    if (!present) expect(misses[0]!.tick).toBeGreaterThan(50);
  },
);
it('reports an empty melee swing at contact', () => {
  sim = makeSim({ build: defaultBuildFor(catalog, 'knight') });
  sim.enqueue({ kind: 'action-start', actionId: 'basic', tick: 0, actorId: 'player' });
  const events = eventsOver(sim, 30);
  expect(events.filter((e) => e.kind === 'AttackMissed').map((e) => e.tick)).toEqual([
    events.find((e) => e.kind === 'ActionActivated')!.tick,
  ]);
});
it('shows shield-only damage first, then a single break, stagger window and stacked marks', () => {
  sim = makeSim({
    build: defaultBuildFor(catalog, 'ranger'),
    dungeon: SEED_DUNGEONS.find((d) => d.id === 'rime-causeway')!,
  });
  sim.debug.spawnBossNow();
  const boss = sim.debug.entities().find((e) => e.kind === 'boss')!;
  boss.boss!.nextDecisionTick = 10000;
  sim.debug.teleportPlayer(boss.x - 4, boss.z);
  const p = sim.debug.player();
  p.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  const shoot = () => {
    sim!.enqueue({
      kind: 'action-start',
      actionId: 'basic',
      actorId: 'player',
      tick: sim!.currentTick,
    });
    return eventsOver(sim!, 25);
  };
  expect(boss.energyShield).toBe(250);
  const first = shoot();
  expect(boss.energyShield).toBeLessThan(250);
  expect(boss.hp).toBe(boss.maxHp);
  expect(cues(first)).toContain('armor');
  boss.energyShield = 1;
  boss.boss!.staggerCurrent = boss.boss!.staggerThreshold - 1;
  sim.debug.applyStatus(boss.id, 'bloodMark', 3, 240);
  const second = shoot();
  const frame = sim.getSnapshot();
  const b = frame.entities.find((e) => e.id === boss.id)!;
  expect(second.filter((e) => e.kind === 'DamageDealt' && e.shieldBroken)).toHaveLength(1);
  expect(cues(second)).toEqual(['break', 'stagger']);
  expect(b.statusStacks.bloodMark).toBe(3);
  expect(b.energyShield).toBe(0);
  expect(b.boss!.staggerCurrent).toBe(0);
  const start = second.find((e) => e.kind === 'BossStaggered')!;
  expect(b.boss!.staggeredTicksRemaining).toBe(start.tick + 120 - frame.tick);
  expect(shoot().some((e) => e.kind === 'DamageDealt' && e.shieldBroken)).toBe(false);
});

it('counts successive incoming bolts separately from outgoing hits and rounds only the sum', () => {
  const bolt = hit({ result: 'hit', damageToShield: 0, damageToHp: 18.48 });
  if (bolt.kind !== 'HitResolved') throw new Error('Expected a hit');
  const first = collectFeedback([], [bolt], 0);
  const second = { ...bolt, tick: 6, actionInstanceId: 'other:1' };
  const outgoing = { ...bolt, tick: 4, sourceId: 'player', targetId: 'mob' };
  const burst = collectFeedback(first, [outgoing, second], 6);
  expect(burst.map((item) => item.text)).toEqual(['Получено ×2 · HP −37', 'Попадание · HP −18,5']);
  expect(collectFeedback([], [bolt, outgoing, second], 6)).toEqual(burst);
  expect(collectFeedback(burst, [{ ...bolt, tick: 12 }], 12)[0]?.text).toBe('Получено · HP −18,5');
  expect(first[0]?.incoming?.hits).toBe(1);
});
