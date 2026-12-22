import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG } from '@arpg/game-content';
import {
  defaultBuildFor,
  stageRulesFor,
  type CombatCommand,
  type CombatEvent,
} from '@arpg/game-domain';
import { Simulation, spawnMobEntity } from '../src';
import { makeSim, stepFor } from './helpers';

const basic = { kind: 'action-start', actorId: 'player', actionId: 'basic', tick: 0 } as const;
const transitions: CombatCommand[] = [
  basic,
  { kind: 'guard', actorId: 'player', enabled: true, tick: 0 },
  { kind: 'parry', actorId: 'player', tick: 0 },
  { kind: 'dodge', actorId: 'player', tick: 0, dir: { x: 1, z: 0 } },
];

describe('greatsword contact boundaries', () => {
  for (const command of transitions) {
    it.each([13, 14, 15, 16])(`${command.kind} on tick %i`, (tick) => {
      const sim = makeSim({ build: defaultBuildFor(CONTENT_CATALOG, 'knight') });
      try {
        const world = sim.debug.world(),
          player = sim.debug.player();
        const target = spawnMobEntity(world, 'ash-stalker', 'test', player.x + 1.6, player.z);
        if (target.ai) target.ai.nextDecisionTick = 1000;
        sim.enqueue({
          kind: 'aim',
          actorId: 'player',
          tick: 0,
          target: { kind: 'direction', value: { x: 1, z: 0 } },
        });
        sim.enqueue(basic);
        sim.enqueue({ ...command, tick });
        const events: CombatEvent[] = [];
        for (let i = 0; i <= 19; i++) events.push(...sim.step({ checksum: false }).events);
        const first = events.find((e) => e.kind === 'ActionStarted' && e.actorId === 'player');
        if (first?.kind !== 'ActionStarted') throw Error('No initial swing');
        const original = events.filter(
          (e) => 'actionInstanceId' in e && e.actionInstanceId === first.actionInstanceId,
        );
        const interrupted = tick === 13 && command.kind !== 'action-start';
        expect(original.filter((e) => e.kind === 'ActionActivated')).toHaveLength(
          interrupted ? 0 : 1,
        );
        expect(
          original.filter((e) => e.kind === 'DamageDealt' && e.targetId === target.id),
        ).toHaveLength(interrupted ? 0 : 1);
        expect(original.filter((e) => e.kind === 'ActionCancelled')).toHaveLength(
          interrupted || tick === 16 ? 1 : 0,
        );
        expect(
          events.filter((e) => e.kind === 'ActionStarted' && e.actorId === 'player'),
        ).toHaveLength(command.kind === 'action-start' && tick === 16 ? 2 : 1);
      } finally {
        sim.dispose();
      }
    });
  }
});

function paidSigil(policy: 'onStart' | 'atActive') {
  const template = makeSim();
  const build = template.setUp.build;
  const skill = { ...build.skills[0]!, costPolicy: policy, cost: { mana: 24, secondary: 5 } };
  const setup = {
    ...template.setUp,
    build: { ...build, skills: [skill, ...build.skills.slice(1)] },
  };
  template.dispose();
  return { setup, skill };
}

