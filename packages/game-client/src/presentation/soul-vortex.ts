import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';

const count = 136;
const cube = VertexData.CreateBox({ size: 1 });
const vertices = cube.positions!;

// One dynamic vertex buffer for the helix, the hollow sphere and its orbiting sparks.
export class SoulVortex {
  private mesh: Mesh;
  private points = new Float32Array(count * vertices.length);
  constructor(scene: Scene) {
    const mesh = (this.mesh = new Mesh('witch:souls', scene));
    const mat = new StandardMaterial('witch:soul-fire', scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mesh.material = mat;
    mesh.isPickable = false;
    const palette = ['#ff2258', '#d52aac', '#8231cc', '#ff68c6', '#610d80', '#ff3643'].map((s) =>
      Color3.FromHexString(s),
    );
    const colors: number[] = [],
      indices: number[] = [];
    for (let i = 0; i < count; i++) {
      const color = i === 0 ? Color3.FromHexString('#ff936d') : palette[i % palette.length]!;
      for (let j = 0; j < vertices.length; j += 3) colors.push(color.r, color.g, color.b, 1);
      for (const index of cube.indices!) indices.push(index + (i * vertices.length) / 3);
    }
    mesh.setVerticesData(VertexBuffer.PositionKind, this.points, true);
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    mesh.setIndices(indices);
    mesh.alwaysSelectAsActiveMesh = true;
  }
  setVisible(enabled: boolean) {
    this.mesh.setEnabled(enabled);
  }
  update(hand: Vector3, time: number, phase: number, reduced: boolean) {
    const power = phase < 1 ? Math.sin(phase * Math.PI) : 0;
    this.mesh.position.copyFrom(hand);
    const t = reduced ? 0 : time;
    const size = 0.81 + 0.46 * power;
    for (let i = 0; i < count; i++) {
      const strand = i > 0 && i < 47;
      const p = strand ? (i / 47 + t * 0.72) % 1 : ((i - 47) / 88) * 2 - 1;
      const angle = i * 2.39996 + t * (strand ? 2.1 : 1.55) + (strand ? p * 6 : 0);
      const r =
        i === 0
          ? 0
          : strand
            ? 0.155 * p
            : 0.235 * Math.sqrt(Math.max(0, 1 - p * p)) * (i % 5 === 0 ? 1.38 : 1);
      const x = r * Math.cos(angle),
        z = r * Math.sin(angle);
      const y = i === 0 ? 0.52 : strand ? 0.05 + 0.39 * p : 0.52 + 0.23 * p;
      const width = i === 0 ? 0.053 : 0.016 + 0.024 * (0.5 + 0.5 * Math.sin(i * 17 + t * 4));
      for (let j = 0; j < vertices.length; j += 3) {
        const k = i * vertices.length + j;
        this.points[k] = (x + vertices[j]! * width) * size;
        this.points[k + 1] = (y + vertices[j + 1]! * width) * size;
        this.points[k + 2] = (z + vertices[j + 2]! * width) * size;
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.points);
  }
  dispose() {
    this.mesh.dispose(false, true);
  }
}
