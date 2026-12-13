import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { createApp } from '../apps/server/src/app';
const followup = process.argv.includes('--stage-iv-followup');
const stageIv = followup || process.argv.includes('--stage-iv');
const output = resolve(process.env.ARPG_UI_OUTPUT ?? 'artifacts/acceptance/ui');
mkdirSync(output, { recursive: true });
const app = createApp({ storePath: join(mkdtempSync(join(tmpdir(), 'arpg-ui-')), 'db.json') });
const port = await app.listen(0);
const server = await preview({
  root: resolve('apps/web'),
  configFile: resolve('apps/web/vite.config.ts'),
  preview: {
    port: 0,
    host: '127.0.0.1',
    proxy: { '/api': { target: `http://127.0.0.1:${port}` } },
  },
  logLevel: 'warn',
});
const address = server.httpServer.address();
assert.ok(address && typeof address === 'object');
const url = `http://127.0.0.1:${address.port}`;
const options = {
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};
let browser;
const errors: string[] = [];
const checks: string[] = [];
try {
  try {
    browser = await chromium.launch({ ...options, channel: process.env.BROWSER_CHANNEL });
  } catch {
    browser = await chromium.launch({ ...options, channel: 'chrome' });
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', (e) => errors.push(e.message));
  if (stageIv) await page.addInitScript(() => {
    const probe = { opened: [] as (string | null)[], returned: 0 };
    Object.assign(window, { __stageIvWorkerProbe: probe });
    const original = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      const packet = message as { kind?: string; setup?: unknown; transport?: string;
        snapshot?: { kind?: string; buffer?: unknown } } | undefined;
      const buffer = packet?.kind === 'return' && packet.snapshot?.kind === 'transfer' ? packet.snapshot.buffer : null;
      const returning = buffer instanceof ArrayBuffer && buffer.byteLength > 0;
      Reflect.apply(original, this, arguments);
      if (packet?.kind === 'open' && packet.setup) probe.opened.push(packet.transport ?? null);
      if (returning && buffer.byteLength === 0) probe.returned++;
    };
  });
  await page.goto(`${url}/#/atlas`, { waitUntil: 'networkidle' });
  await page.locator('.atlas-node').first().waitFor();
  await page.getByAltText('Игровая сцена · Crypt of Ashes').waitFor();
  await page.screenshot({ path: join(output, 'atlas-desktop.png'), fullPage: true });
  const map = page.getByRole('region', { name: 'Карта подземелий' });
  const home = await page.locator('.atlas-terrain').getAttribute('style');
  await map.focus();
  await page.keyboard.press('+');
  assert.notEqual(await page.locator('.atlas-terrain').getAttribute('style'), home);
  await page.keyboard.press('Home');
  assert.equal(await page.locator('.atlas-terrain').getAttribute('style'), home);
  checks.push('Desktop atlas renders a scene preview and supports keyboard zoom and reset');
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const phone = await mobile.newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto(`${url}/#/atlas`);
  const frostNode = phone.getByRole('button', { name: 'Frost Reliquary', exact: true });
  await frostNode.waitFor();
  await phone.screenshot({ path: join(output, 'atlas-mobile.png'), fullPage: true });
  await frostNode.tap();
  await phone.getByAltText('Игровая сцена · Frost Reliquary').waitFor();
  assert.equal(await frostNode.getAttribute('aria-pressed'), 'true');
  const initialScale = await phone.locator('.atlas-terrain').getAttribute('style');
  await phone.getByRole('button', { name: 'Приблизить карту', exact: true }).tap();
  assert.notEqual(await phone.locator('.atlas-terrain').getAttribute('style'), initialScale);
  await phone.getByRole('searchbox').fill('Frost');
  await phone.getByRole('heading', { name: 'Frost Reliquary', exact: true }).waitFor();
  assert.equal(await phone.locator('.atlas-node').count(), 1);
  const latest = await phone
    .getByRole('link', { name: 'Открыть подземелье', exact: true })
    .getAttribute('href');
  assert.match(latest ?? '', /\/frost-reliquary\?revision=1$/);
  await phone.screenshot({ path: join(output, 'atlas-mobile-filtered.png'), fullPage: true });
  assert.equal(
    await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
  );
  await phone.getByRole('link', { name: 'Открыть подземелье', exact: true }).tap();
  await phone.waitForURL(/\/frost-reliquary\?revision=1$/);
  await phone.getByRole('heading', { name: 'Начать прохождение', exact: true }).waitFor();
  await mobile.close();
  checks.push(
    'Phone emulation can tap a node, zoom, filter and open the pinned revision without horizontal overflow',
  );
  await page.goto(`${url}/#/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Нет аккаунта? Зарегистрироваться', exact: true }).click();
  await page.getByLabel('Логин', { exact: true }).fill('ui_acceptance');
  await page.getByLabel('Имя игрока', { exact: true }).fill('Тестовый игрок');
  await page.getByLabel('Пароль', { exact: true }).fill('acceptance-pass-2026');
  await page.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
  await page.waitForURL(/#\/atlas/);
  checks.push('Registered through UI');
  const fixture = Object.values(app.context.store.data().users).find(
    (user) => user.displayName === 'Тестовый игрок',
  );
  assert.ok(fixture);
  await page.evaluate(async () => {
    const token = localStorage.getItem('arpg.token');
    await fetch('/api/hero', { headers: { Authorization: `Bearer ${token}` } });
  });
  app.context.store.transaction((db) => {
    db.heroes[fixture.id] = {
      ...db.heroes[fixture.id]!,
      inventory: Object.keys(CONTENT_CATALOG.items ?? {}),
    };
  });
  await page.getByRole('link', { name: 'Герой', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить героя', exact: true }).waitFor();
  const icons = await page
    .locator('.hero-item-grid img')
    .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  assert.equal(icons.length, Object.keys(CONTENT_CATALOG.items ?? {}).length);
  assert.equal(new Set(icons).size, icons.length);
  await page.screenshot({ path: join(output, 'hero.png'), fullPage: true });
  await page.getByRole('button', { name: 'Сохранить героя', exact: true }).click();
  await page.getByRole('status').waitFor();
  checks.push(
    'Every catalog item has distinct artwork in the inventory, and the hero saves through the UI',
  );
  await page.getByRole('link', { name: 'Редактор', exact: true }).click();
  await page.getByRole('button', { name: 'Новая карта', exact: true }).click();
  await page.getByLabel('Название карты', { exact: true }).waitFor();
  await page.screenshot({ path: join(output, 'editor.png'), fullPage: true });
  checks.push('New draft and real editor viewport loaded');
  await page.getByRole('link', { name: 'Настройки', exact: true }).click();
  await page.getByRole('heading', { name: 'Настройки', exact: true }).waitFor();
  await page.screenshot({ path: join(output, 'settings.png'), fullPage: true });
  const sandboxWorker = page.waitForEvent('worker', {
    predicate: worker => worker.url().includes('simulation-worker-'),
    timeout: 60_000,
  });
  const sandboxFlags = (stageIv ? '&sim=worker&bounds=affine&snapshotTransport=transfer' : '') +
    (followup ? '&snapshotDecode=share-unchanged&animationPose=borrowed&shaderDefines=reuse&architectureGeometry=typed&pavingResidency=paged' : '');
  await Promise.all([sandboxWorker, page.goto(`${url}/#/play/crypt-of-ashes?mode=sandbox&class=witch${sandboxFlags}`, {
    waitUntil: 'networkidle',
  })]);
  await page.locator('.hud-player').waitFor({ timeout: 60000 });
  if (stageIv) {
    await page.waitForFunction(() => {
      const probe = (window as unknown as { __stageIvWorkerProbe: { opened: (string | null)[]; returned: number } })
        .__stageIvWorkerProbe;
      return probe.opened.length > 0 && probe.opened.every(mode => mode === 'transfer') && probe.returned > 0;
    });
    checks.push('Stage IV sandbox opened the production Worker with transfer and returned a snapshot buffer');
  }
  await page.mouse.move(800, 400);
  await page.getByRole('button', { name: 'Кровавая печать', exact: true }).click();
  await page.waitForFunction(() => {
    const meter = document.querySelector<HTMLMeterElement>('meter[aria-label="Мана"]');
    return !!meter && meter.value < meter.max;
  });
  assert.ok(await page.locator('.hud-actions button[data-state=unaffordable]').count());
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyD');
  await page.mouse.move(800, 400);
  await page.mouse.click(800, 400);
  await page.screenshot({ path: join(output, 'combat-desktop.png'), fullPage: true });
  checks.push('Production simulation worker, sandbox render, keyboard and attack controls loaded');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.getByRole('heading', { name: 'Пауза', exact: true }).waitFor();
  checks.push('Focus loss pauses local game');
  await page
    .locator('.game-dialog')
    .getByRole('button', { name: 'Продолжить', exact: true })
    .click();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: 'Включить сенсорное управление', exact: true }).click();
  await page.locator('.touch-controls').waitFor();
  assert.equal(await page.getByRole('meter', { name: 'Здоровье' }).count(), 1);
  await page.screenshot({ path: join(output, 'combat-touch.png'), fullPage: true });
  for (const name of ['Бег', 'Блок', 'Парировать', 'Точка'])
    assert.equal(
      await page.locator('.touch-controls').getByRole('button', { name, exact: true }).count(),
      1,
    );
  checks.push(
    'Desktop cast updates mana and affordable states, and landscape touch HUD exposes sprint, guard, parry and ground placement',
  );
  assert.equal(
    await page.evaluate(() => Boolean((window as unknown as { __arpg?: unknown }).__arpg)),
    false,
  );
  checks.push('Production does not expose simulation debug mutations');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, checks, errors }, null, 2));
} finally {
  writeFileSync(join(output, 'report.json'), JSON.stringify({ checks, errors }, null, 2));
  await browser?.close();
  await new Promise<void>((r) => server.httpServer.close(() => r()));
  await app.close();
}
