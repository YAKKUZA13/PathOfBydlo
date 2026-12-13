import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { availableParallelism, cpus, platform, release, totalmem } from 'node:os';
import { dirname, extname, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { build } from 'vite';
import { fixedInputLeadTicks, fixedInputTargetTick } from '../apps/web/src/fixed-input-probes.ts';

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
    'stage-i-dist': { type: 'string' },
    'cpu-profile': { type: 'boolean' },
    'heap-probe': { type: 'string' },
    'stage-iv': { type: 'string' },
    'candidate-flags': { type: 'string' },
    'control-flags': { type: 'string' },
    'bounds-profile': { type: 'boolean' },
    'gl-probe': { type: 'string' },
    'input-probes': { type: 'string' },
    'input-interval': { type: 'string' },
    'fixed-input-ticks': { type: 'boolean' },
    'reload-probe': { type: 'boolean' },
    'reload-seconds': { type: 'string' },
    'stage-iii-dist': { type: 'string' },
    'source-maps': { type: 'boolean' },
    'profile-window': { type: 'string' },
  },
});
const engine = { chromium, firefox, webkit }[values.browser];
assert.ok(engine, 'Use --browser=chromium, firefox or webkit');
assert.ok(
  values.browser === 'chromium' || !(values.channel || values.software),
  'Channel and ANGLE apply to Chromium',
);
assert.ok(
  !(values.allocations || values['cpu-profile']) || values.browser === 'chromium',
  'Profiling requires Chromium CDP',
);
const blocks = Number(values.blocks);
assert.ok(Number.isInteger(blocks) && blocks >= 1 && blocks <= 100, 'Expected 1–100 blocks');
const cases = (
  values.case ?? ['enemies=25,seconds=30', 'enemies=100,seconds=30', 'enemies=300,seconds=30']
).map((raw) => new URLSearchParams(raw.replaceAll(',', '&')));
const heapProbe = values['heap-probe'] === undefined ? 0 : Number(values['heap-probe']);
assert.ok(values['heap-probe'] === undefined || (values.browser === 'chromium' &&
  Number.isSafeInteger(heapProbe) && heapProbe >= 1), 'Heap probe requires a positive interval in seconds and Chromium');
const profileWindow = Number(values['profile-window'] ?? 0);
assert.ok(values['profile-window'] === undefined || ((values.allocations || values['cpu-profile']) && !heapProbe &&
  Number.isSafeInteger(profileWindow) && profileWindow > 0 &&
  cases.every(query => profileWindow <= Number(query.get('seconds') ?? 30) - 2)),
  'Profile windows require time before teardown and a separate GC run');
const output = resolve(values.output);
const stageIv = values['stage-iv'];
assert.ok(!stageIv || ['matched', 'bounds', 'audit', 'single', 'experiment'].includes(stageIv));
assert.ok(!stageIv || !values['stage-i-dist']);
assert.ok(stageIv !== 'matched' || values['baseline-dist']);
assert.ok(stageIv !== 'experiment' || (!values['baseline-dist'] && values['candidate-flags']),
  'Experiment pairs modes from one bundle and requires --candidate-flags');
assert.ok(!values['control-flags'] || stageIv === 'experiment', '--control-flags requires experiment mode');
assert.ok(!values['stage-iii-dist'] || (!values['baseline-dist'] && ['single', 'experiment'].includes(stageIv)),
  'Use the archived Stage III control with single or experiment mode');
const reloadSeconds = values['reload-seconds'] === undefined ? null : Number(values['reload-seconds']);
assert.ok(reloadSeconds === null || (values['reload-probe'] && [3, 10, 30].includes(reloadSeconds)),
  'A short reload requires --reload-probe and a 3, 10 or 30 second window');
assert.ok(cases.every(query => [null, '60', '120', 'uncapped'].includes(query.get('presentationFps'))),
  'Presentation scheduling supports 60, 120 or uncapped');
const fixedInput = values['fixed-input-ticks'];
const probeCount = values['input-probes'] === undefined ? undefined : Number(values['input-probes']);
const probeInterval = Number(values['input-interval'] ?? 750);
assert.ok(probeCount === undefined || Number.isSafeInteger(probeCount) && probeCount >= 0);
assert.ok(Number.isSafeInteger(probeInterval) && probeInterval > 0);
const fixedCount = fixedInput ? probeCount ?? 130 : 0;
assert.ok(!fixedInput || (fixedCount > 0 && fixedCount <= 130 &&
  cases.every(query => fixedInputTargetTick(fixedCount) < Number(query.get('seconds') ?? 30) * 60)),
  'Fixed input needs 1–130 probes and a measurement window covering the last target');
