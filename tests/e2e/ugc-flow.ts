import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { CONTENT_CATALOG, CRYPT_OF_ASHES_COURTYARD } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import { hashData, resolveBuild, type DungeonDefinitionV1 } from '@arpg/game-domain';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import type { StartRunResponse, RunStepResponse } from '@arpg/game-protocol';
import { createApp } from '../../apps/server/src/app';

const output = resolve('artifacts/acceptance/ugc');
mkdirSync(output, { recursive: true });
const storePath = join(mkdtempSync(join(tmpdir(), 'arpg-e2e-')), 'db.json');
const { catalogHash: _, ...legacyCatalogBody } = CONTENT_CATALOG;
const templates = { ...legacyCatalogBody.templates };
delete templates[CRYPT_OF_ASHES_COURTYARD.templateId];
const legacy = { ...legacyCatalogBody, templates };
let userSequence = 0;
let app = createApp({
  catalog: { ...legacy, catalogHash: hashData(legacy) },
  storePath,
  seedFactory: () => 42,
  rateLimit: 10000,
  userIdFactory: () => ['user_e2e_author', 'user_e2e_player'][userSequence++]!,
});
const port = await app.listen(0),
  base = `http://127.0.0.1:${port}`;
const previewServer = await preview({
  root: resolve('apps/web'),
  configFile: resolve('apps/web/vite.config.ts'),
  preview: { port: 0, host: '127.0.0.1', proxy: { '/api': { target: base } } },
  logLevel: 'warn',
});
const address = previewServer.httpServer.address();
assert.ok(address && typeof address === 'object');
const url = `http://127.0.0.1:${address.port}`;
const checks: string[] = [],
  errors: string[] = [];
async function api(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Connection: 'close',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await r.json();
  assert.equal(r.status, 200, JSON.stringify(value));
  return value;
}

