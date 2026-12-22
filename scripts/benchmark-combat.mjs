import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const [, , output, reference] = process.argv;
if (!output) throw Error('node scripts/benchmark-combat.mjs <output> [reference]');
if (reference) assert.notEqual(resolve(output), resolve(reference));
await mkdir(output, { recursive: true });
const save = (name, data) =>
  writeFile(resolve(output, name + '.json'), JSON.stringify(data, null, 2) + '\n');
const load = async (name) => JSON.parse(await readFile(resolve(reference, name + '.json'), 'utf8'));
const vite = await createServer({
  root: resolve('apps/web'),
  configFile: resolve('apps/web/vite.config.ts'),
  server: { port: 0 },
  logLevel: 'error',
});
let browser;
try {
  await vite.listen();
  const args =
    process.env.SOFTWARE_GL === '1'
      ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : [];
  browser = await chromium.launch({ args });
  for (const name of ['courtyard', 'mixed', 'stress']) {
    const page = await browser.newPage({
      viewport: { width: 640, height: 360 },
      deviceScaleFactor: 1,
    });
    page.setDefaultTimeout(90000);
    page.on('pageerror', (e) => console.error(e));
    await page.route('**/combat-probe', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<body style="margin:0"><canvas width="640" height="360"></canvas></body>',
      }),
    );
    await page.goto(vite.resolvedUrls.local[0] + 'combat-probe');
    const device = {
      cpu: cpus()[0]?.model,
      platform: platform(),
      release: release(),
      browser: browser.version(),
      args,
      quality: 'high',
      terrain: 'static',
      ...(await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) throw Error('No WebGL2');
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          gpu: gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
          width: innerWidth,
          height: innerHeight,
          dpr: devicePixelRatio,
        };
      })),
    };
    if (reference) assert.deepEqual(device, await load('device'));
    await save('device', device);
    const replay = reference
      ? await load(name + '-inputs')
      : await page.evaluate(
          async (scene) => (await import('/src/combat-benchmark.ts')).recordCombat(scene),
          name,
        );
    await save(name + '-inputs', replay);
    await page.evaluate(async (data) => {
      const mod = await import('/src/combat-benchmark.ts');
      mod.renderCombat(document.querySelector('canvas'), data).then(
        (result) => (window.result = result),
        (error) => (window.failure = String(error)),
      );
    }, replay);
    await page.waitForFunction(() => window.result || window.failure, null, { timeout: 180000 });
    const result = await page.evaluate(() => {
      if (window.failure) throw Error(window.failure);
      return window.result;
    });
    await save(name, result);
    if (reference) {
      const before = await load(name);
      for (const field of ['stateHash', 'eventHash', 'commandHash', 'accepted', 'ticksPerFrame'])
        assert.equal(result[field], before[field], name + ' ' + field);
    }
    console.log(
      name,
      result.frame,
      result.sampleToSubmit,
      result.accepted,
      result.unresolved,
      result.notPresented,
    );
    await page.close();
  }
} finally {
  await browser?.close();
  await vite.close();
}
