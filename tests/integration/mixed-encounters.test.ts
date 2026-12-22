import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  CONTENT_CATALOG as catalog,
  CRYPT_OF_ASHES_COURTYARD,
  EMBER_VAULT,
} from '@arpg/game-content';
import { type DungeonDefinitionV1, encounterCount } from '@arpg/game-domain';
import { applyEditorCommand } from '@arpg/game-editor';
import {
  parseDungeon,
  validateDungeon,
  compileDungeon,
  assessDifficulty,
} from '@arpg/game-dungeon';
import {
  createDraft,
  saveDraftDefinition,
  loadOwnDraft,
  validateDraft,
} from '../../apps/server/src/publishing';
import { JsonStore } from '../../apps/server/src/store';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { getSkillFor } from '../../packages/game-simulation/src/combat';

const melee = 'ash-stalker',
  ranged = 'crypt-channeler';
function mix(draft: DungeonDefinitionV1 = EMBER_VAULT) {
  return applyEditorCommand(
    draft,
    {
      kind: 'update-encounter',
      encounterId: draft.encounters[0]!.id,
      patch: {
        mobId: melee,
        count: 1,
        reinforcements: [
          { mobId: melee, count: 1, delayTicks: 12 },
          { mobId: ranged, count: 1, delayTicks: 0 },
        ],
      },
    },
    catalog,
  );
}
function replay(dungeon: DungeonDefinitionV1) {
  const sim = makeSim({ dungeon }),
    w = sim.debug.world(),
    group = w.encounterRuntimes.get('wave-1')!;
  const living = () =>
    sim.debug.entities().filter((e) => e.kind === 'mob' && !e.dead && !e.removed);
  const clears: string[] = [];
  const step = () => {
    for (const e of sim.step().events)
      if (e.kind === 'EncounterCleared') clears.push(e.encounterId);
  };
  const enter = () => {
    Object.assign(sim.debug.player(), { x: group.zoneX, z: group.zoneZ });
    step();
    expect(living().map((e) => e.archetypeId)).toEqual([melee, ranged]);
    const [a, b] = living();
    expect(a!.maxHp).toBe(catalog.mobs[melee]!.stats.maxHp);
    expect(b!.maxHp).toBe(catalog.mobs[ranged]!.stats.maxHp * 1.2);
    expect(getSkillFor(w, b!, b!.skillIds[0]!)?.damageMultiplier).toBe(1.1);
    expect(getSkillFor(w, a!, a!.skillIds[0]!)?.damageMultiplier).toBe(1);
  };
  enter();
  for (let n = 0; n < 8; n++) step();
  sim.debug.kill('player');
  step();
  expect(group.status).toBe('pending');
  expect(living()).toHaveLength(0);
  enter();
  for (const mob of living()) sim.debug.kill(mob.id);
  for (let n = 1; n < 12; n++) step();
  expect(group.status).toBe('active');
  expect(living()).toHaveLength(0);
  expect(w.runBonuses).toEqual([]);
  step();
  expect(living().map((e) => e.archetypeId)).toEqual([melee]);
  sim.debug.kill(living()[0]!.id);
  step();
  step();
  expect(group.killed).toBe(3);
  expect(w.runBonuses).toEqual(['wave-1']);
  sim.debug.kill('player');
  step();
  expect(group.status).toBe('cleared');
  expect(clears).toEqual(['wave-1']);
  expect(w.runBonuses).toEqual(['wave-1']);
  const hash = sim.getStateHash();
  sim.dispose();
  return hash;
}

