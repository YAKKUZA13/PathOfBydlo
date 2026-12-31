import assert from 'node:assert/strict';
import { frameSource } from '../apps/web/frame-source';
import { cpSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { createApp } from '../apps/server/src/app';
const output = resolve('artifacts/ai-native/authoring');
mkdirSync(output, { recursive: true });
const store = mkdtempSync(join(tmpdir(), 'arpg-review-'));
cpSync('assets', join(store, 'assets'), { recursive: true });
const app = createApp({ storePath: join(store, 'db.json') }),
  port = await app.listen(0);
const server = await createServer({
  root: resolve('apps/web'),
  plugins: [
    {
      name: 'fixture-writer',
      configureServer(vite) {
        vite.middlewares.use('/fixture-only', frameSource(store));
      },
    },
  ],
  configFile: resolve('apps/web/vite.config.ts'),
  server: { port: 0, host: '127.0.0.1', proxy: { '/api': { target: `http://127.0.0.1:${port}` } } },
  logLevel: 'warn',
});
await server.listen();
const address = server.httpServer!.address();
assert.ok(address && typeof address === 'object');
let browser;
try {
  const options = {
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  };
  try {
    browser = await chromium.launch(options);
  } catch {
    browser = await chromium.launch({ ...options, channel: 'chrome' });
  }
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const origin = 'http://127.0.0.1:' + address.port;
  const route = origin + '/api/studio/review';
  const check = (from: string) =>
    fetch(route, {
      method: 'POST',
      headers: { Origin: from, 'Content-Type': 'application/json' },
      body: '{}',
    });
  assert.equal((await check('https://example.com')).status, 403);
  assert.equal((await check(origin)).status, 400);
  page.setDefaultTimeout(20000);
  let patch: any;
  // Redirect all source requests to the isolated copy. The game assets stay read-only.
  await page.route('**/api/studio/source', (r) => r.continue({ url: origin + '/fixture-only' }));
  await page.route(route, async (r) => {
    const targets = r.request().postDataJSON().context.patchTargets;
    assert.ok(targets);
    if (patch.kind === 'weapon') assert.equal(targets.weapons[0].weapon, patch.weapon);
    await r.fulfill({
      json: { answer: JSON.stringify({ reason: 'Проверка на игровом кадре', patch }) },
    });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('browser:', msg.text().slice(0, 160));
  });
  const enter = async () => {
    await page.locator('.hud-player').waitFor({ timeout: 60000 });
    await page.waitForFunction(() => (window as any).__arpg?.snapshot().tick > 3);
    await page.keyboard.press('Escape');
    await page.getByText('Разобрать кадр', { exact: true }).click();
    await page.locator('.frame-review canvas').waitFor();
  };
  const load = async (hero: string) => {
    await page.goto('about:blank');
    await page.goto(origin + '/#/play/crypt-of-ashes?mode=sandbox&class=' + hero);
    await enter();
  };
  const actor = 'ash-stalker';
  const edits = [
    {
      kind: 'box',
      character: actor,
      part: 'head',
      material: 'gold',
      min: [-2, 16, 6],
      max: [2, 22, 10],
    },
    { kind: 'resize', character: actor, part: 'head', scale: [1.45, 1.25, 1.2] },
    { kind: 'key', character: actor, clip: 'idle', part: 'spine', index: 1, delta: [0.55, 0, 0] },
    { kind: 'wall', wall: 'ash-courtyard-v1/gallery-parapet', scale: 1.35, merlon: 0.7 },
    { kind: 'blade', character: 'knight', scale: [1.5, 1.08, 1] },
    { kind: 'weapon', weapon: 'bow', scale: 1.45 },
  ];
  await load('knight');
  for (patch of edits) {
    if (patch.kind === 'weapon') await load('ranger');
    const canvas = page.locator('.frame-review canvas');
    const pixels = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    const live = await pixels();
    const count = () =>
      page.evaluate(() => (window as any).__arpg.renderer.engine.constructor.Instances.length);
    const initial = await count();
    await page.mouse.move(130, 145);
    await page.mouse.down();
    await page.mouse.move(1085, 702, { steps: 4 });
    await page.mouse.up();
    await page.getByLabel('Предложить правку').check();
    const comment = page.getByLabel('Комментарий к выделению');
    await comment.fill(patch.kind);
    await comment.press('Enter');
    await page.waitForFunction(
      () =>
        !!document.querySelector(
          '.frame-comparison button:first-child:enabled,.frame-comparison [role=alert]',
        ) ||
        (document.querySelector('.region-reply')?.textContent?.includes('…') === false &&
          !!document.querySelector('.region-reply')?.textContent),
      undefined,
      { timeout: 60000 },
    );
    assert.equal(
      await page.locator('.frame-comparison button:enabled:first-child').count(),
      1,
      await page.locator('.frame-review').innerText(),
    );
    assert.equal(await count(), initial);
    const after = await pixels();
    if (patch.kind === 'key') {
      const sample = page.getByLabel('Поза клипа');
      assert.equal(await sample.locator('option').count(), 3);
      assert.equal(await sample.inputValue(), '1');
      for (const index of ['0', '2']) {
        await sample.selectOption(index);
        assert.ok((await pixels()) !== after);
      }
      await sample.selectOption('1');
      assert.ok((await pixels()) === after);
    }
    await page.screenshot({ path: join(output, patch.kind + '-after.png') });
    await page.getByText('Показать до', { exact: true }).click();
    await page.screenshot({ path: join(output, patch.kind + '-before.png') });
    const before = await pixels();
    assert.ok(before !== after, patch.kind + ' had no visible effect');
    if (patch.kind === 'blade') {
      const file = join(store, 'assets/characters/knight.json');
      const original = readFileSync(file, 'utf8');
      const write = page.getByText('Записать в исходник…', { exact: true });
      const dismiss = page.waitForEvent('dialog').then((d) => d.dismiss());
      await write.click();
      await dismiss;
      assert.equal(readFileSync(file, 'utf8'), original);
      const accept = page.waitForEvent('dialog').then(async (d) => {
        assert.ok(d.message().includes('assets/characters/knight.json'));
        await d.accept();
      });
      await Promise.all([page.waitForEvent('load'), accept, write.click()]);
      assert.notEqual(readFileSync(file, 'utf8'), original);
      await enter();
      page.once('dialog', (d) => d.accept());
      await Promise.all([page.waitForEvent('load'), page.getByText('Вернуть исходник…').click()]);
      assert.equal(readFileSync(file, 'utf8'), original);
    } else {
      await page.getByText('Отклонить', { exact: true }).click();
      assert.equal(await pixels(), live);
    }
    console.log('PASS', patch.kind, initial);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
  await app.close();
  rmSync(store, { recursive: true, force: true });
}
