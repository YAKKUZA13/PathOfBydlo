import type { Scene } from '@babylonjs/core/scene.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Observer } from '@babylonjs/core/Misc/observable.js';
import { compile, compileErrorMessage, loadRecipe } from '@voxkera/engine-recipe';
import { assembleRecipe, VoxelStampRegistry, type RGB } from '@voxkera/voxel-core';
import { createVoxelMeshTemplate, type VoxelMeshTemplate } from '@voxkera/voxel-babylon';
import type { PrefabDefinitionV1 } from '@arpg/game-domain';

/** One authored prefab voxel is 0.25 world units (documented conversion). */
export const PREFAB_VOXEL_WORLD = 0.25;

const LABEL_COLORS: Record<string, RGB> = {
  'crypt-stone': [0.32, 0.29, 0.34],
  'crypt-trim': [0.56, 0.45, 0.31],
  'crypt-wood': [0.28, 0.21, 0.15],
  'crypt-ember': [0.85, 0.4, 0.12],
  stone: [0.32, 0.29, 0.34],
  wood: [0.28, 0.21, 0.15],
  moss: [0.22, 0.32, 0.2],
  bone: [0.58, 0.54, 0.46],
};

const registry = new VoxelStampRegistry({
  resolveMaterial: (label) => (label ? LABEL_COLORS[label] : undefined),
});

export interface PrefabMesh {
  readonly mesh: Mesh;
  readonly prefabId: string;
}

/**
 * Prefab visuals come from the existing Building RecipeV3 contract:
 * loadRecipe в†’ compile (shared registry) в†’ assembleRecipe в†’ greedy mesh.
 * Gameplay colliders stay in the dungeon manifest, not in the mesh.
 */
export class PrefabMeshCache {
  private readonly scenes = new Map<
    Scene,
    {
      templates: Map<string, { content: string; template: VoxelMeshTemplate }>;
      observer: Observer<Scene> | null;
    }
  >();

  private dropScene(scene: Scene): void {
    const entry = this.scenes.get(scene);
    if (!entry) return;
    scene.onDisposeObservable.remove(entry.observer);
    for (const { template } of entry.templates.values()) template.dispose();
    this.scenes.delete(scene);
  }

  get(scene: Scene, prefab: PrefabDefinitionV1): Mesh | null {
    if (scene.isDisposed) throw new Error('Cannot instantiate a prefab in a disposed scene');
    // Content identity matters: editor revisions may reuse a prefab id.
    const content = JSON.stringify(prefab.buildingRecipe);
    let sceneEntry = this.scenes.get(scene);
    const cached = sceneEntry?.templates.get(prefab.id);
    if (cached?.content === content) {
      const mesh = cached.template.instantiate({
        name: `prefab:${prefab.id}:clone`,
        scale: PREFAB_VOXEL_WORLD,
      }).mesh;
      mesh.receiveShadows = true;
      return mesh;
    }
    try {
      const recipe = loadRecipe(content);
      const compiled = compile(recipe, registry);
      if (!compiled.ok)
        throw new Error(compiled.errors.map((e) => compileErrorMessage(e)).join('; '));
      const voxels = assembleRecipe(compiled.recipe.parts, registry);
      if (!voxels.length) {
        cached?.template.dispose();
        sceneEntry?.templates.delete(prefab.id);
        return null;
      }
      const template = createVoxelMeshTemplate(scene, voxels, {
        name: `prefab:${prefab.id}`,
        normalize: false,
        matte: true,
        flat: false,
      });
      let mesh: Mesh;
      try {
        mesh = template.instantiate({
          name: `prefab:${prefab.id}:clone`,
          scale: PREFAB_VOXEL_WORLD,
        }).mesh;
      } catch (error) {
        template.dispose();
        throw error;
      }
      if (!sceneEntry) {
        sceneEntry = {
          templates: new Map(),
          observer: scene.onDisposeObservable.addOnce(() => this.dropScene(scene)),
        };
        this.scenes.set(scene, sceneEntry);
      }
      sceneEntry.templates.set(prefab.id, { content, template });
      cached?.template.dispose(); // Older live meshes keep their own template lease.
      mesh.receiveShadows = true;
      return mesh;
    } catch (error) {
      // Failed revisions are not cached; a corrected input can be retried.
      throw new Error(`Failed to build prefab '${prefab.id}'`, { cause: error });
    }
  }

  createInstance(
    scene: Scene,
    prefab: PrefabDefinitionV1,
    position: { x: number; y: number; z: number },
    rotationY: number,
  ): Mesh | null {
    const mesh = this.get(scene, prefab);
    if (!mesh) return null;
    mesh.position.set(position.x, position.y, position.z);
    mesh.rotation.y = (rotationY * Math.PI) / 180;
    mesh.setEnabled(true);
    return mesh;
  }

  dispose(): void {
    for (const scene of this.scenes.keys()) this.dropScene(scene);
  }
}
