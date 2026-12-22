import { baselineCases, runScenario } from './gameplay-baseline';

export function* acceptanceRuns(mode: 'original' | 'current' | 'standard') {
  for (const scenario of baselineCases(mode === 'original' ? 'original' : 'current'))
    yield runScenario(scenario, 18000, mode === 'standard' ? 'standard' : 'control');
}

type Observation = Pick<
  ReturnType<typeof runScenario>,
  'dungeonId' | 'classId' | 'outcome' | 'boss' | 'firstBossContact'
>;

// Report missing evidence even when an entire map or boss is absent from the output.
export function coverage(rows: readonly Observation[]) {
  const maps = new Set<string>(),
    pairs = new Set<string>();
  for (const c of baselineCases('current')) {
    maps.add(c.dungeonId);
    pairs.add(c.classId + '/' + c.dungeon.boss.archetypeId);
  }
  for (const row of rows) {
    if (row.outcome === 'victory') maps.delete(row.dungeonId);
    if (row.firstBossContact != null) pairs.delete(row.classId + '/' + row.boss);
  }
  return { mapsWithoutVictory: [...maps], missingBossContacts: [...pairs] };
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode !== 'original' && mode !== 'current' && mode !== 'standard')
    throw Error('Expected original, current or standard');
  const rows = [];
  for (const row of acceptanceRuns(mode)) {
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  if (mode !== 'original') console.error(JSON.stringify(coverage(rows)));
}
