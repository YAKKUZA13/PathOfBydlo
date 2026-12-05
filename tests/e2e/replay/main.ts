import { CONTENT_CATALOG, CRYPT_OF_ASHES, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, type CombatCommand } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';

export function makeReplaySimulation(map: 'legacy' | 'courtyard', runId = 'cross-runtime') {
  return new Simulation({
    runId,
    seed: 42,
    catalog: CONTENT_CATALOG,
    dungeon: compileDungeon(
      map === 'courtyard' ? CRYPT_OF_ASHES_COURTYARD : CRYPT_OF_ASHES,
      CONTENT_CATALOG,
    ),
    build: resolveBuild(CONTENT_CATALOG, defaultBuildFor(CONTENT_CATALOG, 'witch')),
    rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
  });
}

export function replay(
  trace: CombatCommand[],
  ticks: number,
  map: 'legacy' | 'courtyard' = 'legacy',
  runId = 'cross-runtime',
) {
  const sim = makeReplaySimulation(map, runId);
  let cursor = 0;
  const hashes: string[] = [];
  try {
    for (let tick = 0; tick < ticks; tick++) {
      while (cursor < trace.length && trace[cursor]!.tick === tick) sim.enqueue(trace[cursor++]!);
      sim.step({ checksum: false });
      if (tick % 300 === 0) hashes.push(sim.getStateHash());
    }
    return {
      hashes,
      finalHash: sim.getStateHash(),
      result: sim.getResult(),
      snapshot: sim.getSnapshot(),
    };
  } finally {
    sim.dispose();
  }
}
(globalThis as unknown as { replay: typeof replay }).replay = replay;
