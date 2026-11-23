import {
  defaultBuildFor,
  resolveBuild,
  type ContentCatalog,
  type DungeonDefinitionV1,
} from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
export interface ValidationTrial {
  classId: string;
  seed: number;
  outcome: string;
  ticks: number;
  attemptsUsed: number;
  peakActors: number;
  peakProjectiles: number;
  peakZones: number;
}
export async function validateCombat(
  definition: DungeonDefinitionV1,
  catalog: ContentCatalog,
): Promise<ValidationTrial[]> {
  const dungeon = compileDungeon(definition, catalog),
    trials: ValidationTrial[] = [];
  for (const classId of Object.keys(catalog.classes))
    for (const seed of [42, 1337]) {
      const build = resolveBuild(catalog, defaultBuildFor(catalog, classId));
      const sim = new Simulation({
        runId: `validation-${classId}-${seed}`,
        seed,
        catalog,
        dungeon,
        build,
        rulesetVersion: catalog.combatRulesetVersion,
      });
      const player = new ValidationPlayer(dungeon, build);
      let peakActors = 0,
        peakProjectiles = 0,
        peakZones = 0;
      try {
        for (let tick = 0; tick < 18000 && !sim.getSnapshot().outcome; tick++) {
          const snapshot = sim.getSnapshot();
          for (const c of player.commands(snapshot, sim.currentTick)) sim.enqueue(c);
          const step = sim.step({ checksum: false });
          player.observe(step.events);
          peakActors = Math.max(
            peakActors,
            step.snapshot.entities.filter((e) => e.kind === 'mob' || e.kind === 'boss').length,
          );
          peakProjectiles = Math.max(
            peakProjectiles,
            step.snapshot.entities.filter((e) => e.projectile).length,
          );
          peakZones = Math.max(peakZones, step.snapshot.entities.filter((e) => e.zone).length);
          if (peakActors > 26 || peakProjectiles > 220 || peakZones > 24) break;
          if (tick % 240 === 0) await new Promise<void>((r) => setImmediate(r));
        }
        trials.push({
          classId,
          seed,
          outcome: sim.getSnapshot().outcome ?? 'timeout',
          ticks: sim.currentTick,
          attemptsUsed: sim.getTelemetry().attemptsUsed,
          peakActors,
          peakProjectiles,
          peakZones,
        });
      } finally {
        sim.dispose();
      }
    }
  return trials;
}
