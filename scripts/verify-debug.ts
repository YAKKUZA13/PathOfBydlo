import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { createApp } from '../apps/server/src/app';
const output = resolve('artifacts/acceptance/debug');
mkdirSync(output, { recursive: true });
const app = createApp({ storePath: join(mkdtempSync(join(tmpdir(), 'arpg-debug-')), 'db.json') }),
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(
    `http://127.0.0.1:${address.port}/#/play/crypt-of-ashes?mode=sandbox&class=witch`,
  );
  await page.locator('.hud-player').waitFor({ timeout: 60000 });
  await page.keyboard.press('F3');
  await page.locator('.debug-overlay').waitFor();
  await page.waitForFunction(() =>
    document.querySelector('.debug-overlay')?.textContent?.includes('commandQueueLength'),
  );
  const result = JSON.parse(await page.locator('.debug-overlay').innerText());
  assert.equal(typeof result.simulation.commandQueueLength, 'number');
  assert.ok(result.simulation.player.resistances);
  assert.ok(result.simulation.hitboxes.length > 0);
  assert.ok(Array.isArray(result.simulation.los));
  assert.ok(Array.isArray(result.simulation.ai));
  assert.ok(Array.isArray(result.simulation.activeMapRules));
  assert.ok(result.simulation.performance.simStepMs >= 0);
  assert.equal(typeof result.renderer.renderCpuMs, 'number');
  assert.ok(result.renderer.renderCpuMs >= 0);
  assert.ok(result.renderer.gpuFrameMs === null || result.renderer.gpuFrameMs >= 0);
  assert.deepEqual(errors, []);
  await page.screenshot({ path: join(output, 'overlay.png') });
  writeFileSync(
    join(output, 'report.json'),
    JSON.stringify(
      { ok: true, renderer: result.renderer, performance: result.simulation.performance, errors },
      null,
      2,
    ),
  );
  console.log('PASS dev F3 diagnostics, CPU/GPU instrumentation and simulation profiling');
} finally {
  await browser?.close();
  await server.close();
  await app.close();
}
