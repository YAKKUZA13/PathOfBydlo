import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog, trainingDungeon } from '@arpg/game-content';
import { generateExpedition } from '@arpg/game-dungeon';
import { resolveBuild, validateBuild } from '@arpg/game-domain';
import { JsonStore } from '../../apps/server/src/store';
import { RunManager } from '../../apps/server/src/runs';
import { ensureHero, saveHeroBuild } from '../../apps/server/src/accounts';
import { earlyChoices } from '../../apps/web/src/components/hero/hero-model';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'early-hero-'));
  const file = join(dir, 'db.json');
  const store = new JsonStore(file, catalog);
  const user = store.data().users.user_001!;
  const hero = ensureHero(store, user, catalog);
  const runs = new RunManager(store, catalog, { seedFactory: () => 42 });
  function finish(map: string, side?: string, outcome: 'victory' | 'defeat' = 'victory') {
    const { runId } = runs.start(user, map);
    const sim = runs.getSimulation(runId)!;
    if (side) {
      const mobs = sim.debug.entities().filter((m) => m.kind === 'mob' && m.encounterId === side);
      expect(mobs.length).toBeGreaterThan(0);
      for (const mob of mobs) sim.debug.kill(mob.id);
      runs.step(user, runId, { expectedTick: 0, steps: 2, commands: [] });
    }
    sim.debug.forceOutcome(outcome);
    const req = { expectedTick: sim.currentTick, steps: 1, commands: [] };
    const result = runs.step(user, runId, req).result!;
    expect(result.outcome).toBe(outcome);
    if (side) expect(result.clearedSideRooms).toContain(side);
    return { result, runId, req };
  }
  return {
    store,
    user,
    hero,
    runs,
    file,
    finish,
    close() {
      runs.dispose();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

it('keeps legacy skills and offers two distinct affordable alternatives per class', ({
  onTestFinished,
}) => {
  const { store, user, hero, file, close } = setup();
  onTestFinished(close);
  expect(Object.keys(earlyChoices).sort()).toEqual(Object.keys(hero.builds).sort());
  for (const [id, build] of Object.entries(hero.builds)) {
    const options = earlyChoices[id]!.map(([node]) => node);
    expect(options).toHaveLength(2);
    const add = (nodes: string[]) => ({ ...build, passiveIds: [...build.passiveIds, ...nodes] });
    const effects = [[], ...options.map((node) => [node])].map((nodes) => {
      const input = add(nodes);
      saveHeroBuild(store, user, catalog, input);
      const { stats, damagePct, moveSpeed } = resolveBuild(catalog, input);
      return JSON.stringify({ stats, damagePct, moveSpeed });
    });
    expect(new Set(effects).size, id).toBe(3);
    expect(validateBuild(catalog, add(options)).some((d) => d.severity === 'error')).toBe(true);
  }
  expect(new JsonStore(file, catalog).data().heroes[user.id]).toEqual(hero);
});

it('persists one receipt per win and only awards a detour on successful completion', ({
  onTestFinished,
}) => {
  const { store, user, hero, runs, file, finish, close } = setup();
  onTestFinished(close);
  const court = 'crypt-of-ashes';
  const before = structuredClone(hero.builds);
  for (const [i, map] of [court, 'ember-vault', 'frost-reliquary'].entries()) {
    const { result } = finish(map);
    expect(result.progression).toEqual({
      firstClear: true,
      baseXp: 150,
      detourXp: 0,
      key: 'author-key:' + map,
    });
    expect(result.rewards).toHaveLength(1);
    expect(hero.xp).toBe(150 * (i + 1));
    expect(hero.level).toBe([2, 2, 3][i]);
  }
  for (const [id, build] of Object.entries(before))
    expect(hero.builds[id]).toEqual({ ...build, level: 3 });
  const snapshot = structuredClone(hero);
  expect(finish(court, 'ossuary', 'defeat').result.progression).toBeUndefined();
  expect(hero).toEqual(snapshot);
  const { result, runId, req } = finish(court, 'ossuary');
  expect(result.progression).toEqual({ baseXp: 10, detourXp: 30, firstClear: false });
  expect(result.rewards).toEqual([]);
  expect(hero.xp).toBe(490);
  const saved = structuredClone(hero);
  expect(runs.step(user, runId, req).result).toEqual(result);
  expect(hero).toEqual(saved);
  const reopened = new JsonStore(file, catalog);
  const next = new RunManager(reopened, catalog);
  onTestFinished(() => next.dispose());
  expect(next.step(user, runId, req).result).toEqual(result);
  expect(reopened.data().heroes[user.id]).toEqual(saved);
  expect(finish(court, 'ossuary').result.progression?.detourXp).toBe(0);
  expect(finish('magma-spillway', 'shrine').result.progression).toMatchObject({
    baseXp: 150,
    detourXp: 15,
  });
  expect(hero.xp).toBe(665);
  expect(hero.keys).toHaveLength(4);
  expect(Object.keys(store.data().rewards)).toHaveLength(4);
  for (let i = 6; i < 10; i++) expect(finish(court).result.progression?.baseXp).toBe(10);
  expect(finish(court).result.progression?.baseXp).toBe(0);
});
it('does not accept local practice or expedition maps for ranked rewards', ({ onTestFinished }) => {
  const { runs, user, hero, close } = setup();
  onTestFinished(close);
  const initial = structuredClone(hero);
  for (const id of [
    trainingDungeon('mixed').id,
    generateExpedition(0, catalog, 'grove').dungeon.id,
  ]) {
    expect(() => runs.start(user, id)).toThrow();
  }
  expect(hero).toEqual(initial);
});
