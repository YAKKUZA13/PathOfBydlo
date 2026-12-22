import {
  canonicalJson,
  catalogIssue,
  resolveBuild,
  RUN_TICK_LIMIT,
  type ContentCatalog,
} from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';
import { revisionKey, type Db } from './store';

/** Offline verification only. Never opens a session or calls the reward path. */
export function verifySavedRun(db: Db, runId: string, runtime: ContentCatalog) {
  const run = db.runs[runId];
  if (!run?.result || run.playtest || !run.inputBatches || !run.commandTrace || !run.catalogHash)
    throw new Error(
      'Нужен завершённый забег на опубликованной карте с журналом команд и границами пакетов.',
    );
  const record = db.revisions[revisionKey(run.dungeonId, run.revision)];
  if (
    !record ||
    record.simulationVersion !== run.simulationVersion ||
    record.catalogHash !== run.catalogHash ||
    record.revisionHash !== run.revisionHash ||
    record.contentHash !== run.contentHash
  )
    throw new Error('Восстановите исходную ревизию карты из резервной копии.');
  const catalog = db.catalogs[run.catalogHash];
  const issue = catalogIssue(run.catalogHash, catalog, runtime, run.simulationVersion);
  if (issue) throw new Error(issue.message);
  if (
    !catalog ||
    run.rulesetVersion !== catalog.combatRulesetVersion ||
    run.rulesetHash !== catalog.rulesetHash
  )
    throw new Error(
      'Версия правил забега не совпадает с каталогом. Используйте исходную версию сервера.',
    );
  const dungeon = compileDungeon(record.definition, catalog);
  const build = resolveBuild(catalog, run.build);
  if (
    dungeon.dungeonRevisionHash !== run.revisionHash ||
    dungeon.contentHash !== run.contentHash ||
    build.hash !== run.buildHash
  )
    throw new Error('Изменились карта или сборка героя. Восстановите исходные данные забега.');
  const sim = new Simulation({
    catalog,
    dungeon,
    build,
    runId,
    seed: run.seed,
    rulesetVersion: run.rulesetVersion,
  });
  try {
    let cursor = 0,
      batch = 0;
    const ticks = run.result.durationTicks;
    for (let tick = 0; tick < ticks; tick++) {
      const next = run.inputBatches[batch];
      if (next?.tick === tick) {
        if (!Number.isInteger(next.end) || next.end <= cursor || next.end > run.commandTrace.length)
          throw new Error('Повреждены границы пакета команд.');
        while (cursor < next.end) sim.enqueue(run.commandTrace[cursor++]!);
        batch++;
      }
      if (sim.step({ checksum: false }).snapshot.outcome) break;
    }
    if (sim.currentTick > RUN_TICK_LIMIT && !sim.getSnapshot().outcome)
      sim.debug.forceOutcome('defeat');
    const result = sim.getResult();
    if (
      batch !== run.inputBatches.length ||
      cursor !== run.commandTrace.length ||
      !result ||
      canonicalJson(result) !== canonicalJson(run.result)
    )
      throw new Error(
        'Повтор разошёлся с сохранённым результатом. Проверьте журнал команд и версию симуляции.',
      );
    return result;
  } finally {
    sim.dispose();
  }
}
