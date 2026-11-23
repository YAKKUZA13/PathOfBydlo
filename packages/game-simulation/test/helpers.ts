import { CONTENT_CATALOG, CRYPT_OF_ASHES, HOLLOW_VESTIBULE } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import { defaultBuildFor, resolveBuild, type PlayerBuildV1 } from '@arpg/game-domain';
import { Simulation } from '../src/index';
import type { DungeonDefinitionV1 } from '@arpg/game-domain';

export function makeSim(options?: {
  dungeon?: DungeonDefinitionV1;
  build?: PlayerBuildV1;
  seed?: number;
  runId?: string;
}): Simulation {
  const definition = options?.dungeon ?? CRYPT_OF_ASHES;
  const dungeon = compileDungeon(definition, CONTENT_CATALOG);
  const buildInput = options?.build ?? defaultBuildFor(CONTENT_CATALOG, 'witch');
  const build = resolveBuild(CONTENT_CATALOG, buildInput);
  return new Simulation({
    runId: options?.runId ?? 'run-test',
    seed: options?.seed ?? 42,
    catalog: CONTENT_CATALOG,
    dungeon,
    build,
    rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
  });
}

export function makeVestibuleSim(seed = 7): Simulation {
  return makeSim({ dungeon: HOLLOW_VESTIBULE, seed });
}

export function stepFor(sim: Simulation, ticks: number, onTick?: (tick: number) => void): void {
  for (let i = 0; i < ticks; i++) {
    onTick?.(sim.currentTick);
    sim.step();
    if (sim.getSnapshot().outcome) return;
  }
}

/** Steps and accumulates events across the whole window (events reset per tick). */
export function eventsOver(
  sim: Simulation,
  ticks: number,
): import('@arpg/game-domain').CombatEvent[] {
  const events: import('@arpg/game-domain').CombatEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const result = sim.step();
    events.push(...result.events);
    if (result.snapshot.outcome) break;
  }
  return events;
}