describe('cost and replacement', () => {
  it('rejects a deferred payment atomically if the secondary pool runs out', () => {
    const { setup, skill } = paidSigil('atActive');
    const sim = new Simulation(setup);
    try {
      const p = sim.debug.player();
      sim.debug.setPlayerResource(p.maxMana, 5);
      sim.enqueue({ ...basic, actionId: skill.id });
      stepFor(sim, skill.phases.windupTicks);
      sim.debug.setPlayerResource(p.maxMana, 4);
      const { events } = sim.step();
      expect(
        events.find((e) => e.kind === 'ActionCancelled' && e.actorId === 'player'),
      ).toMatchObject({
        reason: 'resource',
        spent: { mana: 0, secondary: 0, healCharges: 0 },
      });
      expect(
        events.some(
          (e) =>
            e.kind === 'ZoneSpawned' || (e.kind === 'ActionActivated' && e.actorId === 'player'),
        ),
      ).toBe(false);
      expect(p.mana).toBe(p.maxMana);
      expect(p.secondary).toBe(4);
      expect(p.cooldowns.has(skill.id)).toBe(false);
    } finally {
      sim.dispose();
    }
  });
  it.each(['cooldown', 'insufficient-resource', 'unknown-skill'] as const)(
    'preserves recovery when denied for %s',
    (reason) => {
      const sim = makeSim();
      try {
        const p = sim.debug.player();
        sim.enqueue(basic);
        stepFor(sim, 10);
        const original = p.action!;
        const id = reason === 'unknown-skill' ? 'missing' : 'witch.blood_sigil';
        if (reason === 'cooldown') p.cooldowns.set(id, 100);
        if (reason === 'insufficient-resource') p.mana = 0;
        sim.enqueue({ ...basic, actionId: id, tick: 10 });
        const results: string[] = [];
        const step = sim.step({
          onCommand: (_c, _t, r) => {
            if (r) results.push(r);
          },
        });
        expect(results).toEqual([reason]);
        expect(step.events.some((e) => e.kind === 'ActionCancelled')).toBe(false);
        expect(p.action).toBe(original);
        expect(p.action?.endTick).toBe(19);
      } finally {
        sim.dispose();
      }
    },
  );
  it.each(['onStart', 'atActive'] as const)(
    'records only actual %s payments on both sides of activation',
    (policy) => {
      const { setup, skill } = paidSigil(policy);
      for (const before of [true, false]) {
        const sim = new Simulation(setup);
        try {
          const p = sim.debug.player();
          sim.debug.setPlayerResource(p.maxMana, 20);
          sim.enqueue({ ...basic, actionId: skill.id });
          const tick = before ? 16 : 18;
          sim.enqueue({ kind: 'dodge', tick, actorId: 'player', dir: { x: 0, z: 1 } });
          const events: CombatEvent[] = [];
          for (let i = 0; i <= tick; i++) events.push(...sim.step({ checksum: false }).events);
          const paid = policy === 'onStart' || !before;
          const cancelled = events.find(
            (e) => e.kind === 'ActionCancelled' && e.actorId === 'player',
          );
          expect(cancelled).toMatchObject({
            reason: 'dodge',
            spent: { mana: paid ? 24 : 0, secondary: paid ? 5 : 0, healCharges: 0 },
          });
          expect(p.secondary).toBe(paid ? 15 : 20);
          expect(p.mana).toBeCloseTo(
            p.maxMana - (paid ? 24 : 0) + (paid ? ((policy === 'onStart' ? tick : 1) * 2) / 60 : 0),
            4,
          );
          expect(events.filter((e) => e.kind === 'ZoneSpawned')).toHaveLength(before ? 0 : 1);
        } finally {
          sim.dispose();
        }
      }
    },
  );
  it('respects explicit defense overrides and heavy windups', () => {
    const heavy = CONTENT_CATALOG.skills['witch.abyss_detonation']!;
    expect(stageRulesFor(heavy, 'windup')).toMatchObject({
      guardCancel: false,
      parryCancel: false,
      dodgeCancel: true,
    });
    expect(
      stageRulesFor(
        {
          ...heavy,
          stageOverrides: { windup: { guardCancel: true, parryCancel: true, dodgeCancel: false } },
        },
        'windup',
      ),
    ).toMatchObject({ guardCancel: true, parryCancel: true, dodgeCancel: false });
  });
  it('does not let a repeated basic erase guard or parry recovery', () => {
    for (const kind of ['parry', 'guard'] as const) {
      const sim = makeSim();
      try {
        sim.enqueue(
          kind === 'parry'
            ? { kind, tick: 0, actorId: 'player' }
            : { kind, tick: 0, actorId: 'player', enabled: true },
        );
        for (let tick = 0; tick < 12; tick++) {
          sim.enqueue({ ...basic, tick });
          sim.step();
          expect(sim.debug.player().action).toBeNull();
        }
        if (kind === 'guard') sim.enqueue({ kind, tick: 12, enabled: false, actorId: 'player' });
        sim.enqueue({ ...basic, tick: 12 });
        sim.step();
        expect(sim.debug.player().action?.startTick).toBe(12);
      } finally {
        sim.dispose();
      }
    }
  });
});
