import { expect, it } from 'vitest';
import { Simulation } from '@arpg/game-simulation';
import { combatSetup, frameStats, recordCombat } from '../../apps/web/src/combat-benchmark';

it('uses nearest ranks, a strict 50 ms threshold and no invented latency', () => {
  expect(frameStats([])).toMatchObject({ samples: 0, p95: null });
  expect(frameStats([51, 12, 50])).toEqual({ samples: 3, p50: 50, p95: 51, max: 51, over50ms: 1 });
});

for (const scene of ['courtyard', 'mixed', 'stress'] as const) {
  it(`replays serialized ${scene} inputs without bot decisions`, () => {
    const recorded = recordCombat(scene);
    const sim = new Simulation(combatSetup(scene));
    try {
      let peakMobs = 0;
      let attacks = 0;
      for (const batch of recorded.commands) {
        for (const command of batch) sim.enqueue(JSON.parse(JSON.stringify(command)));
        const { snapshot } = sim.step({
          checksum: false,
          onCommand(c, _tick, reason) {
            if (!reason && c.kind === 'action-start') attacks++;
          },
        });
        peakMobs = Math.max(peakMobs, snapshot.entities.filter((e) => e.kind === 'mob').length);
      }
      expect(peakMobs).toBe({ courtyard: 6, mixed: 2, stress: 25 }[scene]);
      expect(attacks).toBeGreaterThan(0);
      expect(sim.getStateHash()).toBe(recorded.stateHash);
    } finally {
      sim.dispose();
    }
  });
}
