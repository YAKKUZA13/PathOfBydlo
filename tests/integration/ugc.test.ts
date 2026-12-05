import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashData, resolveBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import { validateCombat } from '../../apps/server/src/dynamic-validation';
import { createApp, type App } from '../../apps/server/src/app';

let app: App;
let baseUrl = '';
let tempDir = '';

async function api<T>(
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Connection: 'close',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json()) as T;
  return { status: response.status, body };
}

async function login(userId: string): Promise<string> {
  const response = await api<{ token: string }>('POST', '/api/auth/login', { body: { userId } });
  expect(response.status).toBe(200);
  return response.body.token;
}

async function playCommands(runId: string) {
  const meta = app.context.runs.getMeta(runId)!;
  const user = app.context.store.data().users[meta.userId]!;
  const catalog = app.context.catalog;
  const definition = meta.playtest
    ? app.context.store.data().drafts[meta.playtest.draftId]!.definition
    : app.context.store.data().revisions[`${meta.dungeonId}:${meta.revision}`]!.definition;
  const compiled = compileDungeon(definition, catalog),
    build = resolveBuild(catalog, meta.build);
  const local = new Simulation({
    runId,
    seed: meta.seed,
    catalog,
    dungeon: compiled,
    build,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  const bot = new ValidationPlayer(compiled, build),
    trace = [];
  while (local.currentTick < 36000 && !local.getSnapshot().outcome) {
    const cmds = bot.commands(local.getSnapshot(), local.currentTick);
    trace.push(...cmds);
    for (const c of cmds) local.enqueue(c);
    bot.observe(local.step({ checksum: false }).events);
  }
  expect(local.getSnapshot().outcome).toBe('victory');
  local.dispose();
  let cursor = 0;
  for (let tick = 0; tick < 36000; tick += 6) {
    const commands = [];
    while (cursor < trace.length && trace[cursor]!.tick < tick + 6) commands.push(trace[cursor++]!);
    const response = app.context.runs.step(user, runId, { expectedTick: tick, steps: 6, commands });
    if (response.finished) {
      expect(response.result?.outcome).toBe('victory');
      return response;
    }
  }
  throw new Error('Command-only run did not finish');
}
async function completePlaytest(id: string, token: string, definition: unknown) {
  const hash = hashData(definition);
  const test = await api<{ run: { runId: string } }>('POST', `/api/drafts/${id}/playtest`, {
    token,
    body: { draftHash: hash },
  });
  expect(test.status).toBe(200);
  await playCommands(test.body.run.runId);
  const trials = await validateCombat(definition as never, app.context.catalog);
  app.context.store.transaction((db) => {
    db.assessments[`${hash}:${app.context.catalog.catalogHash}`] = {
      valid: true,
      confidence: 'simulated',
      trials,
      draftHash: hash,
      catalogHash: app.context.catalog.catalogHash,
      at: '2026-11-09T12:00:00.000Z',
    };
  });
  return hash;
}

beforeAll(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'arpg-api-'));
  app = createApp({
    demoAuth: true,
    storePath: join(tempDir, 'db.json'),
    seedFactory: () => 42,
    runIdFactory: (() => {
      let counter = 0;
      return () => `run_${++counter}`;
    })(),
    now: () => '2026-11-09T12:00:00.000Z',
  });
  const port = await app.listen(0);
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app.close();
  rmSync(tempDir, { recursive: true, force: true });
});

