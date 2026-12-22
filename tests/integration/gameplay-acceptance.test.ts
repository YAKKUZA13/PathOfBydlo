import { expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { SIMULATION_VERSION } from '@arpg/game-domain';
import { revisionKey, seedDb } from '../../apps/server/src/store';
import { baselineCases, runScenario } from '../../scripts/gameplay-baseline';
import { coverage } from '../../scripts/gameplay-acceptance';

const current = [...baselineCases('current')];

it('audits the eight current server revisions while retaining the historical control', () => {
  const db = seedDb(catalog);
  expect(current).toHaveLength(64);
  for (const c of current) {
    const rev = db.dungeons[c.dungeonId]!.currentRevision;
    expect(c.revision).toBe(rev);
    expect(c.dungeon.dungeonRevisionHash).toBe(
      db.revisions[revisionKey(c.dungeonId, rev)]!.revisionHash,
    );
  }
  const original = [...baselineCases()];
  expect(
    original.filter(
      (c, i) => c.dungeon.dungeonRevisionHash !== current[i]!.dungeon.dungeonRevisionHash,
    ),
  ).toHaveLength(7 * 8);
});

it('keeps control commands and state identical while measuring gaps', () => {
  const c = current[0]!;
  const plain = runScenario(c, 120);
  const measured = runScenario(c, 120, 'control');
  expect(measured).toMatchObject(plain);
  expect(measured.simulationVersion).toBe(SIMULATION_VERSION);
  expect(measured.firstContact).toBeGreaterThan(0);
  expect(measured.quietTicks).toBe(measured.firstContact);
  expect(measured.firstBossContact).toBeNull();
  expect(measured.deaths).toEqual([]);
});

it('requires combat contact independently of map completion and ignores duplicate pairs', () => {
  const rows = current.map((c) => ({
    dungeonId: c.dungeonId,
    classId: c.classId,
    boss: c.dungeon.boss.archetypeId,
    firstBossContact: null,
    outcome: 'victory' as const,
  }));
  expect(coverage([]).mapsWithoutVictory).toHaveLength(8);
  expect(coverage(rows).missingBossContacts).toHaveLength(16);
  const observed = rows.map((row) => ({ ...row, firstBossContact: 0 }));
  expect(coverage(observed)).toEqual({ mapsWithoutVictory: [], missingBossContacts: [] });
  expect(coverage(observed.slice(8)).mapsWithoutVictory).toEqual(['crypt-of-ashes']);
});
