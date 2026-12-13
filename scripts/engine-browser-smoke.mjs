import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputArg = process.argv.indexOf('--output');
const output = path.resolve(
  root,
  outputArg >= 0 ? process.argv[outputArg + 1] : 'artifacts/engine-consumer',
);
const fixture = path.join(root, 'tests/e2e/engine-consumer');
const outDir = path.join(output, 'production');
await fs.mkdir(output, { recursive: true });
const aliases = Object.fromEntries(
  ['domain', 'content', 'simulation', 'dungeon', 'editor', 'protocol', 'client'].map((name) => [
    `@arpg/game-${name}`,
    path.join(root, `packages/game-${name}/src/index.ts`),
  ]),
);
aliases['@babylonjs/core'] = path.join(root, 'node_modules/@babylonjs/core');
const config = {
  configFile: false,
  root: fixture,
  resolve: { alias: aliases, dedupe: ['@babylonjs/core'] },
  build: { outDir, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 3000 },
  logLevel: 'warn',
};
await build(config);
const server = await preview({
  ...config,
  preview: { host: '127.0.0.1', port: 0, strictPort: false },
});
const address = server.httpServer.address();
assert.ok(address && typeof address === 'object', 'Preview did not bind');
const url = new URL(`http://127.0.0.1:${address.port}/`);
const bounds = process.argv.find(arg => arg.startsWith('--bounds='))?.slice('--bounds='.length);
if (bounds) url.searchParams.set('bounds', bounds);
let browser;
const errors = [];
const report = {
  ok: false,
  fixture: 'production GameRenderer + Simulation',
  isolatedDependencies: false,
  cycles: [],
  errors,
  limitations: [
    'Desktop Chromium/WebGL software backend; no physical mobile/GPU performance acceptance.',
    '25 real actors are deliberately debug-spawned above this authored dungeon alive cap.',
    'Fixture controls dispatch simulation commands; this is not a complete game UI acceptance.',
  ],
};
try {
  const launchOptions = {
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  };
  if (process.env.CHROME_PATH)
    browser = await chromium.launch({ ...launchOptions, executablePath: process.env.CHROME_PATH });
  else if (process.env.BROWSER_CHANNEL)
    browser = await chromium.launch({ ...launchOptions, channel: process.env.BROWSER_CHANNEL });
  else {
    try {
      browser = await chromium.launch(launchOptions);
    } catch (error) {
      if (!String(error).includes("Executable doesn't exist")) throw error;
      browser = await chromium.launch({ ...launchOptions, channel: 'chrome' });
    }
  }
  const context = await browser.newContext({
    viewport: { width: 1120, height: 930 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(url.href, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__engineSmoke?.diagnostics().frames > 2, undefined, {
    timeout: 60_000,
    polling: 'raf',
  });
  report.browser = await browser.version();
  report.graphics = await page.evaluate(() => {
    const gl =
      document.querySelector('canvas').getContext('webgl2') ??
      document.querySelector('canvas').getContext('webgl');
    const extension = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : 'unavailable',
      version: gl?.getParameter(gl.VERSION),
    };
  });
  report.publicCharacterContracts = await page.evaluate(() =>
    window.__engineSmoke.verifyPublicCharacterContracts(),
  );
  report.forms = await page.evaluate(() => window.__engineSmoke.verifyForms());
  report.packedActor = await page.evaluate(() => window.__engineSmoke.verifyPackedActor());
  let initialCounts;
  for (let cycle = 0; cycle < 20; cycle++) {
    if (cycle) await page.evaluate(() => window.__engineSmoke.start());
    await page.waitForFunction(() => window.__engineSmoke.diagnostics().frames > 2, undefined, {
      timeout: 60_000,
      polling: 'raf',
    });
    const initial = await page.evaluate(() => window.__engineSmoke.diagnostics());
    assert.equal(initial.actors, 25, 'Stress fixture must contain 25 actual simulation actors');
    assert.equal(initial.stats.rigs, 25, 'Renderer must instantiate every simulation actor');
    assert.equal(initial.stats.packedRigs, 24, 'All mobs must use the production packed renderer');
    assert.ok(initial.prefabs > 0, 'Dungeon prefab templates must render');
    assert.equal(initial.rootY, initial.floorY, 'Player root must use grounded placement');
    if (!initialCounts) initialCounts = initial.counts;
    else
      assert.deepEqual(
        initial.counts,
        initialCounts,
        'Restart changed stable initial renderer resource counts',
      );
    const startingTick = initial.tick;
    await page.locator('#move').click();
    await page.waitForFunction(
      (tick) => window.__engineSmoke.diagnostics().tick >= tick + 20,
      startingTick,
      { timeout: 60_000, polling: 'raf' },
    );
    const moved = await page.evaluate(() => window.__engineSmoke.diagnostics());
    assert.ok(
      moved.player.x > initial.player.x + 0.1,
      'Input did not move the actual simulation player',
    );
    assert.notDeepEqual(
      moved.rotations,
      initial.rotations,
      'Visible rig pose did not advance while moving',
    );
    await page.locator('#cast').click();
    await page.waitForFunction(
      (tick) => window.__engineSmoke.diagnostics().tick >= tick + 5,
      moved.tick,
      { timeout: 60_000, polling: 'raf' },
    );
    const action = await page.evaluate(() => window.__engineSmoke.diagnostics());
    assert.ok(action.player.action, 'Input did not start a simulation action');
    assert.ok(action.player.locomotion === 'walk', 'Action should compose over moving locomotion');
    assert.notDeepEqual(
      action.rotations.upperArmL,
      moved.rotations.upperArmL,
      'Upper body action pose did not change',
    );
    const actionFrame = action.frames;
    await page.waitForFunction(
      (frame) => window.__engineSmoke.diagnostics().frames > frame + 2,
      actionFrame,
      { timeout: 60_000, polling: 'raf' },
    );
    const progressed = await page.evaluate(() => window.__engineSmoke.diagnostics());
    report.current = { initial, moved, action, progressed };
    assert.notDeepEqual(
      progressed.rotations.upperArmL,
      action.rotations.upperArmL,
      'Action pose is stuck restarting at the first frame',
    );
    const pixels = await page.evaluate(() => window.__engineSmoke.pixels());
    assert.ok(pixels.nonblank, 'Rendered game canvas is blank');
    if (cycle === 0)
      await page.screenshot({ path: path.join(output, 'actual-arpg-stress.png'), fullPage: false });
    const disposed = await page.evaluate(() => window.__engineSmoke.dispose());
    assert.equal(disposed.disposed, true);
    assert.ok(
      Object.values(disposed.counts).every((n) => n === 0),
      `Scene resources remain: ${JSON.stringify(disposed.counts)}`,
    );
    assert.equal(disposed.stats.characterLiveInstances, 0);
    assert.equal(disposed.engines, disposed.engineBaseline, 'Engine leaked across restart');
    report.cycles.push({ initial, moved, action, progressed, pixels, disposed });
  }
  report.frameCpuMilliseconds = await page.evaluate(() => window.__engineSmoke.frameTimes());
  const dependencyLinks = [];
  for (const name of [
    'engine-recipe',
    'engine-terrain',
    'engine-scene',
    'voxel-core',
    'voxel-babylon',
    'scene-babylon',
  ]) {
    const stat = await fs.lstat(path.join(root, 'node_modules/@voxkera', name));
    dependencyLinks.push(stat.isSymbolicLink());
  }
  report.isolatedDependencies = dependencyLinks.every((link) => !link);
  if (process.argv.includes('--require-isolated'))
    assert.equal(
      report.isolatedDependencies,
      true,
      'Browser consumer must use unpacked tarballs, not linked engine packages',
    );
  assert.deepEqual(errors, [], 'Browser reported errors');
  report.ok = true;
  console.log(
    'PASS browser engine consumer: actual dungeon/prefabs, 25 simulation actors, move/cast composition, material/ground contracts, 20 clean restarts',
  );
} catch (error) {
  report.failure = error.stack ?? String(error);
  throw error;
} finally {
  await fs.writeFile(
    path.join(output, 'browser-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