describe('health and atlas', () => {
  it('reports the pinned catalog hash', async () => {
    const response = await api<{ ok: boolean; catalogHash: string }>('GET', '/api/health');
    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(app.context.catalog.catalogHash).toBe(response.body.catalogHash);
  });

  it('serves the seeded atlas without loading models', async () => {
    const response = await api<{ nodes: { dungeon: { thumbnail: string } }[]; total: number }>(
      'GET',
      '/api/atlas',
    );
    expect(response.status).toBe(200);
    expect(response.body.total).toBeGreaterThanOrEqual(2);
    for (const node of response.body.nodes) {
      expect(node.dungeon.thumbnail.startsWith('data:image/svg+xml')).toBe(true);
    }
  });

  it('lists demo accounts for the two-account flow', async () => {
    const response = await api<{ id: string }[]>('GET', '/api/users');
    expect(response.body.map((u) => u.id)).toContain('user_001');
    expect(response.body.map((u) => u.id)).toContain('user_002');
  });
});

describe('authoring: draft -> validate -> playtest -> publish', () => {
  it('completes the full authoring flow with an immutable revision', async () => {
    const token = await login('user_001');
    const created = await api<{ id: string; definition: Record<string, unknown> }>(
      'POST',
      '/api/drafts',
      { token, body: { sourceDungeonId: 'crypt-of-ashes', title: 'My Crypt' } },
    );
    expect(created.status).toBe(200);
    const draft = created.body;
    expect(draft.id).toBe('my-crypt-draft');

    const definition = draft.definition as {
      title: string;
      placements: { id: string; position: [number, number, number] }[];
    };
    definition.title = 'My Crypt Revised';
    const moved = definition.placements.find((p) => p.id === 'court-column-southwest')!;
    moved.position = [-11.9, 0, 3.65];

    const saved = await api<{ valid: boolean; diagnostics: unknown[] }>(
      'PUT',
      `/api/drafts/${draft.id}`,
      { token, body: { definition } },
    );
    expect(saved.status).toBe(200);
    expect(saved.body.valid).toBe(true);

    const validation = await api<{ valid: boolean; difficulty: { tier: string } }>(
      'POST',
      `/api/drafts/${draft.id}/validate`,
      { token, body: {} },
    );
    expect(validation.body.valid).toBe(true);
    expect(validation.body.difficulty.tier).toBeTruthy();

    const draftHash = hashData(definition);
    const playtest = await api<{ draftHash: string; seeds: number[] }>(
      'POST',
      `/api/drafts/${draft.id}/playtest`,
      { token, body: { draftHash } },
    );
    expect(playtest.status).toBe(200);
    expect(playtest.body.seeds.length).toBeGreaterThan(0);

    await app.context.runs.abandon(
      app.context.store.data().users.user_001!,
      (playtest.body as unknown as { run: { runId: string } }).run.runId,
    );
    await completePlaytest(draft.id, token, definition);
    const published = await api<{ revision: number; revisionHash: string }>(
      'POST',
      `/api/drafts/${draft.id}/publish`,
      { token, body: { playtestHash: playtest.body.draftHash } },
    );
    expect(published.status).toBe(200);
    expect(published.body.revision).toBe(1);

    const revision1 = await api<{ definition: { title: string } }>(
      'GET',
      `/api/dungeons/${draft.id}/revisions/1`,
    );
    expect(revision1.status).toBe(200);
    expect(revision1.body.definition.title).toBe('My Crypt Revised');

    const atlas = await api<{ total: number; nodes: { id: string }[] }>('GET', '/api/atlas');
    expect(atlas.body.total).toBeGreaterThanOrEqual(3);
    expect(atlas.body.nodes.some((n) => n.id === draft.id)).toBe(true);
  }, 120000);

  it('refuses to publish without a matching playtest hash', async () => {
    const token = await login('user_001');
    const created = await api<{ id: string; definition: unknown }>('POST', '/api/drafts', {
      token,
      body: { sourceDungeonId: 'hollow-vestibule', title: 'No Playtest' },
    });
    const saved = await api('PUT', `/api/drafts/${created.body.id}`, {
      token,
      body: { definition: created.body.definition },
    });
    expect(saved.status).toBe(200);
    const published = await api<{ error: { code: string } }>(
      'POST',
      `/api/drafts/${created.body.id}/publish`,
      { token, body: { playtestHash: 'deadbeefdeadbeef' } },
    );
    expect(published.status).toBe(422);
    expect(published.body.error.code).toBe('PUBLISH_HASH_MISMATCH');
  });

  it('rejects unknown draft fields and keeps drafts private', async () => {
    const token = await login('user_001');
    const created = await api<{ id: string; definition: Record<string, unknown> }>(
      'POST',
      '/api/drafts',
      { token, body: { title: 'Strict Draft' } },
    );
    const definition = { ...created.body.definition, victory: true };
    const saved = await api<{ error: { code: string } }>('PUT', `/api/drafts/${created.body.id}`, {
      token,
      body: { definition },
    });
    expect(saved.status).toBe(400);
    expect(saved.body.error.code).toBe('SCHEMA_INVALID');

    const otherToken = await login('user_002');
    const peek = await api<{ error: { code: string } }>('GET', `/api/drafts/${created.body.id}`, {
      token: otherToken,
    });
    expect(peek.status).toBe(403);
  });
});

