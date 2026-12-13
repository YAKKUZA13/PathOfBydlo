import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Scene } from '@babylonjs/core/scene.js';
import { expect, it } from 'vitest';
import { createPavingResidency, type PavingTile } from '../../packages/game-client/src/presentation/paving-residency';

function fixture(maxPages: number) {
  const engine = new NullEngine(), scene = new Scene(engine);
  const camera = new ArcRotateCamera('test', -Math.PI / 2, Math.PI * .24, 24, Vector3.Zero(), scene);
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.orthoLeft = -2; camera.orthoRight = 2;
  camera.orthoTop = 2; camera.orthoBottom = -2;
  const physical = new Map<string, { enabled: boolean; disposed: boolean }>();
  const sources: PavingTile[] = [0, 1, 4, 8].map(column => ({
    key: String(column), column, row: 0,
    prepare() {
      return { cpuBytes: 10, gpuBytes: 16, stagingBytes: 46, publish() {
        expect(physical.get(String(column))?.disposed ?? true).toBe(true);
        const owner = { enabled: true, disposed: false };
        physical.set(String(column), owner);
        return { setEnabled(enabled: boolean) { owner.enabled = enabled; },
          dispose() { owner.disposed = true; owner.enabled = false; } } as unknown as Mesh;
      } };
    },
  }));
  const policy = createPavingResidency(sources, 0, { maxPages, maxBytes: maxPages * 26 });
  return {
    policy, physical, look(x: number) {
      camera.target.set(x, 0, 5);
      policy.update(camera, camera.target);
    },
    close() { policy.close(); scene.dispose(); engine.dispose(); },
  };
}

it('retains needed leases, reuses a warmed page, and rebuilds only after eviction', () => {
  const lab = fixture(2);
  try {
    lab.look(0);
    expect(lab.physical.get('0')).toEqual({ enabled: true, disposed: false });
    expect(lab.physical.get('1')).toEqual({ enabled: false, disposed: false });
    lab.look(21);
    expect(lab.policy.stats().prefetchHits).toBe(1);
    lab.look(45);
    lab.look(85);
    expect(lab.physical.get('0')?.disposed).toBe(true);
    lab.look(0);
    expect(lab.physical.get('0')).toEqual({ enabled: true, disposed: false });
    expect(lab.policy.stats()).toMatchObject({ residentPages: 2, visiblePages: 1, fallbackLoads: 0 });
  } finally { lab.close(); }
  expect(lab.policy.stats()).toMatchObject({ residentPages: 0, gpuBytes: 0, cpuBytes: 0, closed: true });
  expect([...lab.physical.values()].every(row => row.disposed)).toBe(true);
});

it('preserves both visible pages when the viewport exceeds quota and releases surplus on return', () => {
  const lab = fixture(1);
  try {
    lab.look(10);
    expect(lab.physical.get('0')?.enabled).toBe(true);
    expect(lab.physical.get('1')?.enabled).toBe(true);
    expect(lab.policy.stats()).toMatchObject({ visiblePages: 2, residentPages: 2, fallbackLoads: 1, prefetchBuilds: 0 });
    lab.look(0);
    expect(lab.policy.stats()).toMatchObject({ visiblePages: 1, residentPages: 1 });
    expect(lab.physical.get('1')?.disposed).toBe(true);
  } finally { lab.close(); }
});
