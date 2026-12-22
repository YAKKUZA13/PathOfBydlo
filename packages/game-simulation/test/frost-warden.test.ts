import { describe, expect, it } from 'vitest';
import { SEED_DUNGEONS } from '@arpg/game-content';
import { resolveHitAttempt } from '../src/combat';
import { makeSim, eventsOver } from './helpers';

const beam = 'frost-warden.beam_sweep';
const fan = 'frost-warden.aimed_volley';
for (const id of ['rime-causeway', 'frost-reliquary']) {
  describe(id, () => {
    function arena() {
      const sim = makeSim({ dungeon: SEED_DUNGEONS.find((d) => d.id === id)! });
      sim.debug.spawnBossNow();
      const b = sim.debug.entity('boss')!,
        p = sim.debug.player(),
        w = sim.debug.world();
      sim.debug.teleportPlayer(b.x, b.z + 4);
      return { sim, b, p, w };
    }
    it.each(['wall', 'range'])('does not start a beam denied by %s', (reason) => {
      const { sim, b, w } = arena();
      if (reason === 'wall')
        w.obstacles.push({
          id: 'test',
          kind: 'box',
          minX: b.x - 1,
          maxX: b.x + 1,
          minZ: b.z + 2,
          maxZ: b.z + 2.5,
          height: 3,
          blocksNav: true,
          blocksProjectiles: true,
          blocksLineOfSight: true,
          destructible: false,
          broken: false,
        });
      else sim.debug.teleportPlayer(b.x, b.z + 10.501);
      eventsOver(sim, 61);
      expect(b.action?.skillId).toBe('frost-warden.skill.aimed_volley');
      sim.dispose();
    });
    const edge = Math.PI / 15;
    const side = edge + Math.asin(0.42 / 5);
    it.each([
      [5, 0, true],
      [5, side, true],
      [5, -side, true],
      [5, side + 0.001, false],
      [5, -side - 0.001, false],
      [10.5, 0, true],
      [10.501, 0, false],
      [10.49, edge + 0.02, false],
      [5, Math.PI, false],
    ] as const)(
      'locks the sector and resolves once at radius %f and angle %f',
      (distance, angle, contact) => {
        const { sim, b, p } = arena();
        const warnings = eventsOver(sim, 61).filter(
          (e) => e.kind === 'TelegraphStarted' && e.sourceId === b.id,
        );
        expect(warnings).toMatchObject([
          { shape: 'sector', angleDeg: 24, tick: 60, endTick: 101, direction: { x: 0, z: 1 } },
        ]);
        const action = b.action!;
        expect(action.skillId).toBe('frost-warden.skill.beam_sweep');
        expect(action.skill.phases.activeTicks).toBe(1);
        sim.debug.teleportPlayer(
          b.x + distance * Math.sin(angle),
          b.z + distance * Math.cos(angle),
        );
        const events = eventsOver(sim, 85);
        expect(action.direction).toEqual({ x: 0, z: 1 });
        const hits = events.filter(
          (e) =>
            e.kind === 'DamageDealt' &&
            e.actionInstanceId === action.instanceId &&
            e.targetId === p.id,
        );
        expect(hits.map((e) => e.tick)).toEqual(contact ? [101] : []);
        sim.dispose();
      },
    );
    it('credits shield damage once, interrupts the warning and preserves a full second across both thresholds', () => {
      const { sim, b, p, w } = arena();
      eventsOver(sim, 61);
      const strike = (amount: number, seq: number) =>
        resolveHitAttempt(w, {
          sourceId: p.id,
          targetId: b.id,
          actionInstanceId: 'shield-test:' + seq,
          skillId: 'witch.basic_void_bolt',
          hitSequence: seq,
          damage: [{ type: 'abyss', baseAmount: amount, tags: [] }],
          avoidance: 'dodgeableStrike',
          blockable: false,
          parryable: false,
          staggerPower: 0,
          knockbackDistance: 0,
          hitPoint: { x: b.x, z: b.z },
          damageMultiplier: 1,
          critChance: 0,
          critMultiplier: 1.5,
        });
      // The default Witch adds 5% damage before shield absorption.
      strike(100, 1);
      expect(b.energyShield).toBe(145);
      expect(b.hp).toBe(b.maxHp);
      strike(200, 2);
      strike(20, 3);
      expect(b.energyShield).toBe(0);
      expect(b.hp).toBe(b.maxHp - 86);
      const losses = w.events.filter((e) => e.kind === 'DamageDealt');
      expect(losses.map((e) => [e.toShield, e.toHp, !!e.shieldBroken])).toEqual([
        [105, 0, false],
        [145, 65, true],
        [0, 21, false],
      ]);
      const tick = w.tick;
      const events = sim.step().events;
      expect(events.filter((e) => e.kind === 'ActionCancelled')).toMatchObject([
        { reason: 'shieldBreak' },
      ]);
      expect(w.telegraphsActive.size).toBe(0);
      expect(sim.getSnapshot().entities.find((e) => e.id === b.id)?.boss?.shieldBreakTick).toBe(
        tick,
      );
      for (const [ratio, phase] of [
        [0.6, 2],
        [0.25, 3],
      ] as const) {
        b.hp = b.maxHp * ratio;
        expect(sim.step().events.filter((e) => e.kind === 'BossPhaseChanged')).toMatchObject([
          { phase },
        ]);
      }
      const starts = eventsOver(sim, 60).filter(
        (e) => e.kind === 'ActionStarted' && e.actorId === b.id,
      );
      expect(starts.map((e) => e.tick)).toEqual([tick + 60]);
      sim.dispose();
    });
    it('interrupts the beam on periodic shield damage', () => {
      const { sim, b, w } = arena();
      b.energyShield = 1;
      sim.debug.applyStatus(b.id, 'burning', 1, 120);
      b.statuses[0] = { ...b.statuses[0]!, nextDotTick: 65 };
      const events = eventsOver(sim, 80);
      expect(events.filter((e) => e.kind === 'DamageDealt' && e.shieldBroken)).toMatchObject([
        { tick: 65, toShield: 1 },
      ]);
      expect(b.boss!.shieldBreakTick).toBe(65);
      expect(w.telegraphsActive.size).toBe(0);
      expect(b.boss!.nextDecisionTick).toBe(125);
      sim.dispose();
    });
    it.each([1, 2, 3])('shows each move alone before combining in phase %i', (phase) => {
      const { sim, b, p } = arena();
      b.hp = b.maxHp * (phase === 1 ? 1 : phase === 2 ? 0.6 : 0.25);
      p.immuneUntilTick = 1500;
      const sequences: string[][] = [];
      for (let t = 0; t < 750; t++) {
        const q = sim.step({ checksum: false });
        if (q.events.some((e) => e.kind === 'ActionActivated' && e.actorId === b.id))
          sequences.push([...b.boss!.sequence]);
      }
      expect(sequences.slice(0, 2)).toEqual([[beam], [fan]]);
      expect(sequences.some((s) => s.includes(beam) && s.includes(fan))).toBe(phase > 1);
      sim.dispose();
    });
  });
}
