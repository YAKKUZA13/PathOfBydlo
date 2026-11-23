import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
const build = resolveBuild(CONTENT_CATALOG, defaultBuildFor(CONTENT_CATALOG, 'witch'));
const dungeon = compileDungeon(CRYPT_OF_ASHES, CONTENT_CATALOG);
const sim = new Simulation({
  runId: 'acceptance',
  seed: 42,
  catalog: CONTENT_CATALOG,
  dungeon,
  build,
  rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
});
const player = new ValidationPlayer(dungeon, build),
  trace = [],
  milestones = [];
for (let i = 0; i < 36000 && !sim.getSnapshot().outcome; i++) {
  const commands = player.commands(sim.getSnapshot(), sim.currentTick);
  trace.push(...commands);
  for (const c of commands) sim.enqueue(c);
  const step = sim.step({ checksum: false });
  player.observe(step.events);
  for (const e of step.events)
    if (['EncounterStarted', 'EncounterCleared', 'PlayerDied', 'RunCompleted'].includes(e.kind))
      milestones.push(e);
  if (i % 3000 === 0)
    console.log(
      i,
      sim
        .getSnapshot()
        .entities.filter((e) => ['player', 'boss', 'mob'].includes(e.kind))
        .map((e) => [e.kind, e.hp, e.pose.position.x, e.pose.position.z]),
    );
}
mkdirSync('artifacts/acceptance', { recursive: true });
writeFileSync(
  'artifacts/acceptance/run.json',
  JSON.stringify({ result: sim.getResult(), milestones, lastSnapshot: sim.getSnapshot() }),
);
writeFileSync('artifacts/acceptance/trace.json', JSON.stringify(trace));
console.log(JSON.stringify({ result: sim.getResult(), milestones }, null, 2));
assert.equal(sim.getResult()?.outcome, 'victory');
assert.equal(sim.getResult()?.telemetry.comboTriggerRate! > 0, true);
sim.dispose();
