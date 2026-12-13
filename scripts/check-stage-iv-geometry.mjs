import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { readGeometryHeap } from './geometry-owners-heap.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(root, 'artifacts/stage-iv-r12');
const dist = resolve(root, 'apps/web/dist-scalability');
const heapProbe = process.argv.includes('--heap');
const skipRecovery = process.argv.includes('--skip-recovery');
const afterTick = Number(process.argv.find(arg => arg.startsWith('--after-tick='))?.split('=')[1] ?? 0);
assert.ok(Number.isInteger(afterTick) && afterTick >= 0 && afterTick <= 540, 'Expected a target tick in the 10 s S3 window');
const contentTypes = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  try {
    const file = resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(dist + sep) || !(await stat(file)).isFile()) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  const url = new URL(`http://127.0.0.1:${server.address().port}/scalability.html`);
  const settings = { enemies: '1000', props: '10000', resolution: '1440', animation: 'partial',
    visible: '25', terrain: 'mass', seconds: '10', clock: 'worker', snapshotTransport: 'transfer',
    bounds: 'affine', geometryAudit: 'on', stageIvAudit: 'on' };
  for (const [key, value] of Object.entries(settings)) url.searchParams.set(key, value);
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined,
    args: process.platform === 'win32' ? ['--use-angle=d3d11'] : [] });
  const results = {};
  const recoveryFailures = [];
  for (const mode of ['numbers', 'typed']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1 });
    const errors = [];
    const recoveryMessages = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (/context.+(?:lost|restored|restoration)|lose_context/i.test(message.text())) recoveryMessages.push(message.text());
    });
    try {
      url.searchParams.set('architectureGeometry', mode);
      await page.goto(url.href);
      await page.waitForFunction(tick => window.pathOfBydloScalability?.ready &&
        window.pathOfBydloScalability.workerTick >= tick, afterTick, { timeout: 45_000 });
      const result = await page.evaluate(() => window.pathOfBydloScalability.geometryR12.hold());
      const cdp = await page.context().newCDPSession(page);
      const heap = heapProbe ? await takeGeometrySnapshot(cdp) : null;
      const proof = await page.evaluate(() => window.pathOfBydloScalability.geometryR12.proof());
      const edit = await page.evaluate(() => window.pathOfBydloScalability.geometryR12.edit());
      let restored = null, after = null;
      if (!skipRecovery) try {
        restored = await page.evaluate(() => Promise.race([
          window.pathOfBydloScalability.geometryR12.recover(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('WebGL recovery timeout')), 10_000)),
        ]));
        if (restored.supported) {
          assert.equal(restored.contextLost, false);
          assert.ok(restored.drawAfter > restored.drawBefore);
          assert.ok(restored.drawCalls > 0, 'No Babylon draws followed WebGL context restore');
          after = await page.evaluate(() => window.pathOfBydloScalability.geometryR12.proof());
          assert.deepEqual({ ...after, glErrorsBeforeGpuSample: [] }, { ...proof, glErrorsBeforeGpuSample: [] });
        } else recoveryFailures.push({ mode, message: 'WEBGL_lose_context is unavailable' });
      } catch (error) { recoveryFailures.push({ mode, message: String(error) }); }
      const unloaded = await page.evaluate(() => window.pathOfBydloScalability.geometryR12.dispose());
      let heapAfterUnload = null;
      if (heapProbe) {
        await cdp.send('HeapProfiler.collectGarbage');
        heapAfterUnload = await cdp.send('Runtime.getHeapUsage');
      }
      await cdp.detach();
      assert.deepEqual({ ...unloaded, gl: null }, { meshes: 0, geometries: 0, materials: 0, gl: null });
      assert.equal(edit.groups.terrainEdits.geometryCount, result.groups.terrainEdits.geometryCount);
      assert.equal(edit.retiredPatches, result.groups.terrainEdits.geometryCount);
      assert.deepEqual(errors, []);
      results[mode] = { live: result, heap, proof, edit, restored, after, unloaded, heapAfterUnload, recoveryMessages };
    } finally { await page.close(); }
  }
  assert.deepEqual({ ...results.typed.proof, glErrorsBeforeGpuSample: [] }, { ...results.numbers.proof, glErrorsBeforeGpuSample: [] });
  for (const group of ['architecturePaving', 'architectureWalls', 'architectureOther']) {
    const a = results.numbers.live.groups[group], b = results.typed.live.groups[group];
    assert.equal(b.geometryCount, a.geometryCount);
    assert.equal(b.logicalWebGLBytes, a.logicalWebGLBytes);
    assert.ok(b.cpuNumberElements < a.cpuNumberElements);
    if (heapProbe) {
      const selectedCapacity = row => row.numberHeadersBytes + row.numberElementsBytes + row.arrayBufferBackingBytes;
      const control = results.numbers.heap.owners[group], candidate = results.typed.heap.owners[group];
      assert.deepEqual(control.missing, []);
      assert.deepEqual(candidate.missing, []);
      assert.ok(selectedCapacity(candidate) <= .75 * selectedCapacity(control), group + ' retained capacity gate');
    }
  }
  const manifest = JSON.parse(await readFile(resolve(dist, 'bench-manifest.json'), 'utf8'));
  await mkdir(dirname(resolve(out, 'geometry-owners.json')), { recursive: true });
  const filename = heapProbe ? 'geometry-owners-heap.json' : 'geometry-owners.json';
  await writeFile(resolve(out, filename), JSON.stringify({ browser: browser.version(), settings, afterTick, manifest,
    results, recoveryFailures }, null, 2));
  assert.deepEqual(recoveryFailures, [], 'Babylon WebGL recovery guard');
  console.log(`R12 S3 Babylon owner check with exact upload bytes, CPU pick, terrain edit and unload: ${filename}`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}

async function takeGeometrySnapshot(cdp) {
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  const process = await cdp.send('Runtime.getHeapUsage');
  const chunks = [];
  cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => chunks.push(chunk));
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, exposeInternals: true, captureNumericValue: false });
  const text = chunks.join('');
  const sha256 = createHash('sha256').update(text).digest('hex');
  return { process, snapshotBytes: Buffer.byteLength(text), sha256, owners: readGeometryHeap(JSON.parse(text)) };
}
