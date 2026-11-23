#!/usr/bin/env node
/**
 * Dependency boundary gate (SPEC В§8.1, COMBAT_SYSTEM В§15.1):
 * simulation/domain never import renderers, React or DOM. The domain geometry
 * adapter alone may import renderer-independent @voxkera/engine-terrain.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const failures = [];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const engineFree = [
  'packages/game-domain/src',
  'packages/game-simulation/src',
  'packages/game-content/src',
  'packages/game-dungeon/src',
  'packages/game-editor/src',
  'packages/game-protocol/src',
  'apps/server/src',
];

const noDom = ['packages/game-domain/src', 'packages/game-simulation/src'];

const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '');

const domPattern = /\b(document\.|window\.|localStorage|navigator\.)/;
const randomPattern = /Math\.random\s*\(/;
const towerPattern = /from\s+['"][^'"]*(Tower|\.\.\/\.\.\/\.\.\/Voxkera)[^'"]*['"]/;

for (const dir of engineFree) {
  for (const file of walk(join(root, dir))) {
    const source = stripComments(readFileSync(file, 'utf8'));
    const rel = relative(root, file);
    const imports = [...source.matchAll(/(?:from\s*|import\s*\(|import\s*)['"]([^'"]+)['"]/g)].map(
      (match) => match[1],
    );
    for (const dependency of imports) {
      const geometryAdapter = relative(root, file)
        .replaceAll('\\', '/')
        .startsWith('packages/game-domain/src/geometry/');
      const allowedGeometry = geometryAdapter && dependency === '@voxkera/engine-terrain';
      if (
        !allowedGeometry &&
        /^(?:@babylonjs\/|@voxkera\/|react(?:-dom)?(?:\/|$))/.test(dependency)
      )
        failures.push(`${rel}: forbidden renderer/engine/UI dependency ${dependency}`);
    }
    if (towerPattern.test(source)) failures.push(`${rel}: imports Tower or Voxkera sources`);
  }
}

for (const dir of noDom) {
  for (const file of walk(join(root, dir))) {
    const source = stripComments(readFileSync(file, 'utf8'));
    const rel = relative(root, file);
    if (domPattern.test(source))
      failures.push(`${rel}: references DOM globals inside the deterministic boundary`);
    if (randomPattern.test(source))
      failures.push(`${rel}: Math.random is forbidden in deterministic gameplay code`);
  }
}

// Server must never import Babylon/Voxkera either.
for (const file of walk(join(root, 'apps/server/src'))) {
  const source = stripComments(readFileSync(file, 'utf8'));
  const rel = relative(root, file);
  if (/from\s+['"](@babylonjs\/|@voxkera\/|react)/.test(source)) {
    failures.push(`${rel}: server imports a renderer package`);
  }
}

if (failures.length > 0) {
  console.error('Boundary check failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(
  'Boundary check passed: deterministic packages are renderer/DOM/React-free; only domain geometry may import pure engine-terrain.',
);
