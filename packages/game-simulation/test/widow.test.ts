import { expect, it, describe } from 'vitest';
import { CONTENT_CATALOG, SEED_DUNGEONS, EMBER_VAULT } from '@arpg/game-content';
import { defaultBuildFor } from '@arpg/game-domain';
import { makeSim } from './helpers';

for (const map of ['ember-vault', 'cinder-foundry']) {
  describe(map, () => {
    for (const phase of [1, 2, 3]) {
      it.each(['witch', 'knight', 'druid', 'ranger'] as const)(
        'can sidestep and retaliate in phase ' + phase + ' as %s',
        (hero) => {
          const sim = makeSim({
            dungeon: SEED_DUNGEONS.find((d) => d.id === map)!,
            build: defaultBuildFor(CONTENT_CATALOG, hero),
          });
          sim.debug.spawnBossNow();
          const b = sim.debug.entity('boss')!,
            p = sim.debug.player(),
            world = sim.debug.world();
          sim.debug.teleportPlayer(b.x - 4, b.z);
          b.hp = b.maxHp * (phase === 1 ? 1 : phase === 2 ? 0.5 : 0.2);
          let fan = -1,
            crush = -1,
            reply = -1,
            deadline = -1;
          let lanes: unknown;
          for (let t = 0; t < 350; t++) {
            const base = { actorId: 'player', tick: t };
            const dx = b.x - p.x,
              dz = b.z - p.z,
              d = Math.hypot(dx, dz);
            let dir = { x: 0, z: 0 };
            // Ten ticks to react, then cross the fan and pass beside the boss.
            if (fan >= 0 && t >= fan + 10 && t < fan + 42) dir = { x: 0, z: phase === 3 ? 1 : -1 };
            if (crush >= 0 && t >= crush + 10 && t < crush + 72) dir = { x: 1, z: 0 };
            else if (
              ((crush >= 0 && t >= crush + 72) || (phase === 1 && fan >= 0 && t >= fan + 55)) &&
              d > 1.6
            )
              dir = { x: dx / d, z: dz / d };
            sim.enqueue({ ...base, kind: 'move', dir });
            if (deadline >= 0 && d <= 2 && !p.action) {
              sim.enqueue({
                ...base,
                kind: 'aim',
                target: { kind: 'worldPoint', value: { x: b.x, z: b.z } },
              });
              sim.enqueue({
                ...base,
                kind: 'action-start',
                actionId: world.setup.build.basicSkillId,
              });
            }
            const q = sim.step({ checksum: false });
            for (const e of q.events) {
              if (e.kind === 'TelegraphStarted' && e.sourceId === b.id) {
                if (b.action!.skillId.endsWith('aimed_volley')) fan = t;
                if (b.action!.skillId.endsWith('crush')) crush = t;
              }
              if (e.kind === 'DamageDealt') {
                expect(e.targetId).not.toBe(p.id);
                if (e.targetId === b.id) reply = t;
              }
            }
            if (fan >= 0 && t < fan + 34) {
              const rays = q.snapshot.entities.find((e) => e.id === b.id)!.action!.trajectories;
              if (t === fan) {
                lanes = rays;
                expect(lanes).toHaveLength(5);
              } else expect(rays).toEqual(lanes);
            }
            if (
              fan >= 0 &&
              !b.action &&
              !b.boss!.sequence.length &&
              b.boss!.nextDecisionTick > t + 20
            )
              deadline = b.boss!.nextDecisionTick;
            if (reply >= 0) break;
          }
          expect(fan).toBe(60);
          expect(crush).toBe(phase === 1 ? -1 : 128);
          expect(reply).toBeGreaterThanOrEqual(deadline - (phase === 1 ? 30 : 75));
          expect(reply).toBeGreaterThan(0);
          expect(reply).toBeLessThan(deadline);
          sim.dispose();
        },
      );
    }
  });
}

it('mirrors both warnings after a completed final-phase collapse', () => {
  const sim = makeSim({ dungeon: EMBER_VAULT });
  sim.debug.spawnBossNow();
  const b = sim.debug.entity('boss')!,
    p = sim.debug.player();
  b.hp = b.maxHp * 0.2;
  p.immuneUntilTick = 2000;
  const offsets: number[] = [];
  for (let t = 0; t < 1500 && offsets.length < 4; t++) {
    sim.debug.teleportPlayer(b.x - 4, b.z);
    const q = sim.step({ checksum: false });
    if (q.events.some((e) => e.kind === 'TelegraphStarted' && e.sourceId === b.id)) {
      if (b.action!.skillId.endsWith('aimed_volley'))
        offsets.push(Math.sign(b.action!.direction.z));
      if (b.action!.skillId.endsWith('crush')) offsets.push(Math.sign(b.action!.aimPoint.z - p.z));
    }
  }
  expect(offsets).toEqual([-1, -1, 1, 1]);
  sim.dispose();
});
