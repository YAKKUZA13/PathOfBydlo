import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { it, expect } from 'vitest';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { hashData, defaultBuildFor, catalogIssue } from '@arpg/game-domain';
import { JsonStore, revisionKey } from '../../apps/server/src/store';
import { RunManager } from '../../apps/server/src/runs';
import { createDraft, registerPlaytest, publishDraft } from '../../apps/server/src/publishing';
import { ensureHero } from '../../apps/server/src/accounts';
import { verifySavedRun } from '../../apps/server/src/replay';

const { catalogHash: _, ...body } = catalog;
const oldBody = { ...body, combatRulesetVersion: 'combat-0.1' };
const old = { ...oldBody, catalogHash: hashData(oldBody) };
const now = () => new Date(0).toISOString();
const map = 'crypt-of-ashes';

it('keeps the existing store intact and lets an unchanged draft qualify again on the new catalog', ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'legacy-arpg-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'store.json');
  const legacy = new JsonStore(path, old);
  const user = legacy.data().users.user_001!;
  const hero = ensureHero(legacy, user, old);
  const draft = createDraft(legacy, old, user, { title: 'Original', sourceDungeonId: map }, now);
  const hash = hashData(draft.definition);
  const previous = registerPlaytest(legacy, old, user, draft.id, hash, now);
  const key = [draft.id, user.id, hash].join(':');
  legacy.transaction((db) => {
    db.playtests[key]!.completed = true;
    db.drafts[draft.id]!.lastPlaytestHash = hash;
  });
  const store = new JsonStore(path, catalog);
  const db = store.data();
  const runs = new RunManager(store, catalog);
  onTestFinished(() => runs.dispose());
  expect(db.heroes[user.id]).toEqual(hero);
  expect(db.drafts[draft.id]).toEqual(draft);
  for (const [k, r] of Object.entries(legacy.data().revisions)) expect(db.revisions[k]).toEqual(r);
  expect(new JsonStore(path, catalog).data()).toEqual(db);
  const rev = legacy.data().dungeons[map]!.currentRevision;
  expect(() => runs.start(user, map, rev)).toThrow(/combat-0.1.*combat-0.2.*редактор/);
  expect(db.runs).toEqual({});
  expect(db.revisions[revisionKey(map, rev)]!.playCount).toBe(0);
  expect(runs.start(user, map).catalogHash).toBe(catalog.catalogHash);
  expect(() => publishDraft(store, catalog, user, draft.id, hash, now)).toThrow(
    /Каталог или правила изменились/,
  );
  const updated = registerPlaytest(store, catalog, user, draft.id, hash, now);
  expect(updated.compiledRevisionHash).not.toEqual(previous.compiledRevisionHash);
  expect(db.playtests[key]?.completed).toBeFalsy();
  expect(db.drafts[draft.id]!.lastPlaytestHash).toBeNull();
  const { runId } = runs.startPlaytest(user, draft.id, hash);
  runs.getSimulation(runId)!.debug.forceOutcome('victory');
  runs.step(user, runId, { expectedTick: 0, steps: 1, commands: [] });
  registerPlaytest(store, catalog, user, draft.id, hash, now);
  expect(db.playtests[key]?.completed).toBe(true);
  expect(db.drafts[draft.id]!.lastPlaytestHash).toBe(hash);
  expect(db.heroes[user.id]).toEqual(hero);
});

it('rejects missing, inconsistent and incompatible inputs before creating a session', ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'pinned-arpg-'));
  const store = new JsonStore(join(dir, 'db.json'), catalog),
    db = store.data();
  const runs = new RunManager(store, catalog);
  onTestFinished(() => {
    runs.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  const user = db.users.user_001!;
  const rev = db.revisions[revisionKey(map, db.dungeons[map]!.currentRevision)]!;
  const hash = rev.catalogHash;
  const version = rev.simulationVersion;
  delete rev.simulationVersion;
  expect(() => runs.start(user, map)).toThrow(/версия не указана/);
  rev.simulationVersion = version;
  delete db.catalogs[hash];
  expect(() => runs.start(user, map)).toThrow(/Каталог.*резервной/);
  db.catalogs[hash] = { ...catalog, version: 'changed' };
  expect(() => runs.start(user, map)).toThrow(/Содержимое каталога/);
  db.catalogs[hash] = catalog;
  const tuning = { ...body, rulesetHash: 'changed' };
  const other = { ...tuning, catalogHash: hashData(tuning) };
  expect(catalogIssue(other.catalogHash, other, catalog, rev.simulationVersion)?.code).toBe(
    'RULESET_UNAVAILABLE',
  );
  expect(() =>
    runs.start(user, map, undefined, { ...defaultBuildFor(catalog, 'witch'), classId: 'removed' }),
  ).toThrow(/Сборка/);
  rev.contentHash = 'changed';
  expect(() => runs.start(user, map)).toThrow(/ревизией/);
  expect(rev.playCount).toBe(0);
  expect(db.runs).toEqual({});
});

it('pins input batches and refuses incomplete or mismatched replay data without new rewards', ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'replay-arpg-'));
  const file = join(dir, 'store.json'),
    store = new JsonStore(file, catalog);
  const runs = new RunManager(store, catalog, { seedFactory: () => 42 });
  onTestFinished(() => {
    runs.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  const user = store.data().users.user_001!;
  const { runId } = runs.start(user, map);
  // Walk into the courtyard without attacking. Use uneven request sizes so
  // reloading must preserve the original command admission ticks.
  for (let tick = 0; tick < 4200; ) {
    const steps = tick === 0 ? 2 : 6;
    const response = runs.step(user, runId, {
      expectedTick: tick,
      steps,
      commands: [{ kind: 'move', actorId: 'player', dir: { x: 1, z: 0 }, tick }],
    });
    if (response.finished) break;
    tick += steps;
  }
  const db = new JsonStore(file, catalog).data(),
    saved = db.runs[runId]!;
  expect(saved.inputBatches?.slice(0, 2)).toEqual([
    { tick: 0, end: 1 },
    { tick: 2, end: 2 },
  ]);
  expect(saved.result?.outcome).toBe('defeat');
  const before = hashData(db);
  expect(verifySavedRun(db, runId, catalog).stateHash).toBe(saved.result!.stateHash);
  expect(hashData(db)).toBe(before);
  saved.inputBatches![0]!.end = 0;
  expect(() => verifySavedRun(db, runId, catalog)).toThrow(/границы пакета/);
  saved.buildHash = 'other';
  expect(() => verifySavedRun(db, runId, catalog)).toThrow(/сборка/);
  delete saved.inputBatches;
  expect(() => verifySavedRun(db, runId, catalog)).toThrow(/границами/);
  expect(db.rewards).toEqual({});
}, 60000);
