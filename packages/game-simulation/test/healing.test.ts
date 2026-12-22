import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { defaultBuildFor, type CombatCommand } from '@arpg/game-domain';
import { makeSim, stepFor } from './helpers';

const variants: CombatCommand[] = [
  { kind: 'use-heal', tick: 0, actorId: 'player' },
  { kind: 'action-start', actionId: 'heal', tick: 0, actorId: 'player' },
  { kind: 'action-start', actionId: 'witch.heal', tick: 0, actorId: 'player' },
];

describe.each(['witch', 'knight', 'druid', 'ranger'])('%s healing', (classId) => {
  const build = defaultBuildFor(CONTENT_CATALOG, classId);
  for (const command of variants) {
    it(
      'consumes one charge for ' + ('actionId' in command ? command.actionId : command.kind),
      () => {
        const sim = makeSim({ build });
        try {
          const p = sim.debug.player();
          sim.debug.damagePlayer(p.maxHp - 30);
          sim.enqueue(command);
          sim.enqueue(command);
          const step = sim.step();
          expect(
            step.events.filter((e) => e.kind === 'ActionStarted' && e.actionId === 'witch.heal'),
          ).toHaveLength(1);
          expect(p.hp).toBeCloseTo(classId === 'witch' ? 88.5 : 30 + 0.45 * p.maxHp);
          expect(p.healCharges).toBe(0);
          const healed = p.hp;
          stepFor(sim, 26);
          sim.enqueue({ ...command, tick: sim.currentTick });
          sim.step();
          expect(p.hp).toBe(healed);
          expect(p.healCharges).toBe(0);
          sim.debug.kill('player');
          expect(sim.step().events.some((e) => e.kind === 'PlayerDied')).toBe(true);
          expect(p.hp).toBe(p.maxHp);
          expect(p.healCharges).toBe(1);
        } finally {
          sim.dispose();
        }
      },
    );
  }
  it('preserves full health and does not interrupt recovery', () => {
    const sim = makeSim({ build });
    try {
      const p = sim.debug.player();
      sim.enqueue({ kind: 'action-start', actorId: 'player', actionId: 'basic', tick: 0 });
      sim.step();
      const current = p.action!;
      stepFor(sim, current.activeEndTick - sim.currentTick);
      sim.enqueue({ kind: 'use-heal', actorId: 'player', tick: sim.currentTick });
      const reasons: string[] = [];
      sim.step({
        onCommand: (_c, _t, reason) => {
          if (reason) reasons.push(reason);
        },
      });
      expect(reasons).toEqual(['full-health']);
      expect(p.action?.instanceId).toBe(current.instanceId);
      expect(p.healCharges).toBe(1);
    } finally {
      sim.dispose();
    }
  });
  it('enforces zero charges before and after respawning for every alias', () => {
    const dungeon = {
      ...CRYPT_OF_ASHES,
      combat: {
        ...CRYPT_OF_ASHES.combat!,
        mapRules: [{ ruleId: 'limited_healing', version: 1, parameters: { maxCharges: 0 } }],
      },
    };
    const sim = makeSim({ build, dungeon });
    try {
      const p = sim.debug.player();
      for (const attempt of [1, 2]) {
        if (attempt === 2) {
          sim.debug.kill('player');
          sim.step();
        }
        sim.debug.damagePlayer(p.maxHp - 30);
        expect(p.healCharges).toBe(0);
        for (const c of variants) sim.enqueue({ ...c, tick: sim.currentTick });
        const reasons: string[] = [];
        sim.step({
          onCommand: (_c, _t, reason) => {
            if (reason) reasons.push(reason);
          },
        });
        expect(reasons).toEqual(Array(3).fill('healing-disabled'));
        expect(p.hp).toBe(30);
        expect(p.healCharges).toBe(0);
      }
    } finally {
      sim.dispose();
    }
  });
});

it('keeps the charge if a dodge cancels healing before activation', () => {
  const sim = makeSim();
  try {
    sim.debug.damagePlayer(100);
    sim.enqueue(variants[0]!);
    sim.enqueue({ kind: 'dodge', actorId: 'player', tick: 0, dir: { x: 1, z: 0 } });
    const step = sim.step();
    expect(step.events.some((e) => e.kind === 'ActionCancelled' && e.reason === 'dodge')).toBe(
      true,
    );
    expect(sim.debug.player()).toMatchObject({ hp: 30, healCharges: 1 });
  } finally {
    sim.dispose();
  }
});

it('caps a two-charge build on spawn and respawn without changing its allowance', () => {
  const build = {
    ...defaultBuildFor(CONTENT_CATALOG, 'witch'),
    level: 10,
    passiveIds: ['w.start', 'w.hp1', 'w.hp2'],
  };
  const dungeon = {
    ...CRYPT_OF_ASHES,
    combat: {
      ...CRYPT_OF_ASHES.combat!,
      mapRules: [{ ruleId: 'limited_healing', version: 1, parameters: { maxCharges: 1 } }],
    },
  };
  const sim = makeSim({ build, dungeon });
  try {
    expect(sim.setUp.build.healCharges).toBe(2);
    expect(sim.debug.player().healCharges).toBe(1);
    sim.debug.damagePlayer(1);
    sim.enqueue(variants[0]!);
    sim.step();
    expect(sim.debug.player().hp).toBe(sim.debug.player().maxHp);
    expect(sim.debug.player().healCharges).toBe(0);
    sim.debug.kill('player');
    sim.step();
    expect(sim.debug.player().healCharges).toBe(1);
  } finally {
    sim.dispose();
  }
});