const glProbe = values['gl-probe'] ? (await import(pathToFileURL(resolve(values['gl-probe'])))).installGpuCounters : null;
const candidateFlags = Object.fromEntries(new URLSearchParams(values['candidate-flags']?.replaceAll(',', '&')));
const controlFlags = Object.fromEntries(new URLSearchParams(values['control-flags']?.replaceAll(',', '&')));
const videoDir = values['video-dir'] ? resolve(values['video-dir']) : null;
const dist = resolve(app, 'dist-scalability');
const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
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
    sourcemap: values['source-maps'] ? 'hidden' : false,
    rollupOptions: { input: resolve(app, 'scalability.html') },
  },
});
async function fileHashes(folder, prefix = '') {
  const hashes = {};
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = resolve(folder, entry.name);
    const label = prefix + entry.name;
    if (entry.isDirectory()) Object.assign(hashes, await fileHashes(file, `${label}/`));
    else if (entry.isFile()) hashes[label] = createHash('sha256').update(await readFile(file)).digest('hex');
  }
  return hashes;
}
if (stageIv) {
  manifest.diff = createHash('sha256').update(git(['diff', 'HEAD', '--binary'])).digest('hex');
  manifest.bundle = await fileHashes(dist);
  manifest.enginePackages = JSON.parse(await readFile(resolve(root, 'vendor/voxkera/manifest.json'))).packages
    .map(({ name, version, sha256 }) => ({ name, version, sha256 }));
}
await writeFile(resolve(dist, 'bench-manifest.json'), JSON.stringify(manifest, null, 2));
if (values['build-only']) process.exit(0);

const variants = stageIv === 'bounds' ? [
  { id: 'corners', dist, manifest, flags: { bounds: 'corners' } },
  { id: 'affine', dist, manifest, flags: { bounds: 'affine' } },
] : stageIv === 'audit' ? [
  { id: 'audit-off', dist, manifest, flags: { stageIvAudit: 'off' } },
  { id: 'audit-on', dist, manifest, flags: { stageIvAudit: 'on' } },
] : stageIv === 'experiment' ? [
  { id: 'baseline', dist, manifest, flags: { bounds: 'corners', snapshotTransport: 'clone', ...controlFlags } },
  { id: 'candidate', dist, manifest, flags: { bounds: 'corners', snapshotTransport: 'clone', ...candidateFlags } },
] : [{ id: 'candidate', dist, manifest, control: false, flags: candidateFlags }];
for (const [id, input] of [['baseline', values['baseline-dist']], ['stage-i', values['stage-i-dist']]]) {
  if (!input) continue;
  const baseline = resolve(input);
  const baselineManifest = JSON.parse(await readFile(resolve(baseline, 'bench-manifest.json')));
  assert.equal(
    baselineManifest.fixture,
    manifest.fixture,
    'Baseline must use the same arena fixture',
  );
  variants.unshift({ id, dist: baseline, manifest: baselineManifest, control: !stageIv });
}
if (values['stage-iii-dist']) {
  const baseline = resolve(values['stage-iii-dist']);
  const baselineManifest = JSON.parse(await readFile(resolve(baseline, 'bench-manifest.json')));
  const actual = await fileHashes(baseline);
  for (const [file, hash] of Object.entries(baselineManifest.bundle)) assert.equal(actual[file], hash, file);
  variants.unshift({ id: stageIv === 'single' ? 'baseline' : 'stage-iii', dist: baseline, manifest: baselineManifest });
}

