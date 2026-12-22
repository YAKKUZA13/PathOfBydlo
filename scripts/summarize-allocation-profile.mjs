import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { SourceMapConsumer } from 'source-map-js';

const [dist, ...args] = process.argv.slice(2);
const output = args.find(arg => arg.startsWith('--output='))?.slice(9);
const profiles = args.filter(arg => !arg.startsWith('--output='));
const maps = new Map();
const frameLocations = new Map();
const legacySites = new Map([
  ['toString 90:36554 scalability-BKYBEFR0.js', 'toString @babylonjs/core/Materials/materialDefines.js:211:5'],
  ['advance 56:40654 scalability-BKYBEFR0.js', 'advance @voxkera/voxel-core/dist/character-animator.js:76:5'],
  ['i.onmessage 104:302716 scalability-BKYBEFR0.js', 'i.onmessage apps/web/src/local-simulation.ts:26:3'],
]);
function location(frame) {
  const { url, lineNumber, columnNumber, functionName } = frame;
  const generated = `${functionName || '(anonymous)'} ${lineNumber + 1}:${columnNumber + 1}`;
  if (!url.startsWith('http') || lineNumber < 0) return generated;
  const path = new URL(url).pathname.split('/').slice(2).join('/');
  const legacy = legacySites.get(`${generated} ${basename(path)}`);
  if (legacy) return legacy;
  const index = `${path}:${generated}`;
  if (frameLocations.has(index)) return frameLocations.get(index);
  if (!maps.has(path)) {
    const map = resolve(dist, `${path}.map`);
    const bytes = existsSync(map) ? readFileSync(map)
      : existsSync(`${map}.gz`) ? gunzipSync(readFileSync(`${map}.gz`)) : null;
    maps.set(path, bytes ? new SourceMapConsumer(JSON.parse(bytes)) : null);
  }
  const original = maps.get(path)?.originalPositionFor({ line: lineNumber + 1, column: columnNumber });
  const site = original?.source ? `${original.name ?? functionName} ${original.source}:${original.line}:${original.column + 1}`
    : `${generated} ${path}`;
  frameLocations.set(index, site);
  return site;
}

const result = {};
for (const file of profiles) {
  const bytes = readFileSync(file);
  const profile = JSON.parse(file.endsWith('.gz') ? gunzipSync(bytes) : bytes);
  const paths = new Map();
  function visit(node, path) {
    const frames = [...path, location(node.callFrame)];
    paths.set(node.id, frames);
    for (const child of node.children) visit(child, frames);
  }
  visit(profile.head, []);
  const rows = new Map();
  const routes = new Map();
  let total = 0;
  const add = (counter, key, size) => counter.set(key, (counter.get(key) ?? 0) + size);
  for (const { nodeId, size } of profile.samples) {
    const path = paths.get(nodeId);
    total += size;
    add(rows, path.at(-1), size);
    for (const [label, pattern] of [
      ['shaderDefineSerialization', /(?:materialDefines|shader-defines-cache)\.js|shader-defines-cache\.ts/],
      ['coreAnimator', /character-animator\.(?:js|ts)/],
      ['presentationAnimator', /presentation\/animation\.ts/],
      ['receiver', /local-simulation\.ts/],
      ['compactDecoder', /snapshot-transport\.ts/],
    ]) {
      if (path.some(site => pattern.test(site))) add(routes, label, size);
    }
  }
  const key = basename(file).replace(/^.*?\.json\./, '').replace(/\.heapprofile(?:\.gz)?$/, '');
  result[key] = { file: basename(file), total, routes: Object.fromEntries(routes),
    top: [...rows].sort((a, b) => b[1] - a[1]).slice(0, 20) };
}
const formatted = JSON.stringify(result, null, 2) + '\n';
if (output) writeFileSync(output, formatted);
else process.stdout.write(formatted);
