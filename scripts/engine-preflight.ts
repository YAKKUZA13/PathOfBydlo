import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { compileCharacterAsset, blendCharacterPoses } from '@voxkera/voxel-core';
import { createCharacterAssetTemplate, createVoxelMeshTemplate } from '@voxkera/voxel-babylon';
import { sweepCircleAabb, DynamicNavigationGrid } from '@voxkera/engine-terrain';

const root = process.cwd(),
  require = createRequire(import.meta.url);
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, 'vendor/voxkera/manifest.json'), 'utf8'),
);
for (const entry of manifest.packages) {
  const installed = path.join(root, 'node_modules', entry.name);
  assert.ok(
    !fs.lstatSync(installed).isSymbolicLink(),
    `${entry.name} must be installed from a tarball`,
  );
  const resolved = fs.realpathSync(require.resolve(entry.name));
  assert.ok(resolved.startsWith(fs.realpathSync(installed) + path.sep));
  assert.equal(
    createHash('sha256')
      .update(fs.readFileSync(path.join(root, 'vendor/voxkera', entry.filename)))
      .digest('hex'),
    entry.sha256,
  );
}
const recipe = JSON.parse(fs.readFileSync('assets/characters/witch.json', 'utf8'));
assert.ok(compileCharacterAsset(recipe).ok);
assert.equal(typeof createCharacterAssetTemplate, 'function');
assert.equal(typeof createVoxelMeshTemplate, 'function');
assert.deepEqual(blendCharacterPoses([], []), []);
assert.equal(
  sweepCircleAabb({ x: 0, z: 0 }, { x: 10, z: 0 }, 0.5, { minX: 5, maxX: 6, minZ: -1, maxZ: 1 })
    ?.time,
  0.45,
);
const grid = new DynamicNavigationGrid(2, 2);
grid.setBlockedCells('a', [0]);
grid.setBlockedCells('b', [0]);
grid.removeOwner('a');
assert.equal(grid.isBlocked(0, 0), true);
console.log(
  `PASS engine preflight: ${manifest.packages.length} integrity-checked tarballs, public character/template/pose/geometry APIs`,
);
