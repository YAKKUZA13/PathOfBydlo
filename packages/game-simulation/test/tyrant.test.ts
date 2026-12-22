import { describe, it, expect } from 'vitest';
import { CONTENT_CATALOG, SEED_DUNGEONS } from '@arpg/game-content';
import { defaultBuildFor } from '@arpg/game-domain';
import { tyrantPlacement } from '../src/tyrant';
import { eventsOver, makeSim } from './helpers';

for (const id of ['hollow-vestibule', 'drowned-cloister', 'magma-spillway']) {
  describe(id, () => {
    function arena(phase: number, hero: 'knight' | 'ranger' = 'knight', distance = 2.55) {
      const sim = makeSim({
        dungeon: SEED_DUNGEONS.find((d) => d.id === id)!,
        build: defaultBuildFor(CONTENT_CATALOG, hero),
      });
      sim.debug.spawnBossNow();
      const boss = sim.debug.entity('boss')!,
        player = sim.debug.player(),
        world = sim.debug.world();
      boss.hp = boss.maxHp * (phase === 1 ? 1 : phase === 2 ? 0.5 : 0.2);
      sim.debug.teleportPlayer(boss.x - distance, boss.z);
      return { sim, boss, player, world };
    }
    for (const [phase, order] of [
      [1, ['arc_slam']],
      [2, ['miasma', 'arc_slam']],
      [3, ['miasma', 'rupture', 'arc_slam']],
      [2, ['miasma', 'rupture']],
      [2, ['arc_slam', 'rupture']],
      [2, ['rupture', 'arc_slam']],
    ] as const) {
      it.each(['knight', 'ranger'] as const)(order.join(' → ') + ' as %s', (hero) => {
        const { sim, boss, player } = arena(phase, hero);
        const melee = hero === 'knight';
        const starts: string[] = [],
          damage: number[] = [],
          parries: number[] = [];
        let pool = -1,
          blast = -1,
          slam = -1,
          last = 60;
        // Put one ability on cooldown to exercise the alternative legal pairs.
        if (phase === 2 && order[0] !== 'miasma') {
          boss.cooldowns.set('bone-tyrant.skill.miasma', 500);
          boss.boss!.lastAbilityId =
            order[0] === 'rupture' ? 'bone-tyrant.arc_slam' : 'bone-tyrant.rupture';
        } else if (phase === 2 && order[1] === 'rupture')
          boss.cooldowns.set('bone-tyrant.skill.arc_slam', 500);
        for (let t = 0; t <= last + 2; t++) {
          const base = { tick: t, actorId: player.id };
          let dir = { x: 0, z: 0 };
          if (pool >= 0 && t >= pool + 10 && t < pool + 42) dir = { x: melee ? 0.5 : 0, z: 1 };
          if (blast >= 0 && t >= blast + 10 && t < blast + 20)
            dir = pool < 0 ? { x: -1, z: 0 } : { x: 0, z: 1 };
          if (
            slam >= 0 &&
            t >= slam - 34 &&
            t < slam &&
            !melee &&
            (pool >= 0 || boss.x - player.x < 3.85)
          )
            dir = pool < 0 ? { x: -1, z: 0 } : { x: 0, z: 1 };
          sim.enqueue({ ...base, kind: 'move', dir });
          sim.enqueue({
            ...base,
            kind: 'aim',
            target: { kind: 'worldPoint', value: { x: boss.x, z: boss.z } },
          });
          if (melee && t === slam - 3) sim.enqueue({ ...base, kind: 'parry' });
          for (const e of sim.step({ checksum: false }).events) {
            if (e.kind === 'ActionStarted' && e.actorId === boss.id) {
              const name = e.actionId.split('.').at(-1)!;
              starts.push(name);
              const action = boss.action!;
              last = starts.length < order.length ? action.endTick + 1 : action.activeStartTick;
              if (name === 'miasma') pool = t;
              if (name === 'rupture') blast = t;
              if (name === 'arc_slam') slam = action.activeStartTick;
            }
            if (e.kind === 'DamageDealt' && e.targetId === player.id) damage.push(t);
            if (e.kind === 'ParrySucceeded') parries.push(t);
          }
        }
        expect(starts).toEqual(order);
        expect(damage).toEqual([]);
        expect(parries).toEqual(melee && slam >= 0 ? [slam] : []);
        sim.dispose();
      });
    }
    it('locks the center, counts down each real pulse and never creates a second pool', () => {
      const { sim, boss, player, world } = arena(2);
      eventsOver(sim, 61);
      const action = boss.action!;
      const center = { ...action.aimPoint };
      sim.debug.teleportPlayer(player.x, player.z + 0.5);
      eventsOver(sim, 41);
      expect(action.aimPoint).toEqual(center);
      expect(tyrantPlacement(world, boss, player)).toBeUndefined();
      const pulses: number[] = [];
      for (let t = 102; t < 282; t++) {
        const q = sim.step({ checksum: false });
        const zone = q.snapshot.entities.find(
          (e) => e.archetypeId === 'bone-tyrant.skill.miasma',
        )?.zone;
        if (t === 130) expect(zone?.nextPulseTick).toBe(131);
        for (const e of q.events)
          if (
            e.kind === 'DamageDealt' &&
            e.targetId === player.id &&
            e.actionInstanceId === action.instanceId
          )
            pulses.push(t);
      }
      expect(pulses).toEqual([131, 161, 191, 221, 251]);
      sim.dispose();
    });
    it('refuses a pool with no walkable escape', () => {
      const { sim, boss, player, world } = arena(2);
      for (const sign of [-1, 1])
        for (const vertical of [false, true]) {
          const x = player.x + (vertical ? 0 : sign),
            z = player.z + (vertical ? sign : 0);
          const dx = vertical ? 2 : 0.1,
            dz = vertical ? 0.1 : 2;
          world.obstacles.push({
            id: 'trap' + sign + vertical,
            kind: 'box',
            minX: x - dx,
            maxX: x + dx,
            minZ: z - dz,
            maxZ: z + dz,
            height: 0.4,
            blocksNav: true,
            blocksProjectiles: false,
            blocksLineOfSight: false,
            destructible: false,
            broken: false,
          });
        }
      expect(tyrantPlacement(world, boss, player)).toBeUndefined();
      eventsOver(sim, 61);
      expect(boss.action?.skillId).not.toBe('bone-tyrant.skill.miasma');
      sim.dispose();
    });
    it('requires leaving the close blast even with a correctly timed parry', () => {
      const { sim, boss, player } = arena(3, 'knight', 2);
      boss.cooldowns.set('bone-tyrant.skill.arc_slam', 500);
      eventsOver(sim, 61);
      expect(boss.action?.skillId).toBe('bone-tyrant.skill.rupture');
      const t = boss.action!.activeStartTick;
      sim.enqueue({
        kind: 'aim',
        target: { kind: 'worldPoint', value: { x: boss.x, z: boss.z } },
        tick: t - 3,
        actorId: player.id,
      });
      sim.enqueue({ kind: 'parry', tick: t - 3, actorId: player.id });
      const hits = eventsOver(sim, 40).filter(
        (e) => e.kind === 'DamageDealt' && e.targetId === player.id,
      );
      expect(hits).toMatchObject([{ tick: t }]);
      sim.dispose();
    });
  });
}
