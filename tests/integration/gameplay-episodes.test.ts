import { describe, it, expect } from 'vitest';
import { playEpisodes } from '../../scripts/gameplay-episodes';

const episodes = [...playEpisodes()];
function pair(map: string) {
  const rows = episodes.filter((e) => e.dungeonId === map);
  return [rows.find((e) => !e.defend)!, rows.find((e) => e.defend)!] as const;
}

describe('three combat checkpoints from normal spawn', () => {
  it('keeps map populations and identical inputs up to the defensive choice', () => {
    for (const [map, counts] of [
      ['crypt-of-ashes', [2, 2, 2]],
      ['ember-vault', [4, 4]],
      ['rime-causeway', [2, 2]],
    ] as const) {
      const [a, b] = pair(map);
      const tick = a.decisionTick;
      expect(tick).toBe(b.decisionTick);
      expect(a.enemies).toEqual(counts);
      expect(b.enemies).toEqual(counts);
      expect(a.commands.filter((c) => c.tick < tick)).toEqual(
        b.commands.filter((c) => c.tick < tick),
      );
      expect(a.lastLoss?.toHp).toBeGreaterThan(0);
      expect(a.events).toContainEqual(
        expect.objectContaining({
          kind: 'TelegraphStarted',
          actionInstanceId: a.lastDirectLoss!.actionInstanceId,
        }),
      );
    }
  });
  it('lands the sigil on both stalkers, then heals only actual HP loss or dodges the claw', () => {
    const [a, b] = pair('crypt-of-ashes');
    const sigil = a.events.find(
      (e) => e.kind === 'ActionStarted' && e.actionId === 'witch.blood_sigil',
    );
    if (sigil?.kind !== 'ActionStarted') throw Error('Missing sigil');
    const targets = new Set();
    for (const e of a.events)
      if (e.kind === 'DamageDealt' && e.actionInstanceId === sigil.actionInstanceId)
        targets.add(e.targetId);
    expect(targets.size).toBe(2);
    expect(a.events).toContainEqual(expect.objectContaining({ kind: 'DodgeStarted', tick: 103 }));
    expect(a.lastLoss).toMatchObject({ skill: 'mob.ash_stalker_claw', shieldBroken: true });
    const heal = a.events.find((e) => e.kind === 'HealingUsed');
    expect(heal?.amount).toBeCloseTo(a.lastLoss!.toHp);
    expect(heal?.charges).toBe(0);
    expect(a.hp).toBe(130);
    expect(b.lastLoss).toBeNull();
    expect(b.events.some((e) => e.kind === 'HealingUsed')).toBe(false);
    expect(b.events).toContainEqual(
      expect.objectContaining({
        kind: 'HitResolved',
        tick: 312,
        resolution: { result: 'avoided', reason: 'dodgeWindow' },
      }),
    );
  });
  it('distinguishes four incoming bolts from periodic damage on entry', () => {
    const [a, b] = pair('ember-vault');
    expect(a.lastDirectLoss?.skill).toBe('mob.crypt_channeler_bolt');
    expect(a.lastLoss?.skill).toBe('dot:corrupted');
    expect(
      a.events.filter(
        (e) => e.kind === 'ActionStarted' && e.actionId === 'mob.crypt_channeler_bolt',
      ),
    ).toHaveLength(4);
    const launches = a.events.filter((e) => e.kind === 'ActionActivated' && e.actorId !== 'player');
    expect(launches.map((e) => e.tick)).toEqual([87, 132, 177, 222]);
    expect(a.lastDirectLoss!.tick).toBe(139);
    expect(b.lastDirectLoss!.tick).toBe(140);
    expect(a.losses.length).toBeGreaterThan(2);
    expect(b.lastDirectLoss!.toHp).toBeLessThan(a.lastDirectLoss!.toHp);
    expect(b.hp).toBeGreaterThan(a.hp);
    expect(
      b.events.filter((e) => e.kind === 'HitResolved' && e.resolution.result === 'blocked'),
    ).toHaveLength(2);
  });
  it('breaks the shield and avoids the same fan by timing the roll after launch', () => {
    const [a, b] = pair('rime-causeway');
    expect(a.shields[1]!.shield).toBeLessThan(a.shields[0]!.shield);
    expect(a.shields[1]!.hp).toBe(a.shields[0]!.hp);
    expect(a.shields.at(-1)?.shield).toBe(0);
    expect(a.lastLoss?.skill).toBe('frost-warden.skill.aimed_volley');
    const id = a.lastLoss!.actionInstanceId;
    expect(a.losses.filter((e) => e.actionInstanceId === id)).toHaveLength(1);
    expect(b.events).toContainEqual(
      expect.objectContaining({
        kind: 'HitResolved',
        actionInstanceId: id,
        resolution: { result: 'avoided', reason: 'dodgeWindow' },
      }),
    );
    expect(b.hp - a.hp).toBeCloseTo(a.lastLoss!.toHp);
  });
});
