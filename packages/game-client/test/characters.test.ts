import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { CharacterLibrary } from '../src/presentation/characters';

describe('ARPG public character API integration', () => {
  it('grounds real assets, isolates hit tint and retains live actors across content replacement', () => {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    const counts = () => [
      scene.meshes.length,
      scene.geometries.length,
      scene.materials.length,
      scene.multiMaterials.length,
      scene.transformNodes.length,
    ];
    const baseline = counts();
    const library = new CharacterLibrary(scene);
    try {
      const recipe = JSON.parse(readFileSync('assets/characters/witch.json', 'utf8'));
      const template = library.load('witch', recipe);
      expect(template.liveInstances).toBe(0);
      expect(template.template.metadata.localBounds.min[1]).toBeCloseTo(0);
      expect(template.template.metadata.size[1]).toBeCloseTo(1.85);
      const a = template.instantiate(),
        b = template.instantiate();
      expect(a.root.scaling.y).toBe(1);
      a.setMaterialOverrides({ all: { tint: [1, 0.55, 0.55] } });
      const am = a.root.getChildMeshes()[0]!.material,
        bm = b.root.getChildMeshes()[0]!.material;
      expect(am).not.toBe(bm);
      a.clearMaterialOverrides();
      expect(a.root.getChildMeshes()[0]!.material).toBe(bm);
      expect(library.load('witch', recipe)).toBe(template);
      const changed = structuredClone(recipe);
      changed.palette[0].color = [0.4, 0.2, 0.1];
      expect(library.load('witch', changed)).not.toBe(template);
      expect(library.liveInstancesTotal()).toBe(2);
      expect(a.root.isDisposed()).toBe(false);
      expect(() => template.instantiate()).toThrow();
      library.dispose();
      expect(library.liveInstancesTotal()).toBe(2);
      a.dispose();
      b.dispose();
      expect(library.liveInstancesTotal()).toBe(0);
      expect(counts()).toEqual(baseline);
      expect(() => library.load('witch', recipe)).toThrow();
    } finally {
      library.dispose();
      scene.dispose();
      engine.dispose();
    }
  });
});