describe('mixed encounters', () => {
  it('round trips an edited draft through server storage, repeats a failed wave and awards one bonus', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mixed-'));
    try {
      const path = join(dir, 'db.json'),
        now = () => new Date(0).toISOString();
      const db = new JsonStore(path, catalog),
        user = db.data().users.user_001!;
      const old = structuredClone(db.data().revisions);
      const draft = createDraft(
        db,
        catalog,
        user,
        { sourceDungeonId: 'ember-vault', title: 'Mixed' },
        now,
      );
      const edited = mix({
        ...draft.definition,
        combat: {
          ...draft.definition.combat!,
          enemyOverrides: {
            ...draft.definition.combat!.enemyOverrides,
            [melee]: { damageMultiplier: 1 },
          },
        },
      });
      expect(saveDraftDefinition(db, catalog, user, draft.id, edited, now).validation.valid).toBe(
        true,
      );
      const reopened = new JsonStore(path, catalog);
      expect(validateDraft(reopened, catalog, user, draft.id).valid).toBe(true);
      const saved = loadOwnDraft(reopened, user.id, draft.id).definition;
      expect(saved.encounters).toEqual(edited.encounters);
      expect(replay(saved)).toBe(replay(edited));
      expect(reopened.data().revisions).toEqual(old);
      for (const r of Object.values(old)) {
        const parsed = parseDungeon(r.definition);
        expect(parsed.ok).toBe(true);
        expect(compileDungeon(parsed.definition!, catalog).dungeonRevisionHash).toBe(
          r.revisionHash,
        );
      }
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
  it('charges every batch once like the equivalent separate groups', () => {
    const draft = mix(),
      g = draft.encounters[0]!;
    expect(encounterCount(g)).toBe(3);
    const separate = {
      ...draft,
      encounters: [
        { ...g, reinforcements: undefined, count: 2 },
        { id: 'other', mobId: ranged, spawnZoneId: g.spawnZoneId, count: 1 },
        draft.encounters[1]!,
      ],
    };
    expect(assessDifficulty(draft, catalog, true).budget).toBe(
      assessDifficulty(separate, catalog, true).budget,
    );
    const compiled = compileDungeon(draft, catalog);
    expect(compiled.encounters[0]!.count).toBe(3);
    expect(compiled.encounters[0]!.batches!.map((b) => b.delayTicks)).toEqual([0, 0, 12]);
  });
  it('enforces the schema, zone cap, map budget and roster for delayed mobs', () => {
    const batch = { mobId: melee, count: 1, delayTicks: 90 };
    const build = (patch: Partial<typeof batch>) => ({
      ...EMBER_VAULT,
      encounters: [{ ...EMBER_VAULT.encounters[0]!, reinforcements: [{ ...batch, ...patch }] }],
    });
    for (const patch of [
      { delayTicks: -1 },
      { delayTicks: 601 },
      { delayTicks: 0.5 },
      { count: 0 },
    ])
      expect(parseDungeon(build(patch)).ok).toBe(false);
    expect(validateDungeon(build({ mobId: 'unknown' }), catalog).diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'MOB_UNKNOWN',
        jsonPointer: '/encounters/0/reinforcements/0/mobId',
      }),
    );
    expect(validateDungeon(build({ count: 25 }), catalog).diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining(['MOB_BUDGET', 'ENCOUNTER_ALIVE_CAP']),
    );
  });
  it('keeps blocked reinforcements pending while the live cap is full', () => {
    const sim = makeSim({ dungeon: mix() }),
      w = sim.debug.world();
    w.dungeon = { ...w.dungeon, maxAliveMobs: 2 };
    const g = w.encounterRuntimes.get('wave-1')!;
    Object.assign(sim.debug.player(), { x: g.zoneX, z: g.zoneZ });
    for (let i = 0; i < 16; i++) sim.step();
    expect([g.alive, g.toSpawn]).toEqual([2, 1]);
    sim.debug.kill(sim.debug.entities().find((e) => e.kind === 'mob')!.id);
    sim.step();
    expect([g.alive, g.toSpawn]).toEqual([2, 0]);
    sim.dispose();
  });
  it('also schedules residents and restarts their timer after a death', () => {
    const sim = makeSim({ dungeon: mix(CRYPT_OF_ASHES_COURTYARD) }),
      w = sim.debug.world();
    const g = w.encounterRuntimes.get('court-watch')!;
    expect([g.alive, g.toSpawn]).toEqual([2, 1]);
    for (let n = 0; n < 13; n++) sim.step();
    expect([g.alive, g.toSpawn]).toEqual([3, 0]);
    sim.debug.kill('player');
    sim.step();
    expect([g.alive, g.toSpawn]).toEqual([2, 1]);
    sim.dispose();
  });
});
