import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import { baselineCases, checkRow, runScenario } from '../../scripts/gameplay-baseline';

describe('gameplay baseline', () => {
  const cases = [...baselineCases()];
  it('covers both seeds and every standard class once per map', () => {
    const maps = new Set(cases.map((c) => c.dungeonId));
    expect(maps.size).toBe(8);
    for (const map of maps) {
      const group = cases.filter((c) => c.dungeonId === map);
      expect(group).toHaveLength(8);
      for (const id of ['witch', 'knight', 'druid', 'ranger']) {
        expect(group.filter((c) => c.classId === id).map((c) => c.seed)).toEqual([42, 1337]);
      }
    }
  });
  it('uses the published courtyard for every Crypt case', () => {
    const crypt = cases.filter((c) => c.dungeonId === 'crypt-of-ashes');
    expect(crypt).toHaveLength(8);
    const courtyard = compileDungeon(CRYPT_OF_ASHES_COURTYARD, catalog);
    for (const c of crypt) {
      expect(c.revision).toBe(CRYPT_OF_ASHES_COURTYARD.revision);
      expect(c.dungeon.dungeonRevisionHash).toBe(courtyard.dungeonRevisionHash);
    }
  });
  it('repeats a capped run with the same commands, version and final state', () => {
    const scenario = cases[0]!;
    const row = runScenario(scenario, 120);
    expect(row).toMatchObject({
      outcome: 'timeout',
      ticks: 120,
      firstBossTick: null,
      catalogHash: catalog.catalogHash,
      rulesetHash: catalog.rulesetHash,
      rulesetVersion: catalog.combatRulesetVersion,
      buildHash: scenario.build.hash,
    });
    expect(row.inputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.stateHash).toBeTruthy();
    const saved = JSON.parse(JSON.stringify(row));
    checkRow(runScenario(scenario, 120), saved);
    for (const key of ['inputHash', 'stateHash', 'dungeonRevisionHash', 'outcome']) {
      expect(() => checkRow(row, { ...saved, [key]: 'changed' })).toThrow(
        'crypt-of-ashes/witch/42',
      );
    }
  });
});
