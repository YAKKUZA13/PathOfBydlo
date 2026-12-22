import type { ContentCatalog } from '../contracts/catalog';
import { hashData } from '../math/hash';

// Version executable behavior separately. Catalog identity also seeds combat RNG.
export const SIMULATION_VERSION = 'simulation-0.3';
export function catalogIssue(
  expected: string,
  pinned: ContentCatalog | undefined,
  runtime: ContentCatalog,
  simulationVersion: string | undefined,
) {
  if (!pinned)
    return {
      code: 'CATALOG_UNAVAILABLE',
      message:
        'Каталог этой ревизии отсутствует. Выберите новую ревизию или восстановите исходный каталог из резервной копии.',
    };
  const { catalogHash, ...content } = pinned;
  if (catalogHash !== expected || hashData(content) !== expected)
    return {
      code: 'CATALOG_HASH_MISMATCH',
      message:
        'Содержимое каталога изменилось. Восстановите закреплённый каталог из резервной копии или выберите другую ревизию.',
    };
  const differentVersion = pinned.combatRulesetVersion !== runtime.combatRulesetVersion;
  if (
    differentVersion ||
    pinned.rulesetHash !== runtime.rulesetHash ||
    simulationVersion !== SIMULATION_VERSION
  ) {
    const reason = differentVersion
      ? `Правила карты — ${pinned.combatRulesetVersion}, текущие правила — ${runtime.combatRulesetVersion}.`
      : pinned.rulesetHash !== runtime.rulesetHash
        ? 'Параметры боя этой карты отличаются от текущих.'
        : `Ревизия рассчитана на другую версию симуляции (${simulationVersion ?? 'версия не указана'}). Сейчас используется ${SIMULATION_VERSION}.`;
    return {
      code: 'RULESET_UNAVAILABLE',
      message:
        reason +
        ' Выберите новую ревизию. Автор может открыть копию в редакторе, проверить бой и опубликовать её заново.',
    };
  }
}
