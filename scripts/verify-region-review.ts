import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { createApp } from '../apps/server/src/app';
const output = resolve('artifacts/ai-native/frame-review');
mkdirSync(output, { recursive: true });
const store = mkdtempSync(join(tmpdir(), 'arpg-review-'));
const app = createApp({ storePath: join(store, 'db.json') }),
  port = await app.listen(0);
const server = await createServer({
  root: resolve('apps/web'),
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
  type Request = {
    image: string;
    provider: string;
    comment: string;
    context: {
      game: string;
      dungeonId: string;
      tick: number;
      footprintXZ: number[][];
      entities: { id: string; kind: string; x: number; z: number }[];
      obstacles: unknown[];
    };
  };
  const inputs: Request[] = [];
  await page.route(route, async (r) => {
    const body = r.request().postDataJSON() as Request;
    inputs.push(body);
    await r.fulfill({ json: { answer: 'Тест ' + body.provider } });
  });
  const state = () =>
    page.evaluate(() => {
      const game = (window as any).__arpg;
      return {
        tick: game.snapshot().tick,
        aim: game.renderer.getAimPoint(),
        player: game.snapshot().entities.find((e: { kind: string }) => e.kind === 'player').pose
          .position,
        main: !!game.sim,
      };
    });
  for (const sim of ['main', 'worker']) {
    await page.goto('about:blank');
    await page.goto(origin + '/#/play/crypt-of-ashes?mode=sandbox&class=knight&sim=' + sim);
    await page.locator('.hud-player').waitFor({ timeout: 60000 });
    await page.waitForFunction(() => (window as any).__arpg.snapshot().tick > 5);
    await page.mouse.move(610, 390);
    await page.mouse.down();
    const start = await state();
    await page.waitForFunction((t) => (window as any).__arpg.snapshot().tick > t + 6, start.tick);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    const enter = page.getByRole('button', { name: 'Разобрать кадр' });
    await enter.click();
    const canvas = page.locator('.frame-review canvas');
    await canvas.waitFor();
    const before = await state();
    assert.equal(before.main, sim === 'main');
    const b = (await canvas.boundingBox())!;
    const drag = async (x: number, y: number, w: number, h: number) => {
      await page.mouse.move(b.x + x * b.width, b.y + y * b.height);
      await page.mouse.down();
      await page.mouse.move(b.x + (x + w) * b.width, b.y + (y + h) * b.height, { steps: 3 });
      await page.mouse.up();
    };
    await drag(0.08, 0.13, 0.84, 0.8);
    const comment = page.getByLabel('Комментарий к выделению');
    await comment.fill('Что мешает движению рыцаря?');
    const prev = inputs.length;
    await page.screenshot({ path: join(output, sim + '-selection.png') });
    assert.equal(inputs.length, prev);
    const select = page.getByLabel('Агент', { exact: true });
    for (const provider of ['codex', 'opencode', 'omp']) {
      await select.selectOption(provider);
      await comment.press('Enter');
      await page.getByText('Тест ' + provider, { exact: true }).waitFor();
      assert.equal(inputs.at(-1)?.provider, provider);
      assert.equal(inputs.at(-1)?.image, inputs[prev]?.image);
      assert.deepEqual(inputs.at(-1)?.context, inputs[prev]?.context);
    }
    const { context, image } = inputs[prev]!;
    assert.equal(context.game, 'PathOfBydlo');
    assert.equal(context.dungeonId, 'crypt-of-ashes');
    assert.equal(context.tick, before.tick);
    assert.equal(context.footprintXZ.length, 4);
    assert.ok(
      context.footprintXZ.every((pair) => pair.length === 2 && pair.every(Number.isFinite)),
    );
    const player = context.entities.find((e) => e.kind === 'player');
    assert.ok(
      player &&
        Math.abs(player.x - before.player.x) < 0.001 &&
        Math.abs(player.z - before.player.z) < 0.001,
    );
    assert.ok(context.obstacles.length);
    assert.ok(!JSON.stringify(context).includes('runId'));
    const png = Buffer.from(image.split(',')[1]!, 'base64');
    assert.equal(png.readUInt32BE(16), 720);
    assert.ok(png.length > 10000);
    writeFileSync(join(output, sim + '.png'), png);
    writeFileSync(join(output, sim + '.json'), JSON.stringify(context, null, 2));
    await page.keyboard.press('Escape');
    await comment.waitFor({ state: 'hidden' });
    // The pair of ash stalkers just beyond the colonnade overlap in this view.
    await drag(0.7, 0.54, 0.1, 0.16);
    await comment.fill('Почему здесь виден только один противник?');
    await page.screenshot({ path: join(output, sim + '-mobs.png') });
    await comment.press('Enter');
    await page.getByText('Тест omp', { exact: true }).waitFor();
    const closeUp = inputs.at(-1)!.context;
    assert.deepEqual(closeUp.entities.map((e) => e.id).sort(), ['mob_0001', 'mob_0002']);
    assert.equal(closeUp.tick, before.tick);
    writeFileSync(join(output, sim + '-mobs.json'), JSON.stringify(closeUp, null, 2));
    await page.keyboard.press('Escape');
    await drag(0.01, 0.2, 0.05, 0.05);
    await comment.fill('Проверка границ');
    await comment.press('Enter');
    await page.getByText('Тест omp', { exact: true }).waitFor();
    assert.ok(!inputs.at(-1)!.context.entities.some((e) => e.kind === 'player'));
    assert.deepEqual(await state(), before);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await enter.waitFor();
    await enter.click();
    await canvas.waitFor();
    await page.setViewportSize({ width: sim === 'main' ? 1190 : 1200, height: 800 });
    await enter.waitFor();
    await page.locator('.game-dialog').getByRole('button', { name: 'Продолжить' }).click();
    await page.waitForFunction((t) => (window as any).__arpg.snapshot().tick > t + 3, before.tick);
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      sim,
      context.tick,
      context.entities.length,
      context.obstacles.length,
      png.length,
    );
  }
} finally {
  await browser?.close();
  await server.close();
  await app.close();
  rmSync(store, { recursive: true, force: true });
}
