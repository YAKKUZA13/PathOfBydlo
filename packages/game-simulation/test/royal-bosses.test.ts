import { expect, it } from 'vitest';
import { ECLIPSE_COURT, ROYAL_TOMB } from '@arpg/game-content';
import { makeSim } from './helpers';

it.each([ECLIPSE_COURT, ROYAL_TOMB])(
  '$title telegraphs and releases all three boss attacks',
  (dungeon) => {
    const sim = makeSim({ dungeon });
    try {
      sim.debug.spawnBossNow();
      const boss = sim.debug.entity('boss')!;
      expect(boss.archetypeId).toBe(dungeon.boss.archetypeId);
      sim.debug.teleportPlayer(boss.x - 3, boss.z);
      sim.debug.player().immuneUntilTick = 1200;
      const started = new Map<string, string>();
      const warnings = new Set<string>();
      const released = new Set<string>();
      for (let tick = 0; tick < 1200 && released.size < 3; tick++) {
        for (const event of sim.step({ checksum: false }).events) {
          if (event.kind === 'ActionStarted' && event.actorId === boss.id)
            started.set(event.actionInstanceId, event.actionId);
          if (event.kind === 'TelegraphStarted' && event.sourceId === boss.id)
            warnings.add(event.actionInstanceId);
          if (event.kind === 'ActionActivated' && event.actorId === boss.id) {
            expect(warnings.has(event.actionInstanceId)).toBe(true);
            released.add(started.get(event.actionInstanceId)!);
          }
        }
      }
      expect(released).toEqual(
        new Set(dungeon.boss.selectedAbilityIds.map((id) => id.replace('.', '.skill.'))),
      );
    } finally {
      sim.dispose();
    }
  },
);
