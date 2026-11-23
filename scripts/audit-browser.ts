import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { createApp } from '../apps/server/src/app';

const output = resolve('artifacts/spec-audit');
mkdirSync(output, { recursive: true });
const app = createApp({
  storePath: join(mkdtempSync(join(tmpdir(), 'arpg-browser-audit-')), 'db.json'),
});
const port = await app.listen(0);
const server = await preview({
  configFile: resolve('apps/web/vite.config.ts'),
  root: resolve('apps/web'),
  preview: {
    host: '127.0.0.1',
    port: 0,
    proxy: { '/api': { target: `http://127.0.0.1:${port}` } },
  },
  logLevel: 'warn',
});
const address = server.httpServer.address();
if (!address || typeof address === 'string') throw new Error('Preview did not bind');
const url = `http://127.0.0.1:${address.port}`;
const options = {
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};
let browser;
const report: Record<string, any> = {
  errors: [],
  checks: [],
  limitations: [
    'Desktop Chromium with software WebGL. No physical phone/gamepad acceptance.',
    'Browser probes exercise production build with real DOM adapters and simulation.',
  ],
};
try {
  try {
    browser = await chromium.launch(options);
  } catch {
    browser = await chromium.launch({ ...options, channel: 'chrome' });
  }
  report.browser = await browser.version();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  // tsx preserves function names; callbacks serialized by Playwright need this helper.
  await page.addInitScript('window.__name = (target, name) => target;');
  page.on('pageerror', (e) => report.errors.push(e.message));
  await page.goto(`${url}/#/atlas`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(output, 'atlas.png'), fullPage: true });
  report.atlas = {
    heading: await page.locator('h1').allTextContents(),
    nodeCount: await page.locator('.atlas-node').count(),
  };
  await page.goto(`${url}/#/play/crypt-of-ashes?mode=sandbox&class=witch`, {
    waitUntil: 'networkidle',
  });
  await page.waitForFunction(() => (window as any).__arpg?.tick() > 10, undefined, {
    timeout: 60000,
  });
  await page.screenshot({ path: join(output, 'game-desktop.png'), fullPage: true });
  const initial = await page.evaluate(() => (window as any).__arpg.player());
  await page.keyboard.down('KeyD');
  await page.waitForFunction(
    (x: number) => (window as any).__arpg.player().pose.position.x > x + 0.3,
    initial.pose.position.x,
  );
  await page.keyboard.up('KeyD');
  report.checks.push({ id: 'desktop-keyboard-move', pass: true });
  const blurred = await page.evaluate(async () => {
    const a = (window as any).__arpg;
    const before = a.tick();
    window.dispatchEvent(new Event('blur'));
    await new Promise((r) => setTimeout(r, 350));
    return { before, after: a.tick(), pausedVisible: !!document.querySelector('.pause-plate') };
  });
  report.checks.push({
    id: 'auto-pause-on-blur',
    pass: blurred.after === blurred.before,
    actual: blurred,
  });
  const touch = await page.evaluate(() => {
    const a = (window as any).__arpg;
    a.touch.setMove(1, 0);
    const first = a.inputs.sample(100000, 'player');
    const second = a.inputs.sample(100001, 'player');
    a.touch.setMove(0, 0);
    return { first, second };
  });
  report.checks.push({
    id: 'real-touch-adapter-hold',
    pass: touch.second.some((c: any) => c.kind === 'move' && c.dir.x === 1),
    actual: touch,
  });
  const pad = await page.evaluate(() => {
    const a = (window as any).__arpg;
    a.touch.sample(100001, 'player'); // Consume touch release before isolating gamepad.
    const original = navigator.getGamepads;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [
        {
          connected: true,
          axes: [1, 0, 0, 0],
          buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
        },
      ],
    });
    const first = a.inputs.sample(100002, 'player');
    const second = a.inputs.sample(100003, 'player');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: original });
    return { first, second };
  });
  report.checks.push({
    id: 'real-gamepad-adapter-hold',
    pass: pad.second.some((c: any) => c.kind === 'move' && c.dir.x === 1),
    actual: pad,
  });
  report.checks.push({
    id: 'production-debug-mutations-hidden',
    pass: !(await page.evaluate(() => Boolean((window as any).__arpg?.sim?.debug?.forceOutcome))),
  });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: 'touch', exact: true }).click();
  await page.screenshot({ path: join(output, 'game-mobile-landscape.png'), fullPage: true });
  report.touchButtons = await page.locator('.touch-controls button').allTextContents();
  report.checks.push({
    id: 'touch-sprint-control',
    pass: report.touchButtons.some((t: string) => /sprint/i.test(t)),
  });
  report.checks.push({
    id: 'touch-guard-parry-controls',
    pass: report.touchButtons.some((t: string) => /guard|parry/i.test(t)),
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'hide touch', exact: true }).click();
  await page.keyboard.down('KeyD');
  await page.waitForFunction(
    () => (window as any).__arpg.snapshot().entities.some((e: any) => e.kind === 'mob'),
    undefined,
    { timeout: 15000 },
  );
  await page.keyboard.up('KeyD');
  await page.mouse.move(950, 450);
  await page.mouse.down();
  const beforeAttack = await page.evaluate(() => (window as any).__arpg.tick());
  await page.waitForFunction(
    (tick: number) => (window as any).__arpg.tick() > tick + 60,
    beforeAttack,
  );
  await page.mouse.up();
  await page.keyboard.press('Digit1');
  await page.keyboard.press('Space');
  report.combat = await page.evaluate(() => ({
    tick: (window as any).__arpg.tick(),
    entities: (window as any).__arpg.entities(),
    telemetry: (window as any).__arpg.sim.getTelemetry(),
  }));
  await page.screenshot({ path: join(output, 'combat-desktop.png'), fullPage: true });
  await page.goto(`${url}/#/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /user_001/ }).click();
  await page.waitForURL(/#\/atlas/);
  await page.getByRole('link', { name: 'Workshop', exact: true }).click();
  await page.getByRole('button', { name: 'Copy the test level', exact: true }).click();
  await page.getByRole('button', { name: 'Playtest', exact: true }).waitFor();
  const editorHash = new URL(page.url()).hash;
  report.editor = {
    route: editorHash,
    title: await page.getByRole('textbox', { name: 'Dungeon title' }).inputValue(),
  };
  await page.screenshot({ path: join(output, 'editor.png'), fullPage: true });
  await page.getByRole('button', { name: 'Playtest', exact: true }).click();
  await page.waitForURL(/mode=playtest/);
  // Leave immediately: no dungeon clear, no result submission.
  await page.goto(url + '/' + editorHash, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Publish revision', exact: true }).click();
  await page.getByText(/Published revision 1/).waitFor();
  report.checks.push({
    id: 'ui-publish-without-completed-playtest',
    pass: false,
    actual: 'Published revision 1 immediately after entering and leaving playtest',
  });
  console.log(JSON.stringify(report.checks, null, 2));
} finally {
  writeFileSync(join(output, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await new Promise<void>((r) => server.httpServer.close(() => r()));
  await app.close();
}
