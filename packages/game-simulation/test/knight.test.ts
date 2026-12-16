import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { defaultBuildFor } from '@arpg/game-domain';
import { makeSim, stepFor } from './helpers';
import { spawnMobEntity } from '../src/state';

describe('knight starting build', () => {
  it.each(['basic', 'knight.cleave', 'knight.verdict', 'knight.whirl'])(
    'resolves %s against a pack',
    (actionId) => {
      const sim = makeSim({ build: defaultBuildFor(CONTENT_CATALOG, 'knight') });
      try {
        const world = sim.debug.world(),
          player = sim.debug.player();
        world.obstacles = [];
        player.x = 0;
        player.z = 0;
        sim.debug.setPlayerResource(70, actionId === 'basic' ? 0 : 18);
        const enemies = [
          [-0.5, 1.8],
          [0.5, 1.8],
          [0, -1.7],
        ].map(([x, z]) => spawnMobEntity(world, 'ash-stalker', 'knight-test', x!, z!));
        const hp = enemies.map((e) => e.hp);
        sim.enqueue({
          kind: 'aim',
          actorId: 'player',
          tick: 0,
          target: { kind: 'direction', value: { x: 0, z: 1 } },
        });
        sim.enqueue({ kind: 'action-start', actorId: 'player', tick: 0, actionId });
        sim.step();
        const skill = actionId === 'basic' ? 'knight.basic_cut' : actionId;
        expect(player.action?.skillId).toBe(skill);
        stepFor(sim, CONTENT_CATALOG.skills[skill]!.phases.windupTicks + 1);
        expect(enemies.map((e, i) => e.hp < hp[i]!)).toEqual([
          true,
          true,
          actionId === 'knight.whirl',
        ]);
        if (actionId === 'basic') expect(player.secondary).toBe(6);
        if (actionId === 'knight.whirl') expect(player.secondary).toBe(0);
      } finally {
        sim.dispose();
      }
    },
  );
});
