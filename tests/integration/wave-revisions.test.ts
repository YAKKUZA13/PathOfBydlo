import { it, expect } from 'vitest';
import { CONTENT_CATALOG as catalog, SEED_DUNGEONS, WAVE_REVISIONS } from '@arpg/game-content';
import { compileDungeon, validateDungeon } from '@arpg/game-dungeon';
import { encounterCount } from '@arpg/game-domain';
import { mergeSeedDungeons, seedDb } from '../../apps/server/src/store';
import { variants, trial } from '../../scripts/gameplay-waves';

const selected: Record<string, string> = {
  'hollow-vestibule': 'duo90',
  'frost-reliquary': 'guard',
  'ember-vault': 'pairs45',
  'rime-causeway': 'late',
  'cinder-foundry': 'spider45',
  'drowned-cloister': 'late',
};
it('adds six measured layouts while retaining the pinned originals and map limits', () => {
  const db = seedDb(catalog);
  expect(WAVE_REVISIONS.map((m) => m.id).sort()).toEqual(Object.keys(selected).sort());
  for (const map of WAVE_REVISIONS) {
    const original = SEED_DUNGEONS.find((m) => m.id === map.id)!;
    const template = catalog.templates[map.templateId]!;
    const total = original.encounters.reduce((n, g) => n + encounterCount(g), 0);
    const compiled = compileDungeon(map, catalog);
    expect(map).toEqual(variants(original).get(selected[map.id]!));
    expect(validateDungeon(map, catalog).valid).toBe(true);
    expect(compiled.encounters.reduce((n, g) => n + g.count, 0)).toBe(total);
    expect(total).toBeLessThanOrEqual(template.maxMobs);
    expect(compiled.encounters.length).toBeLessThanOrEqual(template.maxEncounters);
    for (const group of compiled.encounters)
      expect(group.count).toBeLessThanOrEqual(template.maxAliveMobs);
    expect(db.dungeons[map.id]?.currentRevision).toBe(2);
    expect(db.revisions[map.id + ':1']?.definition).toEqual(original);
    expect(db.revisions[map.id + ':2']?.revisionHash).toBe(compiled.dungeonRevisionHash);
  }
  expect(mergeSeedDungeons(db, catalog)).toBe(false);
});
it('appends after a higher official revision and leaves edited maps untouched', () => {
  const db = seedDb(catalog);
  for (const id of ['ember-vault', 'rime-causeway']) {
    const old = db.revisions[id + ':1']!;
    const definition = {
      ...old.definition,
      revision: 2,
      ...(id === 'rime-causeway' ? { title: 'Edited' } : {}),
    };
    db.revisions[id + ':2'] = {
      ...old,
      revision: 2,
      definition,
      playCount: 7,
      revisionHash: compileDungeon(definition, catalog).dungeonRevisionHash,
    };
  }
  const saved = structuredClone(db.revisions);
  expect(mergeSeedDungeons(db, catalog)).toBe(true);
  for (const [key, record] of Object.entries(saved)) expect(db.revisions[key]).toEqual(record);
  expect(db.dungeons['rime-causeway']?.currentRevision).toBe(2);
  expect(db.revisions['ember-vault:3']?.playCount).toBe(0);
  expect(mergeSeedDungeons(db, catalog)).toBe(false);
});
it('replays the foundry approach with the same pulse and bite timings', () => {
  const map = WAVE_REVISIONS.find((m) => m.id === 'cinder-foundry')!;
  const run = () => trial(map, 'spider45', 'witch', 1337);
  const row = run();
  expect(row.bites.length).toBeGreaterThan(0);
  expect(row.pulses.length).toBeGreaterThan(0);
  expect(row.pulseOverlap).toBe(0);
  expect(row.result).toBe('boss');
  expect(run()).toEqual(row);
});