async function clear(start: StartRunResponse, definition: DungeonDefinitionV1, token: string) {
  const catalog = await api('GET', `/api/catalogs/${start.catalogHash}`),
    dungeon = compileDungeon(definition, catalog),
    build = resolveBuild(catalog, start.build!);
  const local = new Simulation({
    runId: start.runId,
    seed: start.seed,
    catalog,
    dungeon,
    build,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  const bot = new ValidationPlayer(dungeon, build),
    trace = [];
  while (local.currentTick < 36000 && !local.getSnapshot().outcome) {
    const commands = bot.commands(local.getSnapshot(), local.currentTick);
    trace.push(...commands);
    for (const c of commands) local.enqueue(c);
    bot.observe(local.step({ checksum: false }).events);
  }
  assert.equal(
    local.getResult()?.outcome,
    'victory',
    'Ordinary command play did not clear this map',
  );
  const expectedHash = local.getStateHash();
  local.dispose();
  let cursor = 0,
    finish: RunStepResponse | undefined;
  for (let tick = 0; tick < 36000; tick += 6) {
    const commands = [];
    while (cursor < trace.length && trace[cursor]!.tick < tick + 6) commands.push(trace[cursor++]!);
    const r = (await api('POST', `/api/runs/${start.runId}/step`, token, {
      expectedTick: tick,
      steps: 6,
      commands,
    })) as RunStepResponse;
    if (r.finished) {
      finish = r;
      break;
    }
  }
  assert.equal(finish?.result?.outcome, 'victory');
  assert.equal(
    finish.stateHash,
    expectedHash,
    'Trusted replay differs from the command-only client replay',
  );
  writeFileSync(
    join(output, `${start.runId}.json`),
    JSON.stringify({ result: finish.result, commands: trace }),
  );
  return finish;
}

let browser;
try {
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
  } catch {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
  }
  const author = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  author.on('pageerror', (e) => errors.push(e.message));
  async function register(page: typeof author, username: string, name: string) {
    await page.goto(url + '/#/login');
    await page
      .getByRole('button', { name: 'Нет аккаунта? Зарегистрироваться', exact: true })
      .click();
    await page.getByLabel('Логин', { exact: true }).fill(username);
    await page.getByLabel('Имя игрока', { exact: true }).fill(name);
    await page.getByLabel('Пароль', { exact: true }).fill('acceptance-pass-2026');
    await page.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
    await page.waitForURL(/#\/atlas/);
    return (await page.evaluate(() => localStorage.getItem('arpg.token'))) as string;
  }
  const authorToken = await register(author, 'e2e_author', 'Автор проверки');
  assert.ok(authorToken);
  console.log('E2E checkpoint', checks.length + 1);
  checks.push('Real author account registered through browser');
  const draft = await api('POST', '/api/drafts', authorToken, {
    sourceDungeonId: 'crypt-of-ashes',
    title: 'Acceptance Crypt',
  });
  const hash = hashData(draft.definition);
  const registered = await api('POST', `/api/drafts/${draft.id}/playtest`, authorToken, {
    draftHash: hash,
  });
  const denied = await fetch(`${base}/api/drafts/${draft.id}/publish`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authorToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ playtestHash: hash }),
  });
  assert.equal(denied.status, 422);
  console.log('E2E checkpoint', checks.length + 1);
  checks.push('Unfinished playtest cannot publish');
  await clear(registered.run, draft.definition, authorToken);
  console.log('E2E checkpoint', checks.length + 1);
  checks.push('Author won exact draft using ordinary commands');
  await author.goto(`${url}/#/editor/${draft.id}`);
  await author.getByLabel('Название карты', { exact: true }).waitFor();
  await author.getByRole('tab', { name: 'Проверка', exact: true }).click();
  await author.getByRole('button', { name: 'Опубликовать', exact: true }).click();
  await author
    .getByRole('status')
    .filter({ hasText: /опубликована/i })
    .waitFor({ timeout: 120000 });
  await author.screenshot({ path: join(output, 'published.png'), fullPage: true });
  console.log('E2E checkpoint', checks.length + 1);
  checks.push('Browser published after six class/seed trials');
  const detail = await api('GET', `/api/dungeons/${draft.id}`);
  const playerContext = await browser.newContext();
  const player = await playerContext.newPage();
  player.on('pageerror', (e) => errors.push(e.message));
  const playerToken = await register(player, 'e2e_player', 'Игрок проверки');
  assert.notEqual(playerToken, authorToken);
  const publishedTitle = detail.summary.title as string;
  await player.getByLabel('Происхождение карты').selectOption('ugc');
  await player.getByRole('searchbox').fill(publishedTitle);
  const node = player.getByRole('button', { name: publishedTitle, exact: true });
  await node.waitFor();
  await player.getByRole('button', { name: 'Показать игровую сцену', exact: true }).click();
  await player.getByAltText(`Игровая сцена · ${publishedTitle}`).waitFor();
  await player.screenshot({ path: join(output, 'published-atlas.png'), fullPage: true });
  await player.getByRole('link', { name: 'Открыть подземелье', exact: true }).click();
  await player.waitForURL(
    new RegExp(`/dungeon/${draft.id}\\?revision=${detail.summary.revision}$`),
  );

  // The actual browser starts the selected revision. Run the existing command replay
  // outside the browser clock, then pass the server's real final step to that UI.
  let releaseFinish!: (finish: RunStepResponse) => void;
  const finishedStep = new Promise<RunStepResponse>((resolve) => {
    releaseFinish = resolve;
  });
  await player.route('**/api/runs/*/step', async (route) => {
    const response = await finishedStep;
    await route.fulfill({ json: response });
  });
  const [started] = await Promise.all([
    player.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/runs' && response.request().method() === 'POST',
    ),
    player.getByRole('link', { name: 'Начать забег', exact: true }).click(),
  ]);
  assert.equal(started.status(), 200);
  const first = (await started.json()) as StartRunResponse;
  assert.equal(first.dungeonRevision, detail.summary.revision);
  assert.equal(first.dungeonRevisionHash, detail.summary.revisionHash);
  const won = await clear(first, detail.definition, playerToken);
  assert.equal(won.result?.rewards.length, 1);
  releaseFinish(won);
  await player.getByRole('heading', { name: 'Подземелье пройдено', exact: true }).waitFor();
  await player.getByRole('link', { name: 'Вернуться в атлас', exact: true }).click();
  await player.waitForURL(new RegExp(`/atlas\\?node=${draft.id}$`));
  assert.equal(
    await player.locator('.atlas-node[aria-pressed=true]').getAttribute('aria-label'),
    publishedTitle,
  );
  console.log('E2E checkpoint', checks.length + 1);
  checks.push(
    'Second account found the author map in the atlas, saw the rendered preview, won the pinned revision and returned to the selected node',
  );
  const repeated = await api('POST', `/api/runs/${first.runId}/step`, playerToken, {
    expectedTick: 0,
    steps: 1,
    commands: [],
  });
  assert.deepEqual(repeated.result, won.result);
  await api('POST', `/api/dungeons/${draft.id}/ratings`, playerToken, { stars: 5 });
  const hero = await api('GET', '/api/hero', playerToken);
  assert.ok(hero.xp > 0 && hero.level > 1 && hero.keys.includes(`author-key:${draft.id}`));
  const profile = await api('GET', '/api/profile', playerToken);
  assert.equal(profile.rewards.length, 1);
  assert.equal(profile.rewards[0].rewardId, won.result?.rewards[0]?.rewardId);
  await api('PUT', '/api/hero/cosmetic', playerToken, {
    cosmeticId: profile.rewards[0].cosmeticId,
  });
  await player.goto(url + '/#/profile');
  await player.getByRole('tab', { name: 'Коллекция', exact: true }).click();
  await player.locator('.hero-collection-grid button[aria-pressed="true"]').waitFor();
  await player.screenshot({ path: join(output, 'reward-inventory.png'), fullPage: true });
  console.log('E2E checkpoint', checks.length + 1);
  checks.push('Browser profile displays keys and the equipped cosmetic in the collection');
  await app.close();
  app = createApp({ storePath, seedFactory: () => 42, rateLimit: 10000 });
  await app.listen(port);
  const restored = await api('GET', '/api/hero', playerToken);
  assert.deepEqual(restored, await api('GET', '/api/hero', playerToken));
  assert.equal(restored.xp, hero.xp);
  assert.equal(restored.equippedCosmetic, profile.rewards[0].cosmeticId);
  assert.equal((await api('GET', `/api/dungeons/${draft.id}`)).catalogHash, detail.catalogHash);
  assert.equal(
    (await api('GET', '/api/dungeons/crypt-of-ashes')).definition.templateId,
    CRYPT_OF_ASHES_COURTYARD.templateId,
  );
  const historical: StartRunResponse = await api('POST', '/api/runs', playerToken, {
    dungeonId: draft.id,
    build: first.build,
  });
  assert.equal(historical.catalogHash, detail.catalogHash);
  assert.ok(historical.snapshot.entities.every((entity) => entity.kind !== 'mob'));
  const again = await clear(historical, detail.definition, playerToken);
  assert.equal(again.result?.rewards.length, 0);
  console.log('E2E checkpoint', checks.length + 1);
  checks.push(
    'After the courtyard upgrade, the previously published user map still clears by waves with its pinned catalog and grants no duplicate reward',
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, checks }, null, 2));
} finally {
  writeFileSync(join(output, 'report.json'), JSON.stringify({ checks, errors }, null, 2));
  await browser?.close();
  await new Promise<void>((r) => previewServer.httpServer.close(() => r()));
  await app.close();
}
