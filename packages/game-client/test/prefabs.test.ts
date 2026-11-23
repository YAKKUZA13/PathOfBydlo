import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { PREFABS, makeBuildingRecipe } from '@arpg/game-content';
import { PrefabMeshCache } from '../src/presentation/prefabs';

describe('Voxkera prefab templates', () => {
  it('shares geometry and keeps older instances alive across a same-id revision', () => {
    const engine = new NullEngine(),
      scene = new Scene(engine),
      cache = new PrefabMeshCache();
    const counts = () => [
      scene.meshes.length,
      scene.geometries.length,
      scene.materials.length,
      scene.transformNodes.length,
    ];
    const baseline = counts();
    try {
      const prefab = PREFABS['crypt-pillar-01']!;
      const a = cache.createInstance(scene, prefab, { x: 2, y: 0, z: 3 }, 90)!;
      const b = cache.get(scene, prefab)!;
      expect(a.geometry).toBe(b.geometry);
      expect(a.material).toBe(b.material);
      expect(a.isEnabled()).toBe(true);
      expect(a.scaling.y).toBe(0.25);
      expect(a.position.asArray()).toEqual([2, 0, 3]);
      expect(a.rotation.y).toBe(Math.PI / 2);
      const changed = {
        ...prefab,
        buildingRecipe: makeBuildingRecipe('changed', [
          { id: 'wider', w: 2, h: 3, d: 2, x: 0, y: 0, z: 0, label: 'crypt-stone' },
        ]),
      };
      const revised = cache.get(scene, changed)!;
      expect(revised.geometry).not.toBe(a.geometry);
      expect(a.getTotalVertices()).toBeGreaterThan(0);
      cache.dispose();
      expect(a.getTotalVertices()).toBeGreaterThan(0);
      expect(revised.getTotalVertices()).toBeGreaterThan(0);
      a.dispose();
      b.dispose();
      revised.dispose();
      expect(counts()).toEqual(baseline);
    } finally {
      cache.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('isolates scenes, does not cache failed revisions, and closes on scene disposal', () => {
    const engine = new NullEngine(),
      first = new Scene(engine),
      second = new Scene(engine),
      cache = new PrefabMeshCache();
    try {
      const prefab = PREFABS['crypt-pillar-01']!;
      const a = cache.get(first, prefab)!,
        b = cache.get(second, prefab)!;
      expect(a.getScene()).toBe(first);
      expect(b.getScene()).toBe(second);
      expect(a.geometry).not.toBe(b.geometry);
      expect(() => cache.get(first, { ...prefab, buildingRecipe: { format_version: 99 } })).toThrow(
        /Failed to build prefab/,
      );
      const recovered = cache.get(first, prefab)!;
      expect(recovered.geometry).toBe(a.geometry);
      first.dispose();
      expect(a.isDisposed()).toBe(true);
      expect(recovered.isDisposed()).toBe(true);
      expect(b.getTotalVertices()).toBeGreaterThan(0);
      b.dispose();
      cache.dispose();
      expect(second.meshes).toHaveLength(0);
      expect(second.geometries).toHaveLength(0);
      expect(second.materials).toHaveLength(0);
    } finally {
      cache.dispose();
      first.dispose();
      second.dispose();
      engine.dispose();
    }
  });
});
