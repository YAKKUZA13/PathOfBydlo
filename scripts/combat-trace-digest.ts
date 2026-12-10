import { createHash } from 'node:crypto';
import {
  CONTENT_CATALOG,
  CRYPT_OF_ASHES,
  CRYPT_OF_ASHES_COURTYARD,
  HOLLOW_VESTIBULE,
} from '@arpg/game-content';
import { defaultBuildFor, hashData, resolveBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';

// The optional benchmark mode holds the RNG seed fixed across engine tarball revisions.
const catalog = process.argv.includes('--same-combat-identity')
  ? { ...CONTENT_CATALOG, catalogHash: hashData({ ...CONTENT_CATALOG, assetManifestHash: undefined, catalogHash: undefined }) }
  : CONTENT_CATALOG;
const build = resolveBuild(catalog, defaultBuildFor(catalog, 'witch'));
const runs = [];
for (const definition of [CRYPT_OF_ASHES, HOLLOW_VESTIBULE, CRYPT_OF_ASHES_COURTYARD]) {
  const dungeon = compileDungeon(definition, catalog);
  for (const seed of [7, 417, 1348]) {
    const simulation = new Simulation({
      catalog,
      dungeon,
      build,
      seed,
      runId: `${dungeon.id}-${seed}`,
      rulesetVersion: catalog.combatRulesetVersion,
    });
    const digest = createHash('sha256');
    let steps = 0,
      events = 0;
    try {
      for (let tick = 0; tick < 1200; tick++) {
        const command = { tick, actorId: 'player' };
        if (tick % 120 === 0)
          simulation.enqueue({
            ...command,
            kind: 'move',
            dir: { x: 0.6, z: tick % 240 === 0 ? 0.4 : -0.4 },
          });
        if (tick % 30 === 15) {
          simulation.enqueue({
            ...command,
            kind: 'aim',
            target: { kind: 'direction', value: { x: 1, z: 0 } },
          });
          simulation.enqueue({ ...command, kind: 'action-start', actionId: build.basicSkillId });
        }
        if (tick % 140 === 40)
          simulation.enqueue({ ...command, kind: 'dodge', dir: { x: -1, z: 0 } });
        const step = simulation.step();
        digest.update(JSON.stringify([step.stateHash, step.events]));
        steps++;
        events += step.events.length;
        if (step.snapshot.outcome) break;
      }
      runs.push({ dungeon: dungeon.id, seed, steps, events, sha256: digest.digest('hex') });
    } finally {
      simulation.dispose();
    }
  }
}
console.log(JSON.stringify(runs, null, 2));
