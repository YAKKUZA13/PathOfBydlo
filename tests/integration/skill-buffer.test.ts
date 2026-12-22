import { describe, it, expect, vi } from 'vitest';
import { parseCommands } from '../../apps/server/src/commands';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import {
  CompositeInput,
  GamepadInput,
  KeyboardMouseInput,
  TouchInput,
  resolveSkillSlots,
} from '../../packages/game-client/src/input';
import { inputTrials } from '../../scripts/gameplay-input';
import { SKILL_BUFFER_TICKS } from '@arpg/game-domain';

const basic = { actorId: 'player', kind: 'action-start', tick: 0, actionId: 'basic' } as const;
const skill = { ...basic, tick: 1, actionId: 'witch.blood_sigil', buffered: true } as const;

describe('one explicit skill behind held attack', () => {
  it('starts and activates exactly once within the window for all 240 offsets', () => {
    const rows = [...inputTrials()];
    expect(rows).toHaveLength(240);
    for (const r of rows) {
      if (r.firstOpenTick - r.press > SKILL_BUFFER_TICKS) {
        expect(r.reason).toBe('input-expired');
        expect(r.starts).toHaveLength(0);
        expect(r.activations).toHaveLength(0);
      } else {
        expect(r.reason).toBeNull();
        expect(r.starts).toEqual([r.firstOpenTick]);
        expect(r.activations).toHaveLength(1);
        expect(r.starts[0]! - r.press).toBeLessThanOrEqual(SKILL_BUFFER_TICKS);
      }
    }
    for (const id of ['witch', 'knight', 'druid', 'ranger'])
      expect(rows.filter((r) => r.classId === id && !r.reason).length).toBeGreaterThanOrEqual(51);
  }, 30000);
  it('does not replay a held gamepad skill on resume', () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    vi.stubGlobal('navigator', {
      getGamepads: () => [{ connected: true, axes: [0, 0, 0, 0], buttons }],
    });
    try {
      const pad = new GamepadInput();
      buttons[2]!.pressed = true;
      const starts = (tick: number) =>
        pad.sample(tick, 'player').filter((c) => c.kind === 'action-start');
      expect(starts(0)).toHaveLength(1);
      pad.reset();
      expect(starts(1)).toHaveLength(0);
      buttons[2]!.pressed = false;
      starts(2);
      buttons[2]!.pressed = true;
      expect(starts(3)).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('keeps the most recent tap in physical order, including a tap released before sampling', () => {
    const keys = new EventTarget();
    vi.stubGlobal('window', keys);
    const keyboard = new KeyboardMouseInput({
      canvas: new EventTarget() as HTMLCanvasElement,
      toWorld: () => null,
    });
    const source = new CompositeInput([keyboard]);
    const tap = (code: string) => {
      for (const name of ['keydown', 'keyup'])
        keys.dispatchEvent(Object.assign(new Event(name), { code, repeat: false }));
    };
    const sim = makeSim();
    try {
      tap('Digit3');
      tap('Digit1');
      const batch = parseCommands(
        resolveSkillSlots(
          source.sample(0, 'player'),
          sim.setUp.build.skills.map((s) => s.id),
        ),
      );
      const reasons: string[] = [];
      for (const c of batch) sim.enqueue(c);
      const result = sim.step({
        onCommand: (_c, _t, r) => {
          if (r) reasons.push(r);
        },
      });
      expect(reasons).toEqual(['replaced']);
      expect(
        result.events.filter((e) => e.kind === 'ActionStarted' && e.actorId === 'player'),
      ).toMatchObject([{ actionId: skill.actionId }]);
      tap('Digit1');
      keys.dispatchEvent(new Event('blur'));
      expect(source.sample(1, 'player').some((c) => c.kind === 'action-start')).toBe(false);
    } finally {
      source.dispose();
      sim.dispose();
      vi.unstubAllGlobals();
    }
  });
  it.each(['death', 'reset', 'dodge-priority'] as const)('drops pending skill on %s', (reason) => {
    const sim = makeSim();
    try {
      const reasons: string[] = [];
      sim.enqueue(basic);
      sim.enqueue(skill);
      for (let tick = 0; tick < 22; tick++) {
        if (tick === 2) {
          if (reason === 'death') sim.debug.kill('player');
          else
            sim.enqueue(
              reason === 'reset'
                ? { kind: 'clear-input', tick, actorId: 'player' }
                : { kind: 'dodge', tick, actorId: 'player', dir: { x: 1, z: 0 } },
            );
        }
        sim.step({
          onCommand: (c, _t, r) => {
            if (c === skill) reasons.push(r ?? 'started');
          },
        });
      }
      expect(reasons).toEqual(['buffered', reason]);
      expect(sim.getTelemetry().skillUsage[skill.actionId]).toBeUndefined();
    } finally {
      sim.dispose();
    }
  });
  it('charges once on release and uses the current manual aim', () => {
    const sim = makeSim();
    try {
      sim.enqueue(basic);
      sim.enqueue(skill);
      const value = { x: -15, z: 1 };
      sim.enqueue({
        kind: 'aim',
        actorId: 'player',
        tick: 8,
        target: { kind: 'worldPoint', value },
      });
      for (let i = 0; i < 10; i++) sim.step();
      const p = sim.debug.player();
      expect(p.mana).toBe(p.maxMana);
      sim.enqueue({ ...basic, tick: 10 });
      sim.step();
      expect(p.action?.aimPoint).toEqual(value);
      expect(p.mana).toBeCloseTo(p.maxMana - 24);
      expect(sim.getTelemetry().skillUsage[skill.actionId]).toBe(1);
    } finally {
      sim.dispose();
    }
  });
  it('prioritizes dodge across devices and refuses an unowned skill', () => {
    const touch = new TouchInput();
    touch.setBasicHeld(true);
    touch.press('skill1');
    touch.press('dodge');
    const batch = new CompositeInput([touch]).sample(0, 'player');
    expect(
      batch
        .filter((c) => c.kind === 'action-start' || c.kind === 'dodge')
        .map((c) => (c.kind === 'action-start' ? c.actionId : c.kind)),
    ).toEqual(['dodge', 'skill1', 'basic']);
    const sim = makeSim();
    try {
      const reasons: string[] = [];
      for (const c of resolveSkillSlots(batch, [skill.actionId])) sim.enqueue(c);
      sim.enqueue({ ...skill, tick: 0, actionId: 'druid.form_bear' });
      sim.step({
        onCommand: (_c, _t, r) => {
          if (r) reasons.push(r);
        },
      });
      expect(reasons).toEqual(['dodge-priority', 'skill-priority', 'unknown-skill']);
      expect(sim.debug.player().dodge).toBeTruthy();
    } finally {
      sim.dispose();
    }
  });
});
