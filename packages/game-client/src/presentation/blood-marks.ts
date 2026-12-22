import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Material } from '@babylonjs/core/Materials/material.js';

/** One camera-facing strip per marked actor. Empty sockets stay visible. */
export class BloodMarks {
  private readonly root: Mesh;
  private readonly pips: Mesh[] = [];
  constructor(
    scene: Scene,
    backing: Material,
    private readonly empty: Material,
    private readonly filled: Material,
  ) {
    this.root = MeshBuilder.CreatePlane('blood-mark-track', { width: 1.06, height: 0.38 }, scene);
    this.root.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.root.material = backing;
    this.root.isPickable = false;
    for (let i = 0; i < 3; i++) {
      const pip = MeshBuilder.CreatePlane('blood-mark-' + i, { size: 0.2 }, scene);
      pip.parent = this.root;
      pip.isPickable = false;
      pip.rotation.z = Math.PI / 4;
      pip.position.set((i - 1) * 0.33, 0, -0.015);
      this.pips.push(pip);
    }
  }
  update(stacks: number, x: number, y: number, z: number, scale: number) {
    this.root.position.set(x, y, z);
    this.root.scaling.setAll(scale);
    for (const [i, pip] of this.pips.entries()) {
      pip.material = i < stacks ? this.filled : this.empty;
      pip.scaling.setAll(i < stacks ? 1 : 0.48);
    }
  }
  dispose() {
    this.root.dispose();
  }
}
