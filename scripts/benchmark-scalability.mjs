import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { availableParallelism, cpus, platform, release, totalmem } from 'node:os';
import { dirname, extname, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = resolve(root, 'apps/web');
const { values } = parseArgs({
  options: {
    case: { type: 'string', multiple: true },
    blocks: { type: 'string', default: '1' },
    channel: { type: 'string' },
    browser: { type: 'string', default: 'chromium' },
    headed: { type: 'boolean' },
    software: { type: 'boolean' },
    allocations: { type: 'boolean' },
    output: { type: 'string', default: 'artifacts/scalability/results.json' },
    'video-dir': { type: 'string' },
    'build-only': { type: 'boolean' },
    'baseline-dist': { type: 'string' },
  },
});
const engine = { chromium, firefox, webkit }[values.browser];
assert.ok(engine, 'Use --browser=chromium, firefox or webkit');
assert.ok(
  values.browser === 'chromium' || !(values.channel || values.software),
  'Channel and ANGLE apply to Chromium',
);
assert.ok(
  !values.allocations || values.browser === 'chromium',
  'Allocation sampling requires Chromium CDP',
);
const blocks = Number(values.blocks);
assert.ok(Number.isInteger(blocks) && blocks >= 1 && blocks <= 100, 'Expected 1–100 blocks');
const cases = (
  values.case ?? ['enemies=25,seconds=30', 'enemies=100,seconds=30', 'enemies=300,seconds=30']
).map((raw) => new URLSearchParams(raw.replaceAll(',', '&')));
const output = resolve(values.output);
const videoDir = values['video-dir'] ? resolve(values['video-dir']) : null;
const dist = resolve(app, 'dist-scalability');
const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const manifest = {
  revision: git(['rev-parse', 'HEAD']),
  workingTree: git(['status', '--porcelain', '--untracked-files=normal'])
    .split('\n')
    .filter(Boolean),
  node: process.version,
  voxkeraVersion: JSON.parse(
    await readFile(resolve(root, 'node_modules/@voxkera/voxel-babylon/package.json')),
  ).version,
  fixture: createHash('sha256')
    .update(await readFile(resolve(app, 'src/scalability.ts')))
    .digest('hex'),
  renderer: createHash('sha256')
    .update(await readFile(resolve(root, 'packages/game-client/src/presentation/renderer.ts')))
    .digest('hex'),
  dependencyLock: createHash('sha256')
    .update(await readFile(resolve(root, 'package-lock.json')))
    .digest('hex'),
};
await build({
  root: app,
  base: './',
  configFile: resolve(app, 'vite.config.ts'),
  logLevel: 'warn',
  build: {
    outDir: dist,
    emptyOutDir: true,
    rollupOptions: { input: resolve(app, 'scalability.html') },
  },
});
await writeFile(resolve(dist, 'bench-manifest.json'), JSON.stringify(manifest, null, 2));
if (values['build-only']) process.exit(0);

const variants = [{ id: 'candidate', dist, manifest }];
if (values['baseline-dist']) {
  assert.ok(
    cases.every((c) => (c.get('animation') ?? 'full') === 'full'),
    'Use the full animation policy when comparing with the Stage I renderer',
  );
  const baseline = resolve(values['baseline-dist']);
  const baselineManifest = JSON.parse(await readFile(resolve(baseline, 'bench-manifest.json')));
  assert.equal(
    baselineManifest.fixture,
    manifest.fixture,
    'Baseline must use the same arena fixture',
  );
  variants.unshift({ id: 'baseline', dist: baseline, manifest: baselineManifest });
}
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  try {
    const [, id, ...pieces] = new URL(req.url, 'http://localhost').pathname.split('/');
    const directory = variants.find((variant) => variant.id === id)?.dist;
    if (!directory) {
      res.writeHead(404).end();
      return;
    }
    const path = resolve(directory, ...pieces);
    if (!path.startsWith(directory + sep) || !(await stat(path)).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cache-Control': 'no-store',
    });
    createReadStream(path).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const results = [];
try {
  browser = await engine.launch({
    channel: values.channel,
    headless: !values.headed,
    args:
      values.browser === 'chromium'
        ? [
            '--enable-precise-memory-info',
            '--disable-background-timer-throttling',
            ...(values.software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
            ...(!values.software && platform() === 'win32' ? ['--use-angle=d3d11'] : []),
          ]
        : [],
  });
  const environment = {
    platform: platform(),
    release: release(),
    cpu: cpus()[0]?.model,
    logicalCores: availableParallelism(),
    totalRamBytes: totalmem(),
    browser: values.browser,
    version: browser.version(),
    channel: values.channel ?? null,
    softwareRequested: Boolean(values.software),
    headed: Boolean(values.headed),
    allocationSampling: Boolean(values.allocations),
    recording: Boolean(videoDir),
  };
  await mkdir(dirname(output), { recursive: true });
  for (let block = 0; block < blocks; block++) {
    for (const [index, query] of cases.entries()) {
      const order = (block + index) % 2 ? [...variants].reverse() : variants;
      const resolution = Number(query.get('resolution') ?? 720);
      for (const variant of order) {
        const viewport = { width: Math.round((resolution * 16) / 9), height: resolution };
        const page = await browser.newPage({
          viewport,
          ...(videoDir && {
            recordVideo: { dir: resolve(videoDir, 'raw'), size: { width: 1280, height: 720 } },
          }),
        });
        const recording = page.video();
        const errors = [];
        page.on('pageerror', (error) => {
          errors.push(error.message);
          console.error(error.stack ?? error.message);
        });
        try {
          await page.goto(`${origin}/${variant.id}/scalability.html?${query}`);
          await page.waitForFunction(
            () => window.pathOfBydloScalability?.ready || window.pathOfBydloScalabilityError,
            null,
            { timeout: 90_000 },
          );
          assert.deepEqual(errors, []);
          const seconds = Number(query.get('seconds') ?? 30);
          const cdp =
            values.browser === 'chromium' ? await page.context().newCDPSession(page) : null;
          const heapAtStart = cdp ? await cdp.send('Runtime.getHeapUsage') : null;
          if (values.allocations)
            await cdp.send('HeapProfiler.startSampling', {
              samplingInterval: 32768,
              includeObjectsCollectedByMajorGC: true,
              includeObjectsCollectedByMinorGC: true,
            });
          const probeInput = async () => {
            for (let i = 0; i < Math.min(5, Math.max(1, Math.floor(seconds / 2))); i++) {
              await page.keyboard.press('Space');
              await new Promise((resolve) => setTimeout(resolve, 750));
            }
          };
          await Promise.all([
            page.waitForFunction(() => window.pathOfBydloScalability.result, null, {
              timeout: seconds * 1000 + 180_000,
            }),
            probeInput(),
          ]);
          const result = await page.evaluate(() => window.pathOfBydloScalability.result);
          const heapAfterDispose = cdp ? await cdp.send('Runtime.getHeapUsage') : null;
          if (values.allocations) {
            const { profile } = await cdp.send('HeapProfiler.stopSampling');
            result.sampledAllocationBytes = profile.samples.reduce(
              (sum, sample) => sum + sample.size,
              0,
            );
            await writeFile(
              `${output}.${block}.${index}.${variant.id}.heapprofile`,
              JSON.stringify(profile),
            );
          }
          await cdp?.detach();
          assert.deepEqual(errors, []);
          assert.equal(result.peakEnemies, result.config.enemies);
          assert.deepEqual(result.size, [Math.round((resolution * 16) / 9), resolution]);
          assert.deepEqual(result.cleanup, { meshes: 0, materials: 0, liveInstances: 0 });
          assert.ok(result.frame.samples > 0 && result.simulatedTicks > 0);
          const videoFile = videoDir
            ? resolve(videoDir, `${variant.id}-case-${index + 1}-block-${block + 1}.webm`)
            : null;
          if (recording && videoFile) {
            await page.evaluate(
              ({ variant, result }) => {
                const label = document.querySelector('output');
                label.value = `${variant} · ${result.config.enemies} mobs · first frame ${result.navToFirstFrameMs.toFixed(0)} ms · frame p95 ${result.frame.p95.toFixed(1)} ms · tick p95 ${result.simulation.p95.toFixed(2)} ms`;
              },
              { variant: variant.id, result },
            );
            await page.waitForTimeout(2200);
            await page.close();
            await recording.saveAs(videoFile);
            await recording.delete();
          }
          results.push({
            block,
            case: index,
            variant: variant.id,
            ...result,
            heapAtStart,
            heapAfterDispose,
            ...(videoFile && { videoFile }),
          });
          await writeFile(
            output,
            JSON.stringify(
              {
                environment,
                variants: variants.map(({ id, manifest }) => ({ id, manifest })),
                results,
              },
              null,
              2,
            ),
          );
          console.log(
            `${variant.id} block=${block + 1} enemies=${result.config.enemies} p95=${result.frame.p95.toFixed(2)} ms · ${result.simulatedTicks} ticks`,
          );
        } catch (error) {
          if (errors.length) console.error(errors.join('\n'));
          throw error;
        } finally {
          await page.close();
        }
      }
    }
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
