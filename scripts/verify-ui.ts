import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { createApp } from '../apps/server/src/app';
const output = resolve('artifacts/acceptance/ui');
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
    browser = await chromium.launch(options);
  } catch {
    browser = await chromium.launch({ ...options, channel: 'chrome' });
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}/#/atlas`, { waitUntil: 'networkidle' });
  await page.locator('.atlas-node').first().waitFor();
  await page.screenshot({ path: join(output, 'atlas-desktop.png'), fullPage: true });
  checks.push('Atlas nodes loaded');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(output, 'atlas-mobile.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  checks.push('Atlas mobile page has no horizontal document overflow');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${url}/#/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Нет аккаунта? Зарегистрироваться', exact: true }).click();
  await page.getByLabel('Логин', { exact: true }).fill('ui_acceptance');
  await page.getByLabel('Имя игрока', { exact: true }).fill('Тестовый игрок');
  await page.getByLabel('Пароль', { exact: true }).fill('acceptance-pass-2026');
  await page.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
  await page.waitForURL(/#\/atlas/);
  checks.push('Registered through UI');
  await page.getByRole('link', { name: 'Герой', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить героя', exact: true }).waitFor();
  await page.screenshot({ path: join(output, 'hero.png'), fullPage: true });
  await page.getByRole('button', { name: 'Сохранить героя', exact: true }).click();
  await page.getByRole('status').waitFor();
  checks.push('Saved persistent hero through UI');
  await page.getByRole('link', { name: 'Редактор', exact: true }).click();
  await page.getByRole('button', { name: 'Новая карта', exact: true }).click();
  await page.getByLabel('Название карты', { exact: true }).waitFor();
  await page.screenshot({ path: join(output, 'editor.png'), fullPage: true });
  checks.push('New draft and real editor viewport loaded');
  await page.getByRole('link', { name: 'Настройки', exact: true }).click();
  await page.getByRole('heading', { name: 'Настройки', exact: true }).waitFor();
  await page.screenshot({ path: join(output, 'settings.png'), fullPage: true });
  await page.goto(`${url}/#/play/crypt-of-ashes?mode=sandbox&class=witch`, {
    waitUntil: 'networkidle',
  });
  await page.locator('.hud-player').waitFor({ timeout: 60000 });
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyD');
  await page.mouse.move(800, 400);
  await page.mouse.click(800, 400);
  await page.screenshot({ path: join(output, 'combat-desktop.png'), fullPage: true });
  checks.push('Production sandbox render, keyboard and attack controls loaded');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.getByRole('heading', { name: 'Пауза', exact: true }).waitFor();
  checks.push('Focus loss pauses local game');
  await page
    .locator('.game-dialog')
    .getByRole('button', { name: 'Продолжить', exact: true })
    .click();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: 'Touch', exact: true }).click();
  await page.locator('.touch-controls').waitFor();
  await page.screenshot({ path: join(output, 'combat-touch.png'), fullPage: true });
  for (const name of ['Бег', 'Блок', 'Парировать', 'Точка'])
    assert.equal(
      await page.locator('.touch-controls').getByRole('button', { name, exact: true }).count(),
      1,
    );
  checks.push('Landscape touch HUD exposes sprint, guard, parry and ground placement');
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