describe('trusted run service and idempotent cosmetics', () => {
  it('runs server-authoritative steps and grants a first-clear cosmetic once', async () => {
    const authorToken = await login('user_001');
    const created = await api<{ id: string; definition: unknown }>('POST', '/api/drafts', {
      token: authorToken,
      body: { sourceDungeonId: 'crypt-of-ashes', title: 'Reward Test' },
    });
    const saved = await api('PUT', `/api/drafts/${created.body.id}`, {
      token: authorToken,
      body: { definition: created.body.definition },
    });
    expect(saved.status).toBe(200);
    const draftHash = await completePlaytest(created.body.id, authorToken, created.body.definition);
    const published = await api<{ revision: number }>(
      'POST',
      `/api/drafts/${created.body.id}/publish`,
      { token: authorToken, body: { playtestHash: draftHash } },
    );
    expect(published.status).toBe(200);

    const playerToken = await login('user_002');
    const started = await api<{
      runId: string;
      serverTick: number;
      snapshot: { tick: number };
      dungeonRevisionHash: string;
    }>('POST', '/api/runs', {
      token: playerToken,
      body: { dungeonId: created.body.id },
    });
    expect(started.status).toBe(200);
    expect(started.body.serverTick).toBe(0);
    expect(started.body.snapshot.tick).toBe(0);

    // Advance three authoritative ticks with sanitized inputs.
    const step = await api<{ serverTick: number; events: unknown[]; finished: boolean }>(
      'POST',
      `/api/runs/${started.body.runId}/step`,
      {
        token: playerToken,
        body: {
          expectedTick: 0,
          steps: 3,
          commands: [0, 1, 2].map((tick) => ({
            kind: 'move',
            tick,
            actorId: 'player',
            dir: { x: 1, z: 0 },
          })),
        },
      },
    );
    expect(step.status).toBe(200);
    expect(step.body.serverTick).toBe(3);
    expect(step.body.finished).toBe(false);

    // The authoritative simulation (not the client) resolves the victory.
    const simulation = app.context.runs.getSimulation(started.body.runId)!;
    simulation.debug.spawnBossNow();
    simulation.debug.kill('boss');
    const finish = await api<{
      finished: boolean;
      result: { outcome: string; rewards: { rewardId: string }[]; stateHash: string };
    }>('POST', `/api/runs/${started.body.runId}/step`, {
      token: playerToken,
      body: { expectedTick: 3, steps: 1, commands: [] },
    });
    expect(finish.status).toBe(200);
    expect(finish.body.finished).toBe(true);
    expect(finish.body.result.outcome).toBe('victory');
    expect(finish.body.result.rewards).toHaveLength(1);
    expect(finish.body.result.stateHash).toMatch(/^[0-9a-f]{16}$/);

    // Replaying the same run does not grant twice.
    const status = await api<{ status: string; result: { rewards: unknown[] } }>(
      'GET',
      `/api/runs/${started.body.runId}`,
      { token: playerToken },
    );
    expect(status.body.status).toBe('victory');
    expect(status.body.result.rewards).toHaveLength(1);

    // Second clear by the same player: no additional cosmetic.
    const second = await api<{ runId: string; serverTick: number }>('POST', '/api/runs', {
      token: playerToken,
      body: { dungeonId: created.body.id },
    });
    const sim2 = app.context.runs.getSimulation(second.body.runId)!;
    sim2.debug.spawnBossNow();
    sim2.debug.kill('boss');
    const finish2 = await api<{ result: { rewards: unknown[] } }>(
      'POST',
      `/api/runs/${second.body.runId}/step`,
      { token: playerToken, body: { expectedTick: 0, steps: 1, commands: [] } },
    );
    expect(finish2.body.result.rewards).toHaveLength(0);

    // A different player still earns their own first-clear cosmetic.
    const thirdToken = await login('user_003');
    const third = await api<{ runId: string }>('POST', '/api/runs', {
      token: thirdToken,
      body: { dungeonId: created.body.id },
    });
    const sim3 = app.context.runs.getSimulation(third.body.runId)!;
    sim3.debug.spawnBossNow();
    sim3.debug.kill('boss');
    const finish3 = await api<{ result: { rewards: unknown[] } }>(
      'POST',
      `/api/runs/${third.body.runId}/step`,
      { token: thirdToken, body: { expectedTick: 0, steps: 1, commands: [] } },
    );
    expect(finish3.body.result.rewards).toHaveLength(1);
  }, 120000);

  it('rejects tick desyncs, foreign runs and fake completion endpoints', async () => {
    const token = await login('user_002');
    const started = await api<{ runId: string }>('POST', '/api/runs', {
      token,
      body: { dungeonId: 'crypt-of-ashes' },
    });
    const desync = await api<{ error: { code: string } }>(
      'POST',
      `/api/runs/${started.body.runId}/step`,
      { token, body: { expectedTick: 99, steps: 1, commands: [] } },
    );
    expect(desync.status).toBe(409);
    expect(desync.body.error.code).toBe('TICK_MISMATCH');

    const otherToken = await login('user_003');
    const foreign = await api<{ error: { code: string } }>(
      'GET',
      `/api/runs/${started.body.runId}`,
      { token: otherToken },
    );
    expect(foreign.status).toBe(403);

    const fake = await api('POST', `/api/runs/${started.body.runId}/complete`, {
      token,
      body: { victory: true },
    });
    expect(fake.status).toBe(404);
  });

  it('supports ratings and creator statistics', async () => {
    const token = await login('user_003');
    const clear = await api<{ runId: string }>('POST', '/api/runs', {
      token,
      body: { dungeonId: 'crypt-of-ashes' },
    });
    await playCommands(clear.body.runId);
    const rated = await api<{ ratingAverage: number; ratingCount: number }>(
      'POST',
      '/api/dungeons/crypt-of-ashes/ratings',
      { token, body: { stars: 5 } },
    );
    expect(rated.status).toBe(200);
    expect(rated.body.ratingCount).toBeGreaterThanOrEqual(1);
    expect(rated.body.ratingAverage).toBe(5);

    const stats = await api<{
      displayName: string;
      dungeonCount: number;
      totalPlays: number;
    }>('GET', '/api/creators/user_001/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.displayName).toBe('Ashen Cartographer');
    expect(stats.body.dungeonCount).toBeGreaterThanOrEqual(1);
    expect(stats.body.totalPlays).toBeGreaterThanOrEqual(1);

    const authorToken = await login('user_001');
    const selfRating = await api<{ error: { code: string } }>(
      'POST',
      '/api/dungeons/crypt-of-ashes/ratings',
      { token: authorToken, body: { stars: 5 } },
    );
    expect(selfRating.status).toBe(403);
  }, 120000);
});
