import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import {
  CONTENT_CATALOG as catalog,
  CRYPT_OF_ASHES_COURTYARD,
  ECLIPSE_COURT,
  ROYAL_TOMB,
  SEED_DUNGEONS,
  WAVE_REVISIONS,
  TERRACE_REVISIONS,
} from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, SIMULATION_VERSION, SIM_HZ } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';

const classes = ['witch', 'knight', 'druid', 'ranger'] as const;
const seeds = [42, 1337];
const tickLimit = 18_000;

// The published Crypt uses the courtyard layout.
const ids = [
  'crypt-of-ashes',
  'hollow-vestibule',
  'frost-reliquary',
  'ember-vault',
  'rime-causeway',
  'cinder-foundry',
  'drowned-cloister',
  'magma-spillway',
];
export function* baselineCases(
  revisions: 'original' | 'current' = 'original',
  scenarioSeeds: readonly number[] = seeds,
) {
  const published = [
    CRYPT_OF_ASHES_COURTYARD,
    ...WAVE_REVISIONS,
    ...TERRACE_REVISIONS,
    ECLIPSE_COURT,
    ROYAL_TOMB,
  ];
  for (const id of revisions === 'current' ? [...ids, ECLIPSE_COURT.id, ROYAL_TOMB.id] : ids) {
    const def =
      revisions === 'current'
        ? published.find((d) => d.id === id)
        : id === CRYPT_OF_ASHES_COURTYARD.id
          ? CRYPT_OF_ASHES_COURTYARD
          : SEED_DUNGEONS.find((d) => d.id === id);
    if (!def) throw new Error('Missing baseline map ' + id);
    const dungeon = compileDungeon(def, catalog);
    for (const classId of classes) {
      const build = resolveBuild(catalog, defaultBuildFor(catalog, classId));
      for (const seed of scenarioSeeds) {
        const runId = `validation-${classId}-${seed}`;
        yield { runId, classId, seed, dungeon, build, dungeonId: def.id, revision: def.revision };
      }
    }
  }
}
type Scenario = ReturnType<typeof baselineCases> extends Generator<infer T> ? T : never;
export function runScenario(
  { runId, classId, seed, dungeon, build, dungeonId, revision }: Scenario,
  limit = tickLimit,
  audit?: 'control' | 'standard',
) {
  const inputs = createHash('sha256');
  const sim = new Simulation({
    runId,
    seed,
    catalog,
    dungeon,
    build,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  try {
    const bot = new ValidationPlayer(dungeon, build, audit ?? 'control');
    let firstBossContact: number | null = null;
    let quietTicks = 0,
      lastContact = -Infinity,
      firstContact: number | null = null;
    const deaths: number[] = [];
    let snapshot = sim.getSnapshot();
    let firstBossTick: number | null = null;
    for (let tick = 0; tick < limit && !snapshot.outcome; tick++) {
      const commands = bot.commands(snapshot, tick);
      inputs.update(JSON.stringify(commands));
      for (const command of commands) sim.enqueue(command);
      const step = sim.step({ checksum: false });
      snapshot = step.snapshot;
      bot.observe(step.events);
      for (const event of step.events) {
        if (
          audit &&
          (event.kind === 'HitResolved' || event.kind === 'DamageDealt') &&
          (event.sourceId === 'player' || event.targetId === 'player')
        ) {
          firstContact ??= tick;
          if (event.sourceId === 'boss' || event.targetId === 'boss') firstBossContact ??= tick;
          lastContact = tick;
        }
        if (audit && event.kind === 'PlayerDied') deaths.push(tick);
        if (event.kind === 'EncounterStarted' && event.encounterId === 'boss')
          firstBossTick ??= tick;
      }
      // Opening travel plus ticks beyond a two-second grace period between contacts.
      if (audit && tick - lastContact > 2 * SIM_HZ) quietTicks++;
    }
    return {
      ...(audit && {
        audit,
        simulationVersion: SIMULATION_VERSION,
        firstBossContact,
        defeatSource: sim.getResult()?.defeatSource ?? null,
        boss: dungeon.boss.archetypeId,
        firstContact,
        quietTicks,
        deaths,
      }),
      runId,
      classId,
      seed,
      dungeonId,
      revision,
      dungeonRevisionHash: dungeon.dungeonRevisionHash,
      catalogHash: catalog.catalogHash,
      rulesetHash: catalog.rulesetHash,
      rulesetVersion: catalog.combatRulesetVersion,
      buildHash: build.hash,
      tickLimit: limit,
      inputHash: inputs.digest('hex'),
      ticks: sim.currentTick,
      firstBossTick,
      outcome: snapshot.outcome ?? 'timeout',
      telemetry: sim.getTelemetry(),
      stateHash: sim.getStateHash(),
    };
  } finally {
    sim.dispose();
  }
}

export function checkRow(actual: ReturnType<typeof runScenario>, expected: unknown) {
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(actual)), expected))
    throw new Error(`Baseline mismatch for ${actual.dungeonId}/${actual.classId}/${actual.seed}`);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { check: { type: 'string' } } });
  const reference =
    values.check === undefined
      ? undefined
      : readFileSync(values.check, 'utf8').trimEnd().split(/\r?\n/);
  const cases = [...baselineCases()];
  if (reference && reference.length !== cases.length)
    throw new Error(`Expected ${cases.length} baseline rows, got ${reference.length}`);
  for (const [index, scenario] of cases.entries()) {
    const row = runScenario(scenario);
    if (reference) checkRow(row, JSON.parse(reference[index]!));
    console.log(JSON.stringify(row));
  }
}
