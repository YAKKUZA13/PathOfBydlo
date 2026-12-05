import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { computeGreedyGeometry, createMasonryVoxels, type RGB } from '@voxkera/voxel-core';
import {
  Rng,
  type DungeonFloorSection,
  type FixedWallDefinition,
  type Vec2,
} from '@arpg/game-domain';

const cube = CreateBoxVertexData({ size: 1 });
const colors = new Map<string, RGB>();
export function rgb(hex: string): RGB {
  const cached = colors.get(hex);
  if (cached) return cached;
  const { r, g, b } = Color3.FromHexString(hex);
  const color: RGB = [r, g, b];
  colors.set(hex, color);
  return color;
}

/** A vertex-colored panel, pavement chunk or prop. One draw per finished mesh. */
export class MasonryBatch {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];
  private readonly colors: number[] = [];
  private readonly floorY: number;

  constructor(floorY: number) {
    this.floorY = floorY;
  }

  box(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    tint: string | RGB,
    yaw = 0,
    roll = 0,
  ): void {
    const color = typeof tint === 'string' ? rgb(tint) : tint;
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cr = Math.cos(roll),
      sr = Math.sin(roll);
    const start = this.positions.length / 3;
    const position = cube.positions!,
      normal = cube.normals!;
    for (let i = 0; i < position.length; i += 3) {
      const px = position[i]! * width,
        py = position[i + 1]! * height,
        pz = position[i + 2]! * depth;
      const u = px * cr - py * sr;
      this.positions.push(
        x + u * cy + pz * sy,
        this.floorY + y + px * sr + py * cr,
        z - u * sy + pz * cy,
      );
      const nx = normal[i]! * cr - normal[i + 1]! * sr,
        nz = normal[i + 2]!;
      this.normals.push(
        nx * cy + nz * sy,
        normal[i]! * sr + normal[i + 1]! * cr,
        -nx * sy + nz * cy,
      );
      const tone = normal[i + 1]! > 0 ? 1 : normal[i + 1]! < 0 ? 0.63 : 0.84 + Math.abs(nz) * 0.08;
      this.colors.push(color[0] * tone, color[1] * tone, color[2] * tone, 1);
    }
    for (const index of cube.indices!) this.indices.push(start + index);
  }

  wall(wall: FixedWallDefinition, color: RGB, seed: number): void {
    const alongX = wall.width >= wall.depth;
    const span = alongX ? wall.width : wall.depth;
    const thickness = alongX ? wall.depth : wall.width;
    const width = Math.max(2, Math.round(span / 0.115));
    const height = Math.max(2, Math.round(wall.height / 0.115));
    const sx = span / width,
      sy = wall.height / height,
      sz = thickness / 4;
    for (const face of [-1, 1]) {
      const data = computeGreedyGeometry(
        createMasonryVoxels({
          width,
          height,
          depth: 2,
          brickWidth: 9,
          brickHeight: 4,
          color,
          colorVariation: 0.39,
          chipChance: 0.17,
          seed,
        }),
        false,
      );
      const start = this.positions.length / 3;
      for (let i = 0; i < data.positions.length; i += 3) {
        const x = (data.positions[i]! + 0.5) * sx - span / 2;
        const y = (data.positions[i + 1]! + 0.5) * sy;
        const z = (data.positions[i + 2]! + 0.5) * sz;
        const nx = data.normals[i]!,
          ny = data.normals[i + 1]!,
          nz = data.normals[i + 2]!;
        // Rotate both strips instead of reflecting either one, preserving winding and normals.
        this.positions.push(
          wall.x + (alongX ? x : z) * face,
          this.floorY + y,
          wall.z + (alongX ? z : -x) * face,
        );
        this.normals.push((alongX ? nx : nz) * face, ny, (alongX ? nz : -nx) * face);
      }
      for (const index of data.indices) this.indices.push(start + index);
      for (const channel of data.colors) this.colors.push(channel);
    }
  }

  mesh(name: string, scene: Scene, material: StandardMaterial): Mesh | undefined {
    if (!this.indices.length) return undefined;
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.colors = this.colors;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = !material.disableLighting;
    mesh.computeWorldMatrix(true);
    return mesh;
  }
}

export function stoneMaterial(scene: Scene, name: string, emissive: boolean): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.specularColor.set(0.055, 0.048, 0.04);
  if (emissive) {
    // Keep individual panes/coals colored through their vertex colors.
    material.disableLighting = true;
    material.diffuseColor.set(1, 1, 1);
    material.emissiveColor.set(0.91, 0.89, 0.86);
  }
  return material;
}

export interface ArchitecturalLight extends Vec2 {
  readonly color: string;
  readonly radius: number;
  readonly height: number;
}

export function pave(
  batch: MasonryBatch,
  section: DungeonFloorSection,
  color: string,
  pitch: number,
  seed: number,
  lights: readonly ArchitecturalLight[],
): void {
  const rng = new Rng(seed);
  const base = rgb(color);
  const left = section.x - section.width / 2,
    right = left + section.width;
  const near = section.z - section.depth / 2,
    far = near + section.depth;
  const rows = Math.max(1, Math.round(section.depth / (pitch * 0.76)));
  const step = section.depth / rows;
  for (let row = 0; row < rows; row++) {
    const z = near + step * (row + 0.5);
    for (let from = left, i = 0; from < right - 0.001; i++) {
      const to = Math.min(
        right,
        from + pitch * (i === 0 && row % 2 ? 0.53 : rng.range(0.82, 1.18)),
      );
      const span = to - from;
      const x = (from + to) / 2;
      from = to;
      if (span < 0.09) continue;
      const tone = rng.range(0.76, 1.13);
      const tint: RGB = [base[0] * tone, base[1] * tone, base[2] * tone];
      for (const light of lights) {
        const distance = Math.hypot(light.x - x, light.z - z);
        if (distance >= light.radius) continue;
        const c = rgb(light.color);
        const strength = 0.25 * (1 - distance / light.radius) ** 1.5;
        for (const channel of [0, 1, 2] as const) tint[channel] += c[channel] * strength;
      }
      const grout = rng.range(0.033, 0.062);
      batch.box(x, -0.024, z, span - grout, 0.046, step - grout, tint);
      if (rng.chance(0.31)) {
        const fx = x + rng.range(-0.25, 0.25) * span;
        const fz = z + rng.range(-0.25, 0.25) * step;
        const fleck: RGB = [tint[0] * 0.78, tint[1] * 0.8, tint[2] * 0.82];
        batch.box(
          fx,
          0.001,
          fz,
          rng.range(0.08, 0.22) * span,
          0.004,
          0.035,
          fleck,
          rng.range(-1, 1),
        );
      }
    }
  }
}
