import { describe, expect, it, vi } from 'vitest';
import { CombatTrace } from '../../apps/web/src/combat-trace';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { KeyboardMouseInput } from '../../packages/game-client/src/input/keyboardMouse';
import { resolveSkillSlots } from '../../packages/game-client/src/input';
import type { CombatCommand, CombatEvent } from '@arpg/game-domain';

const basic = { actorId: 'player', kind: 'action-start', actionId: 'basic', tick: 0 } as const;
const damage = {
  kind: 'DamageDealt',
  tick: 4,
  sourceId: 'enemy',
  targetId: 'player',
  actionInstanceId: 'enemy:1',
  amount: 7,
  toShield: 2,
  toHp: 5,
  critical: false,
  damageTypes: ['fire'],
} as const;

describe('combat trace', () => {
  it('records a short tap, suppressed repeats and cancellation without changing the replay', () => {
    const sim = makeSim(),
      control = makeSim(),
      trace = new CombatTrace(() => 7);
    const keyboard = new EventTarget();
    vi.stubGlobal('window', keyboard);
    const input = new KeyboardMouseInput({
      canvas: new EventTarget() as HTMLCanvasElement,
      toWorld: () => null,
      onPress: (key) => trace.press(key),
    });
    try {
      for (const type of ['keydown', 'keyup'])
        keyboard.dispatchEvent(Object.assign(new Event(type), { code: 'Digit1', repeat: false }));
      for (let tick = 0; tick < 42; tick++) {
        const raw = input.sample(tick, 'player');
        const commands: CombatCommand[] = resolveSkillSlots(raw, ['witch.blood_sigil']);
        if (tick === 0) commands.push(basic, { ...basic });
        if (tick === 1)
          commands.push({ kind: 'dodge', tick, actorId: 'player', dir: { x: 1, z: 0 } });
        trace.sample(commands, raw);
        for (const c of commands) {
          sim.enqueue(c);
          control.enqueue(c);
        }
        const step = sim.step({ onCommand: trace.applied });
        trace.observe(step.snapshot, step.events);
        trace.submit(step.snapshot);
        const original = control.step();
        expect(step.events).toEqual(original.events);
        expect(step.stateHash).toBe(original.stateHash);
      }
      const report = trace.report();
      expect(report.presses.map((p) => p.status)).toEqual([
        'accepted',
        'skill-priority',
        'skill-priority',
        'accepted',
      ]);
      expect(report.actions[report.presses[0]!.instanceId!]).toMatchObject({
        firstFrameTick: 0,
        cancellation: { tick: 1, reason: 'dodge' },
      });
      expect(report.presses[3]).toMatchObject({ appliedTick: 1, firstFrameTick: 1 });
    } finally {
      input.dispose();
      vi.unstubAllGlobals();
      sim.dispose();
      control.dispose();
    }
  });
  it('separates packet round trip, missing snapshots and late rendering', () => {
    let time = 0;
    const trace = new CombatTrace(() => time);
    const sim = makeSim();
    const frame = sim.getSnapshot();
    sim.dispose();
    trace.submit(frame);
    trace.press('basic');
    trace.sample([basic]);
    const id = trace.send([basic], [basic]);
    const events: CombatEvent[] = [
      {
        kind: 'ActionStarted',
        actorId: 'player',
        actionInstanceId: 'player:1',
        actionId: 'witch.basic_void_bolt',
        tick: 0,
      },
      { kind: 'ActionActivated', actorId: 'player', actionInstanceId: 'player:1', tick: 9 },
    ];
    time = 80;
    trace.response(id, events);
    const next = { ...frame, tick: 11 };
    trace.observe(next, events);
    time = 97;
    trace.submit(next);
    const report = trace.report();
    expect(report.requests[0]).toMatchObject({ roundTripMs: 80, firstFrameMs: 97 });
    expect(report.frameGaps[0]?.durationMs).toBe(97);
    expect(report.unsampledTicks).toBe(11);
    expect(report.presses[0]?.instanceId).toBe('player:1');
    expect(report.actions['player:1']?.activatedTick).toBe(9);
    expect(report.actions['player:1']?.firstFrameMs).toBeUndefined();
  });
  it('attributes delayed damage to its original skill and separates status damage', () => {
    const sim = makeSim(),
      trace = new CombatTrace();
    const frame = sim.getSnapshot();
    sim.dispose();
    trace.observe({ ...frame, tick: 4 }, [
      {
        kind: 'ActionStarted',
        actorId: 'enemy',
        actionInstanceId: 'enemy:1',
        actionId: 'fireball',
        tick: 0,
      },
      damage,
    ]);
    trace.observe({ ...frame, tick: 10 }, [
      { ...damage, tick: 8 },
      { ...damage, tick: 9, actionInstanceId: 'dot:burn' },
    ]);
    expect(trace.report()).toMatchObject({
      firstContactTick: 4,
      lastContactTick: 9,
      combatSpanTicks: 6,
      ticksSinceContact: 1,
      incomingBySkill: { fireball: 14, 'dot:burn': 7 },
      lastDamage: { sourceId: 'enemy', skill: 'dot:burn', tick: 9 },
    });
  });

  it('separates approach from contact and only counts retreat pursuit on adjacent ticks', () => {
    let ms = 0;
    const trace = new CombatTrace(() => ms, 30);
    const sim = makeSim();
    const snapshot = sim.getSnapshot();
    sim.dispose();
    const hero = snapshot.entities.find((e) => e.kind === 'player')!;
    const at = (x: number) => ({ ...hero.pose, position: { ...hero.pose.position, x } });
    const frame = (tick: number) => ({
      ...snapshot,
      tick,
      entities: [
        { ...hero, pose: at(tick), locomotion: tick === 0 ? ('idle' as const) : ('walk' as const) },
        ...['enemy', 'other'].map((id, index) => ({
          ...hero,
          id,
          kind: 'mob' as const,
          encounterId: 'group',
          pose: at(tick + 3 + index),
          action: {
            instanceId: id + ':1',
            actorId: id,
            actionId: 'fireball',
            startTick: 0,
            activeStartTick: 4,
            activeEndTick: 5,
            endTick: 8,
            snapshotHash: 'x',
            committedMana: 0,
            committedSecondary: 0,
            aimPoint: { x: 0, z: 0 },
          },
        })),
      ],
    });
    trace.observe(frame(0), [{ kind: 'EncounterStarted', encounterId: 'group', tick: 0 }]);
    trace.submit(frame(0));
    trace.observe(frame(1), []);
    ms = 33.34;
    trace.submit(frame(1));
    trace.observe(frame(4), [damage, { kind: 'EncounterCleared', tick: 4, encounterId: 'group' }]);
    expect(trace.report()).toMatchObject({
      frameGaps: [],
      encounters: [{ approachTicks: 4, combatSpanTicks: 1, endTick: 4 }],
      unsampledTicks: 2,
      chaseTicks: 1,
      idleTicks: 1,
      peakWindups: 2,
    });
  });
});

it('matches out-of-order worker receipts to identical presses across buffering', () => {
  const trace = new CombatTrace();
  const batch = [{ ...basic }, { ...basic }];
  trace.sample(batch);
  expect(trace.workerIds([...batch, { ...basic }])).toEqual([0, 1, -1]);
  trace.receiveWorker([
    { id: 1, tick: 2, reason: 'cooldown' },
    { id: 0, tick: 2, reason: 'buffered' },
  ]);
  trace.receiveWorker([{ id: 0, tick: 4, instanceId: 'player:1' }]);
  expect(trace.report().presses).toMatchObject([
    { status: 'accepted', bufferedTick: 2, appliedTick: 4, instanceId: 'player:1' },
    { status: 'cooldown', appliedTick: 2 },
  ]);
});
