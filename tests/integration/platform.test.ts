import { ensureHero } from '../../apps/server/src/accounts';
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, type App } from '../../apps/server/src/app';
import { JsonStore } from '../../apps/server/src/store';
import { CONTENT_CATALOG, CRYPT_OF_ASHES, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { defaultBuildFor, hashData } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';

const dirs: string[] = [],
  apps: App[] = [];
const path = () => {
  const dir = mkdtempSync(join(tmpdir(), 'arpg-platform-'));
  dirs.push(dir);
  return join(dir, 'db.json');
};
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
async function setup(now?: () => string, demoAuth = false) {
  const app = createApp({ storePath: path(), now, demoAuth });
  apps.push(app);
  const port = await app.listen(0);
  const call = async (method: string, url: string, body?: unknown, token?: string) => {
    const r = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: {
        Connection: 'close',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() };
  };
  return { app, call };
}

describe('persistent accounts and trusted boundaries', () => {
  it('gates chain steps by earned keys and enforces moderator decisions everywhere', async () => {
    const { app, call } = await setup(undefined, true);
    const author = (await call('POST', '/api/auth/login', { userId: 'user_001' })).body;
    const mod = (
      await call('POST', '/api/auth/register', {
        username: 'moderator',
        password: 'strong-test-password',
      })
    ).body;
    const player = (
      await call('POST', '/api/auth/register', {
        username: 'chain_player',
        password: 'strong-test-password',
      })
    ).body;
    const chain = await call(
      'POST',
      '/api/chains',
      { title: 'Author route', dungeonIds: ['crypt-of-ashes', 'ember-vault'] },
      author.token,
    );
    expect(chain.status).toBe(200);
    const request = { dungeonId: 'ember-vault', chainId: chain.body.id };
    expect((await call('POST', '/api/runs', request, player.token)).status).toBe(403);
    // Trusted fixture entitlement isolates the chain gate from the separately tested combat clear.
    app.context.store.transaction((db) => {
      db.heroes[player.user.id]!.keys.push('author-key:crypt-of-ashes');
    });
    expect((await call('POST', '/api/runs', request, player.token)).status).toBe(200);
    const report = await call(
      'POST',
      '/api/dungeons/crypt-of-ashes/reports',
      { reason: 'Test report explaining the map issue' },
      player.token,
    );
    expect(report.status).toBe(200);
    expect((await call('GET', '/api/moderation', undefined, player.token)).status).toBe(403);
    expect(
      (await call('POST', `/api/moderation/${report.body.id}`, { action: 'unlist' }, mod.token))
        .status,
    ).toBe(200);
    expect((await call('GET', '/api/dungeons/crypt-of-ashes')).status).toBe(404);
    expect((await call('GET', '/api/dungeons/crypt-of-ashes/revisions/1')).status).toBe(404);
    expect((await call('GET', '/api/chains')).body).toHaveLength(0);
    expect(
      (await call('POST', '/api/runs', { dungeonId: 'crypt-of-ashes' }, player.token)).status,
    ).toBe(404);
    expect(
      (await call('POST', `/api/moderation/${report.body.id}`, { action: 'restore' }, mod.token))
        .status,
    ).toBe(200);
    expect((await call('GET', '/api/chains')).body).toHaveLength(1);
  });
  it('registers hashed credentials, authenticates, expires and revokes sessions', async () => {
    let now = '2026-11-22T10:00:00Z';
    const { app, call } = await setup(() => now);
    expect((await call('POST', '/api/auth/login', { userId: 'user_001' })).status).toBe(401);
    const body = {
      username: 'real_player',
      password: 'strong-test-password',
      displayName: 'Real player',
    };
    const registered = await call('POST', '/api/auth/register', body);
    expect(registered.status).toBe(200);
    const { token, user } = registered.body;
    expect(user.role).toBe('moderator');
    const db = app.context.store.data();
    expect(db.credentials.real_player!.hash).not.toContain(body.password);
    expect(db.sessions[token]).toBeUndefined();
    expect((await call('POST', '/api/auth/login', { ...body, password: 'wrong' })).status).toBe(
      401,
    );
    expect((await call('POST', '/api/auth/login', body)).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, token)).status).toBe(200);
    expect((await call('POST', '/api/auth/logout', {}, token)).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, token)).status).toBe(401);
    const login = await call('POST', '/api/auth/login', body);
    now = '2026-12-01T10:00:00Z';
    expect((await call('GET', '/api/me', undefined, login.body.token)).status).toBe(401);
    expect(
      (await call('POST', '/api/auth/login', { username: 'constructor', password: 'anything' }))
        .status,
    ).toBe(401);
  });
  it('rejects forged level, items, enemy skills and malformed commands without advancing', async () => {
    const { app, call } = await setup();
    const auth = (
      await call('POST', '/api/auth/register', {
        username: 'boundaries',
        password: 'strong-test-password',
      })
    ).body;
    const base = defaultBuildFor(app.context.catalog, 'witch');
    for (const build of [
      { ...base, level: 50 },
      { ...base, level: 1, equipmentIds: ['weapon.crossbow'] },
      {
        ...base,
        level: 1,
        skillIds: ['boss.mech.sector_slam', 'boss.mech.void_burst', 'boss.mech.radial_shards'],
      },
      { ...base, level: 1, passiveIds: ['w.start', 'w.start'] },
    ])
      expect(
        (await call('POST', '/api/runs', { dungeonId: 'crypt-of-ashes', build }, auth.token))
          .status,
      ).toBeGreaterThanOrEqual(400);
    const start = await call('POST', '/api/runs', { dungeonId: 'crypt-of-ashes' }, auth.token);
    expect(start.status).toBe(200);
    for (const command of [
      { kind: 'guard', enabled: 'yes' },
      { kind: 'aim', target: null },
      { kind: 'move', dir: { x: 1, z: 0 }, damage: 999 },
      { kind: 'unknown' },
    ])
      expect(
        (
          await call(
            'POST',
            `/api/runs/${start.body.runId}/step`,
            { expectedTick: 0, steps: 1, commands: [{ actorId: 'player', tick: 0, ...command }] },
            auth.token,
          )
        ).status,
      ).toBe(400);
    expect(app.context.runs.getSimulation(start.body.runId)!.currentTick).toBe(0);
    await call('POST', `/api/runs/${start.body.runId}/abandon`, {}, auth.token);
    expect(app.context.runs.getSimulation(start.body.runId)).toBeUndefined();
    expect(
      (await call('POST', `/api/runs/${start.body.runId}/abandon`, {}, auth.token)).status,
    ).toBe(200);
    expect(
      (await call('PUT', '/api/hero/cosmetic', { cosmeticId: 'cosmetic.void-sigil' }, auth.token))
        .status,
    ).toBe(403);
  });
  it('adds the knight to existing heroes and official maps once without replacing history', () => {
    const file = path();
    const classes = { ...CONTENT_CATALOG.classes };
    delete classes.knight;
    const legacy = { ...CONTENT_CATALOG, classes, catalogHash: hashData(classes) };
    const first = new JsonStore(file, legacy);
    const user = first.data().users.user_001!;
    const hero = ensureHero(first, user, legacy);
    first.transaction(() => { hero.level = 7; });
    const old = first.data().dungeons[CRYPT_OF_ASHES.id]!;
    const previous = first.data().revisions;
    const next = new JsonStore(file, CONTENT_CATALOG);
    const updated = ensureHero(next, user, CONTENT_CATALOG);
    expect(updated.builds.knight).toEqual({ ...defaultBuildFor(CONTENT_CATALOG,'knight'),level:7 });
    expect(updated.builds.witch).toEqual(hero.builds.witch);
    for(const [key, record] of Object.entries(previous)) expect(next.data().revisions[key]).toEqual(record);
    expect(next.data().dungeons[old.id]?.currentRevision).toBe(old.currentRevision+1);
    expect(new JsonStore(file, CONTENT_CATALOG).data()).toEqual(next.data());
  });

  it('keeps old catalog data when a new content catalog is installed', async () => {
    const file = path();
    const original = new JsonStore(file, CONTENT_CATALOG);
    const old = original.data().revisions['crypt-of-ashes:1']!;
    const changed = structuredClone(CONTENT_CATALOG);
    (
      changed.skills['witch.basic_void_bolt']!.hit!.damage[0] as { baseAmount: number }
    ).baseAmount += 100;
    const next = { ...changed, catalogHash: hashData(changed) };
    const reopened = new JsonStore(file, next);
    expect(reopened.data().revisions['crypt-of-ashes:1']!.revisionHash).toBe(old.revisionHash);
    expect(
      reopened.data().catalogs[old.catalogHash]!.skills['witch.basic_void_bolt']!.hit!.damage[0]!
        .baseAmount,
    ).toBe(CONTENT_CATALOG.skills['witch.basic_void_bolt']!.hit!.damage[0]!.baseAmount);
    expect(
      reopened.data().catalogs[next.catalogHash]!.skills['witch.basic_void_bolt']!.hit!.damage[0]!
        .baseAmount,
    ).toBeGreaterThan(100);
  });
  it('appends the courtyard once even when the previous official map already had revision 2', () => {
    const file = path();
    const { catalogHash: _, ...legacyCatalogBody } = CONTENT_CATALOG;
    const templates = { ...legacyCatalogBody.templates };
    delete templates[CRYPT_OF_ASHES_COURTYARD.templateId];
    const body = { ...legacyCatalogBody, templates };
    const legacyCatalog = { ...body, catalogHash: hashData(body) };
    const legacy = new JsonStore(file, legacyCatalog);
    const id = CRYPT_OF_ASHES.id;
    legacy.transaction((db) => {
      const dungeon = db.dungeons[id]!;
      const revision1 = db.revisions[`${id}:1`]!;
      const definition = { ...revision1.definition, revision: 2 };
      const compiled = compileDungeon(definition, legacyCatalog);
      db.revisions[`${id}:2`] = {
        ...structuredClone(revision1),
        definition,
        revision: 2,
        revisionHash: compiled.dungeonRevisionHash,
        contentHash: compiled.contentHash,
        playCount: 19,
      };
      dungeon.revisions.push(2);
      dungeon.currentRevision = 2;
    });
    const previous = structuredClone(legacy.data().revisions);

    const updated = new JsonStore(file, CONTENT_CATALOG);
    const current = updated.data();
    expect(current.dungeons[id]?.revisions).toEqual([1, 2, 3]);
    expect(current.dungeons[id]?.currentRevision).toBe(3);
    for (const [key, published] of Object.entries(previous))
      expect(current.revisions[key]).toEqual(published);
    expect(current.revisions[`${id}:3`]?.definition.templateId).toBe(
      CRYPT_OF_ASHES_COURTYARD.templateId,
    );
    expect(current.revisions[`${id}:3`]?.playCount).toBe(0);
    expect(new JsonStore(file, CONTENT_CATALOG).data()).toEqual(current);
  });
  it('rolls back failed transactions in memory and on disk', () => {
    const file = path(),
      store = new JsonStore(file, CONTENT_CATALOG);
    const before = readFileSync(file, 'utf8');
    expect(() =>
      store.transaction((db) => {
        delete db.users.user_001;
        throw new Error('abort');
      }),
    ).toThrow('abort');
    expect(store.data().users.user_001).toBeDefined();
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});
