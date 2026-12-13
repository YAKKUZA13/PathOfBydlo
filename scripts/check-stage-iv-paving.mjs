import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  output: { type: 'string' },
  channel: { type: 'string', default: process.platform === 'win32' ? 'msedge' : undefined },
  screenshots: { type: 'boolean' },
  'transition-blocks': { type: 'string' },
} });
const transitionBlocks = values['transition-blocks'] === undefined ? 0 : Number(values['transition-blocks']);
assert.ok(values['transition-blocks'] === undefined ||
  (Number.isSafeInteger(transitionBlocks) && transitionBlocks >= 3 && transitionBlocks <= 5));
assert.ok(!transitionBlocks || !values.screenshots, 'Capture screenshots separately from transition timing');
const outputName = transitionBlocks ? 'paving-transitions.json' : 'paving.json';
const out = resolve(root, values.output ?? `artifacts/stage-iv-r13/${outputName}`), dist = resolve(root, 'apps/web/dist-scalability');
const contentTypes = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  try {
    const file = resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(dist + sep) || !(await stat(file)).isFile()) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await mkdir(dirname(out), { recursive: true });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const setup = { enemies: '1000', props: '10000', resolution: '1440', animation: 'partial',
  visible: '25', terrain: 'mass', seconds: '30', durability: 'stress', clock: 'worker',
  snapshotTransport: 'transfer', bounds: 'affine', architectureGeometry: 'typed', pavingProbe: 'on' };
const route = [
  [-18, 0, 8], [-12, 4, 5], [-2, 4, 5], [8, 4, 5],
  [88, 24, 1], [135, -24, 4], [-18, 0, 1],
];
const transitionRoute = [
  [-18, 0, 8, 'start'], [-12, 4, 5, 'near-crossing'], [-18, 0, 2, 'warm-return'],
  [-2, 4, 5, 'near-shift'], [8, 4, 5, 'near-shift'],
  [88, 24, 1, 'cold-teleport'], [135, -24, 4, 'far-shift'], [-18, 0, 1, 'evicted-return'],
];
async function runViewRoute(browser, { variant, mode, copies = '1', limit = '40', points, proof }) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    const url = new URL(`http://127.0.0.1:${server.address().port}/scalability.html`);
    url.search = new URLSearchParams({ ...setup, pavingResidency: mode, pavingCopies: copies, pavingPageCap: limit });
    await page.goto(url.href);
    await page.waitForFunction(() => window.pathOfBydloScalability?.ready, null, { timeout: 45_000 });
    const initial = await page.evaluate(() => window.pathOfBydloScalability.pavingR13.hold());
    const captures = [];
    for (const [x, z, frames, phase] of points) {
      const sample = await page.evaluate(([x, z, frames, proof]) =>
        window.pathOfBydloScalability.pavingR13.capture(x, z, frames, proof), [x, z, frames, proof]);
      captures.push({ ...sample, ...(phase && { phase }) });
    }
    if (values.screenshots && (variant === 'eager' || variant === 'paged'))
      await page.screenshot({ path: resolve(dirname(out), `paving-${variant}.png`) });
    let recovered = null;
    if (proof && variant === 'paged') {
      const status = await page.evaluate(() => Promise.race([
        window.pathOfBydloScalability.pavingR13.recover(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('WebGL recovery timeout')), 10_000)),
      ]));
      if (status.supported) {
        assert.equal(status.contextLost, false);
        assert.ok(status.drawAfter > status.drawBefore);
        const sample = await page.evaluate(([x, z]) => window.pathOfBydloScalability.pavingR13.capture(x, z, 1), points.at(-1));
        assert.deepEqual(sample.visible, captures.at(-1).visible);
        assert.deepEqual(sample.gpuSample, captures.at(-1).gpuSample);
        assert.equal(sample.authority, captures.at(-1).authority);
        recovered = { status, sample };
      } else recovered = { status };
    }
    const unloaded = await page.evaluate(() => window.pathOfBydloScalability.pavingR13.dispose());
    assert.deepEqual(errors, []);
    assert.deepEqual({ ...unloaded, counters: null }, { meshes: 0, geometries: 0, materials: 0, counters: null });
    if (unloaded.counters) assert.ok(unloaded.counters.closed && !unloaded.counters.cpuBytes && !unloaded.counters.gpuBytes);
    assert.ok(captures.every(sample => sample.authority && sample.authority === captures[0].authority));
    return { initial, captures, recovered, unloaded };
  } finally { await page.close(); }
}