// Keep the renderer, Worker clock and exact archived Stage III bundle intact.
// Drop late presentation slots rather than calling a render callback in bursts.
function pacePresentation(fps) {
  const nativeFrame = window.requestAnimationFrame.bind(window);
  const interval = 1000 / fps;
  const callbacks = new Map();
  let slot = 0;
  let deadline = 0;
  let pending = false;
  function schedule() {
    if (pending || callbacks.size === 0) return;
    pending = true;
    nativeFrame(tick);
  }
  function tick() {
    pending = false;
    const now = performance.now();
    if (now + 0.3 < deadline) { schedule(); return; }
    if (deadline === 0) deadline = now;
    deadline += (Math.max(0, Math.floor((now - deadline) / interval)) + 1) * interval;
    const batch = [...callbacks.keys()];
    for (const id of batch) {
      const callback = callbacks.get(id);
      if (!callback) continue;
      callbacks.delete(id);
      callback(now);
    }
    schedule();
  }
  window.requestAnimationFrame = callback => {
    callbacks.set(++slot, callback);
    schedule();
    return slot;
  };
  window.cancelAnimationFrame = id => { callbacks.delete(id); };
}
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
function fixedInputPairs(results) {
  const pairs = [];
  for (const baseline of results.filter(result => result.variant === 'baseline' && result.fixedInput)) {
    const candidate = results.find(result => result.variant === 'candidate' && result.block === baseline.block
      && result.case === baseline.case && result.fixedInput);
    if (!candidate) continue;
    const a = baseline.fixedInput.probes, b = candidate.fixedInput.probes;
    const onTarget = probe => probe.acknowledged?.tick === probe.targetTick
      && probe.acknowledged.appliedTick === probe.targetTick;
    const samples = [];
    for (const [index, control] of a.entries()) {
      const variant = b[index];
      if (!variant || variant.id !== control.id || variant.targetTick !== control.targetTick ||
          !onTarget(control) || !onTarget(variant) ||
          control.inputToSubmitMs === null || variant.inputToSubmitMs === null) continue;
      samples.push({ id: control.id, tick: control.targetTick,
        baselineInputToSubmitMs: control.inputToSubmitMs, candidateInputToSubmitMs: variant.inputToSubmitMs,
        baselineTickEndToSubmitMs: control.submittedAtMs - control.acknowledged.tickFinishedAtMs,
        candidateTickEndToSubmitMs: variant.submittedAtMs - variant.acknowledged.tickFinishedAtMs });
    }
    pairs.push({ case: baseline.case, block: baseline.block, planned: a.length, matchedCount: samples.length,
      fullTargetScheduleApplied: a.length === b.length && a.every(onTarget) && b.every(onTarget),
      meetsObservationTarget: samples.length >= 100, samples });
  }
  return pairs;
}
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
const dungeonHashes = new Map();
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
  let graphics = null;
  if (stageIv && values.browser === 'chromium') {
    const cdp = await browser.newBrowserCDPSession();
    try {
      const { gpu } = await cdp.send('SystemInfo.getInfo');
      graphics = { devices: gpu.devices, renderer: gpu.auxAttributes?.glRenderer ?? null };
    } finally { await cdp.detach(); }
  }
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
    cpuProfiling: Boolean(values['cpu-profile']),
    heapProbeSeconds: heapProbe,
    graphicsBufferProbe: Boolean(glProbe),
    ...(stageIv && { graphics }),
    recording: Boolean(videoDir),
  };
  await mkdir(dirname(output), { recursive: true });
  if (cases.some(query => Number(query.get('seconds') ?? 30) >= 300))
    await writeFile(`${output}.checkpoints.ndjson`, '');
  for (let block = 0; block < blocks; block++) {
    const orderOfCases = [...cases.entries()];
    if (block % 2) orderOfCases.reverse();
    for (const [index, query] of orderOfCases) {
      const comparable = variants.filter(variant => variant.id !== 'stage-i' || (query.get('animation') ?? 'full') === 'full');
      const shift = (block + index) % comparable.length;
      const order = comparable.slice(shift).concat(comparable.slice(0, shift));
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
        let progress, heapTimer, profileTimer;
        const errors = [];
        page.on('pageerror', (error) => {
          errors.push(error.message);
          console.error(error.stack ?? error.message);
        });
        try {
          const route = new URLSearchParams(query);
          const presentationFps = route.get('presentationFps');
          if (presentationFps && presentationFps !== 'uncapped') {
            await page.addInitScript(pacePresentation, Number(presentationFps));
          }
          route.delete('presentationFps');
          for (const [key, value] of Object.entries(variant.flags ?? {})) route.set(key, value);
          if (values['bounds-profile']) route.set('boundsProfile', 'on');
          if (fixedInput) {
            assert.ok(!variant.control && route.get('clock') !== 'coupled', 'Fixed input needs a Worker case');
            route.set('stageIvAudit', 'on');
            route.set('fixedInputCount', String(fixedCount));
          }
          if (glProbe && route.get('stageIvAudit') === 'on') await page.addInitScript(glProbe, { canvasId: null });
          if (variant.control) {
            route.set('rigs', 'objects');
            route.set('clock', 'coupled');
          }
          await page.goto(`${origin}/${variant.id}/scalability.html?${route}`);
          await page.waitForFunction(
            () => window.pathOfBydloScalability?.ready || window.pathOfBydloScalabilityError,
            null,
            { timeout: 90_000 },
          );
          assert.deepEqual(errors, []);
          const seconds = Number(query.get('seconds') ?? 30);
          if (seconds >= 300) progress = setInterval(async () => {
            try {
              const checkpoint = await page.evaluate(() => window.pathOfBydloScalability.checkpoint);
              if (!checkpoint) return;
              await writeFile(`${output}.checkpoint.json`, JSON.stringify(checkpoint, null, 2));
              await appendFile(`${output}.checkpoints.ndjson`,
                JSON.stringify({ block, case: index, variant: variant.id, capturedAt: new Date().toISOString(), ...checkpoint }) + '\n');
              console.log(`endurance ${variant.id} ${(checkpoint.elapsedMs / 1000).toFixed(0)}s · ${checkpoint.simulatedTicks} ticks`);
            } catch (error) {
              if (!page.isClosed()) console.warn(String(error));
            }
          }, 60_000);
          const cdp =
            values.browser === 'chromium' ? await page.context().newCDPSession(page) : null;
          const heapAtStart = cdp ? await cdp.send('Runtime.getHeapUsage') : null;
          const retainedHeap = [];
          let heapMeasurement = Promise.resolve();
          let heapError;
          const collectHeap = (phase) => {
            heapMeasurement = heapMeasurement.then(async () => {
              if (heapError) return;
              const before = await cdp.send('Runtime.getHeapUsage');
              await cdp.send('HeapProfiler.collectGarbage');
              const after = await cdp.send('Runtime.getHeapUsage');
              retainedHeap.push({ phase, before, after });
            }).catch(error => { heapError = error; });
          };
          if (heapProbe) {
            const start = performance.now();
            collectHeap('start');
            heapTimer = setInterval(() => collectHeap(Math.round((performance.now() - start) / 1000)), heapProbe * 1000);
          }
          if (values['cpu-profile']) {
            await cdp.send('Profiler.enable');
            await cdp.send('Profiler.start');
          }
          if (values.allocations)
            await cdp.send('HeapProfiler.startSampling', {
              samplingInterval: 32768,
              includeObjectsCollectedByMajorGC: true,
              includeObjectsCollectedByMinorGC: true,
            });
          const profilingStartedAt = performance.now();
          async function collectProfiles() {
            const durationMs = performance.now() - profilingStartedAt;
            const cpu = values['cpu-profile'] ? (await cdp.send('Profiler.stop')).profile : null;
            const allocation = values.allocations ? (await cdp.send('HeapProfiler.stopSampling')).profile : null;
            return { durationMs, cpu, allocation };
          }
          const endProfileWindow = profileWindow ? new Promise(resolve => {
            profileTimer = setTimeout(resolve, profileWindow * 1000);
          }).then(collectProfiles) : null;
          const probeInput = async () => {
            if (fixedInput) {
              for (let id = 1; id <= fixedCount; id++) {
                const handle = await page.waitForFunction(({ id, due }) => {
                  const state = window.pathOfBydloScalability;
                  if (state.result) return 'finished';
                  if (state.workerTick === null || state.workerTick < due) return false;
                  return state.armFixedInput(id) ? 'armed' : 'finished';
                }, { id, due: fixedInputTargetTick(id) - fixedInputLeadTicks }, { timeout: 15_000 });
                const armed = await handle.jsonValue();
                await handle.dispose();
                if (armed !== 'armed') break;
                await page.keyboard.press('Space');
              }
              return;
            }
            const count = probeCount ?? Math.min(5, Math.max(1, Math.floor(seconds / 2)));
            for (let i = 0; i < count; i++) {
              await page.keyboard.press('Space');
              if (i + 1 < count) await new Promise((resolve) => setTimeout(resolve, probeInterval));
            }
          };
          const [, , timedProfiles] = await Promise.all([
            page.waitForFunction(() => window.pathOfBydloScalability.result, null, {
              timeout: seconds * 1000 + 180_000,
            }),
            probeInput(),
            endProfileWindow,
          ]);
          const result = await page.evaluate(() => window.pathOfBydloScalability.result);
          const heapAfterDispose = cdp ? await cdp.send('Runtime.getHeapUsage') : null;
          if (heapProbe) {
            clearInterval(heapTimer);
            for (let checkpoint = 1; checkpoint <= 3; checkpoint++) {
              if (checkpoint > 1) await new Promise(resolve => setTimeout(resolve, 150));
              collectHeap(`disposed-${checkpoint}`);
              await heapMeasurement;
            }
            if (heapError) throw heapError;
          }
          const profiles = timedProfiles ?? await collectProfiles();
          if (profiles.cpu)
            await writeFile(`${output}.${block}.${index}.${variant.id}.cpuprofile`, JSON.stringify(profiles.cpu));
          if (profiles.allocation) {
            result.sampledAllocationBytes = profiles.allocation.samples.reduce(
              (sum, sample) => sum + sample.size,
              0,
            );
            await writeFile(
              `${output}.${block}.${index}.${variant.id}.heapprofile`,
              JSON.stringify(profiles.allocation),
            );
          }
          await cdp?.detach();
          assert.deepEqual(errors, []);
          if (values['reload-probe']) {
            if (reloadSeconds === null) await page.reload();
            else {
              const reloadRoute = new URLSearchParams(route);
              reloadRoute.set('seconds', String(reloadSeconds));
              if (result.enduranceDurability) reloadRoute.set('durability', 'stress');
              await page.goto(`${origin}/${variant.id}/scalability.html?${reloadRoute}`);
            }
            await page.waitForFunction(() => window.pathOfBydloScalability?.result, null,
              { timeout: (reloadSeconds ?? seconds) * 1000 + 180_000 });
            const reloaded = await page.evaluate(() => window.pathOfBydloScalability.result);
            assert.deepEqual(reloaded.cleanup, result.cleanup);
            assert.equal(reloaded.dungeonHash, result.dungeonHash);
            assert.deepEqual(errors, []);
            const reloadReliable = reloaded.snapshotTransport?.reliableDelivery;
            if (reloadReliable) assert.equal(reloadReliable.applied, reloadReliable.received);
            result.reload = { cleanup: reloaded.cleanup, simulatedTicks: reloaded.simulatedTicks,
              navToFirstFrameMs: reloaded.navToFirstFrameMs, elapsedMs: reloaded.elapsedMs,
              skippedTicks: reloaded.skippedTicks, reliableDelivery: reloadReliable ?? null, stageIv: reloaded.stageIv };
          }
          assert.equal(result.peakEnemies, result.config.enemies);
          const reliable = result.snapshotTransport?.reliableDelivery;
          if (reliable) assert.equal(reliable.applied, reliable.received, 'All accepted transport events must be applied');
          const dungeonHash = dungeonHashes.get(index);
          if (dungeonHash === undefined) dungeonHashes.set(index, result.dungeonHash);
          else assert.equal(result.dungeonHash, dungeonHash, 'Paired trials must have the same gameplay identity');
          if (values['stage-iii-dist']) {
            for (const key of ['enemies', 'props', 'resolution', 'animation', 'visible', 'terrain',
              'effects', 'seconds', 'budgetHz', 'rigs', 'clock', 'characterShadows', 'durability']) {
              const reference = results.find(trial => trial.case === index);
              if (reference) assert.equal(result.config[key], reference.config[key], key);
            }
          }
          assert.deepEqual(result.size, [Math.round((resolution * 16) / 9), resolution]);
          assert.deepEqual(result.cleanup, { meshes: 0, materials: 0, liveInstances: 0 });
          assert.ok(result.frame.samples > 0 && result.simulatedTicks > 0);
          if (result.enduranceDurability) {
            assert.equal(result.outcome, null, 'Combat ended early during the endurance workload');
            assert.ok(result.elapsedMs >= seconds * 1000, 'Endurance workload ended before its time window');
          }
          const videoFile = videoDir
            ? resolve(videoDir, `${variant.id}-case-${index + 1}-block-${block + 1}.webm`)
            : null;
          if (recording && videoFile) {
            await page.evaluate(
              ({ variant, result }) => {
                const label = document.querySelector('output');
                const stage = { baseline: 'Stage II', candidate: 'Stage III', 'stage-i': 'Stage I' }[variant];
                const inputMs = result.inputToRenderSubmission.p95;
                label.value = `${stage} · ${result.config.enemies} mobs · first frame ${result.navToFirstFrameMs.toFixed(0)} ms · frame p95 ${result.frame.p95.toFixed(1)} ms · ${result.simulatedTicks} ticks, ${result.skippedTicks} skipped${inputMs === null ? '' : ` · input p95 ${inputMs.toFixed(0)} ms`}`;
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
            ...(presentationFps && { presentationFps }),
            ...(profileWindow && { profileWindowMs: profiles.durationMs }),
            ...result,
            heapAtStart,
            heapAfterDispose,
            ...(heapProbe && { retainedHeap }),
            ...(videoFile && { videoFile }),
          });
          await writeFile(
            output,
            JSON.stringify(
              {
                environment,
                variants: variants.map(({ id, manifest }) => ({ id, manifest })),
                results,
                ...(fixedInput && { fixedInput: { count: fixedCount, leadTicks: fixedInputLeadTicks,
                  pairs: fixedInputPairs(results) } }),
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
          clearInterval(progress);
          clearInterval(heapTimer);
          clearTimeout(profileTimer);
          await page.close();
        }
      }
    }
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