async function timeTransitions(browser, metadata) {
  const trials = [];
  for (let block = 0; block < transitionBlocks; block++) {
    for (const mode of block % 2 ? ['paged', 'eager'] : ['eager', 'paged']) {
      const trial = await runViewRoute(browser, { variant: mode, mode, points: transitionRoute, proof: false });
      trials.push({ block, mode, ...trial });
      await writeFile(out, JSON.stringify({ ...metadata, transitionRoute, trials }, null, 2));
    }
  }
  const paired = Object.fromEntries(['near-crossing', 'warm-return', 'cold-teleport', 'evicted-return'].map(phase => {
    const blocks = Array.from({ length: transitionBlocks }, (_, block) => {
      const a = trials.find(row => row.mode === 'eager' && row.block === block);
      const b = trials.find(row => row.mode === 'paged' && row.block === block);
      assert.deepEqual(a.initial, b.initial);
      const control = a.captures.find(sample => sample.phase === phase);
      const candidate = b.captures.find(sample => sample.phase === phase);
      return { block, baselineMs: control.firstSubmitMs, candidateMs: candidate.firstSubmitMs,
        deltaMs: candidate.firstSubmitMs - control.firstSubmitMs,
        deltaPercent: control.firstSubmitMs > 0 ? (candidate.firstSubmitMs / control.firstSubmitMs - 1) * 100 : null,
        coldBuilds: candidate.submitted.coldBuilds - candidate.before.coldBuilds,
        prefetchHits: candidate.submitted.prefetchHits - candidate.before.prefetchHits };
    });
    return [phase, blocks];
  }));
  await writeFile(out, JSON.stringify({ ...metadata, transitionRoute, trials, paired }, null, 2));
  console.log(`R13 paired CPU first-submit transitions, no GPU readback or forced loss: ${out}`);
}

async function verifyResidency(browser, metadata) {
  const results = {};
  for (const [variant, mode, copies, limit] of [
    ['eager', 'eager', '1', '40'], ['paged', 'paged', '1', '40'],
    ['expanded', 'paged', '10', '40'], ['quotaFallback', 'paged', '1', '1'],
  ]) {
    results[variant] = await runViewRoute(browser, { variant, mode, copies, limit, points: route, proof: true });
  }
  const evidence = { ...metadata, ok: false, route, results };
  await writeFile(out, JSON.stringify(evidence, null, 2));
  const eager = results.eager.captures, paged = results.paged.captures, expanded = results.expanded.captures;
  for (const id of ['paged', 'expanded', 'quotaFallback']) {
    assert.deepEqual(results[id].initial, results.eager.initial);
    for (const [index, control] of eager.entries()) {
      assert.ok(control.visible.length > 0, `Paving not in the reference view ${index}`);
      assert.deepEqual(results[id].captures[index].visible, control.visible, `${id} visible geometry parity at ${index}`);
      assert.deepEqual(results[id].captures[index].gpuSample, control.gpuSample, `${id} uploaded geometry parity at ${index}`);
      assert.deepEqual(control.gpuSample, { name: control.visible[0].name, hashes: control.visible[0].hashes });
    }
  }
  const last = paged.at(-1).counters, large = expanded.at(-1).counters;
  assert.ok(last.prefetchHits > 0, 'Expected a prefetched camera crossing');
  assert.ok(last.evictions > 0 && last.coldBuilds > paged[0].counters.coldBuilds, 'Expected eviction and a cold crossing');
  assert.equal(last.fallbackLoads, 0, 'Normal view should fit the bounded cache');
  assert.ok(results.quotaFallback.captures[0].counters.fallbackLoads > 0);
  assert.equal(large.totalPages, last.totalPages * 10);
  assert.ok(large.peakBytes <= last.peakBytes * 1.25);
  const first = eager[0], candidate = paged[0];
  assert.ok(candidate.logicalGpuBytes <= first.logicalGpuBytes * .7, 'Expected at least 30% less resident GPU upload storage');
  assert.ok(candidate.numberElements * 8 + candidate.backingBytes <= .7 * (first.numberElements * 8 + first.backingBytes),
    'Expected at least 30% less resident CPU modeled payload');
  await writeFile(out, JSON.stringify({ ...evidence, ok: true }, null, 2));
  console.log(`R13 real WebGL paging: visible parity, prefetched and cold crossings, quota fallback, 10x descriptors and unload: ${out}`);
}

let browser;
try {
  browser = await chromium.launch({ channel: values.channel,
    args: process.platform === 'win32' ? ['--use-angle=d3d11'] : [] });
  const manifest = JSON.parse(await readFile(resolve(dist, 'bench-manifest.json'), 'utf8'));
  const metadata = { browser: browser.version(), setup, manifest };
  if (transitionBlocks) await timeTransitions(browser, metadata);
  else await verifyResidency(browser, metadata);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
