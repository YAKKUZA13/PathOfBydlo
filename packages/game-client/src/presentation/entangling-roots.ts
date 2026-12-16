import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';

// Batch the tangled roots, forks and leaf buds into one vertex-coloured mesh per zone.
export function growRoots(ground: Mesh, radius: number) {
  const scene = ground.getScene();
  const mesh = new Mesh('entangling-roots', scene);
  mesh.parent = ground;
  mesh.isPickable = false;
  const mat = new StandardMaterial('root-bark', scene);
  mat.specularColor.setAll(0);
  mat.emissiveColor.set(0.33, 0.48, 0.4);
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.onDisposeObservable.addOnce(() => mat.dispose());
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = [],
    normals: number[] = [];
  const bark = Color3.FromHexString('#69402c'),
    moss = Color3.FromHexString('#699d39'),
    bud = Color3.FromHexString('#61ffae');
  type Knot = [Vector3, number];
  const amber = Color3.FromHexString('#f0b448');
  function branch(path: Knot[], color: Color3) {
    let axis = Vector3.Right();
    for (const [j, [pos, width]] of path.entries()) {
      const tangent = path[Math.min(j + 1, path.length - 1)]![0].subtract(
        path[Math.max(j - 1, 0)]![0],
      ).normalize();
      if (Math.abs(Vector3.Dot(axis, tangent)) > 0.97) axis = Vector3.Up();
      const normal = Vector3.Cross(axis, tangent).normalize();
      axis = Vector3.Cross(tangent, normal).normalize();
      const base = positions.length / 3;
      for (let k = 0; k < 5; k++) {
        const angle = (k * 2 * Math.PI) / 5;
        const v = pos
          .add(axis.scale(Math.cos(angle) * width))
          .addInPlace(normal.scale(Math.sin(angle) * width));
        positions.push(v.x, v.y, v.z);
        const shade = k === 1 ? 1.38 : k === 4 ? 0.66 : 1;
        colors.push(color.r * shade, color.g * shade, color.b * shade, 1);
        if (j) {
          const a = base + k,
            b = base + ((k + 1) % 5);
          indices.push(a - 5, a, b - 5, a, b, b - 5);
        }
      }
    }
  }
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9;
    const point = (t: number, y: number, w: number, twist: number): Knot => [
      new Vector3(radius * t * Math.cos(a + twist), y, radius * t * Math.sin(a + twist)),
      w,
    ];
    const h = 0.29 + 0.13 * (i % 4);
    const side = i % 2 ? 1 : -1;
    const bend = 0.045 * Math.sin(i * 17);
    const fork = point(0.83, h * 0.58, 0.052, 0.07 * side);
    const tip = point(0.93, h, 0.027, 0.15 * side);
    const stem = point(0.59, 0.064, 0.053, bend);
    const heel = point(0.76, 0.095, 0.084, -0.09 * side);
    branch(
      [
        point(0.24 + 0.09 * (i % 3), 0.015, 0, -0.26 * side),
        point(0.46, 0.045, 0.031, -0.04 * side),
        stem,
        heel,
        point(0.82, 0.14, 0.069, -0.055 * side),
        fork,
        tip,
        point(0.88, h + 0.17, 0, 0.24 * side),
      ],
      bark,
    );
    branch(
      [fork, point(0.76, h * 0.87, 0.028, 0.02 * side), point(0.67, h + 0.06, 0, -0.08 * side)],
      moss,
    );
    branch(
      [tip, point(0.94, h + 0.06, 0.044, 0.15 * side), point(0.96, h + 0.17, 0, 0.12 * side)],
      bud,
    );
    branch(
      [
        point(0.77, 0.15, 0.014, -0.09 * side),
        point(0.84, 0.19, 0.018, -0.055 * side),
        point(0.85, h * 0.58, 0.009, 0.07 * side),
        tip,
      ],
      amber,
    );
    branch(
      [
        stem,
        point(0.57, 0.085, 0.037, 0.14 * side),
        point(0.45, 0.14, 0.026, 0.26 * side),
        point(0.42, 0.27, 0, 0.34 * side),
      ],
      bark,
    );
    branch(
      [
        point(0.45, 0.14, 0.006, 0.26 * side),
        point(0.46, 0.21, 0.038, 0.24 * side),
        point(0.49, 0.29, 0, 0.19 * side),
      ],
      bud,
    );
    const spur = point(0.92, 0.14, 0.042, -0.13 * side);
    branch(
      [heel, spur, point(0.97, 0.27, 0.021, -0.08 * side), point(0.94, 0.4, 0, -0.04 * side)],
      moss,
    );
    branch([spur, point(0.95, 0.23, 0.045, -0.18 * side), point(0.96, 0.27, 0, -0.25 * side)], bud);
  }
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  Object.assign(data, { positions, colors, indices, normals });
  data.applyToMesh(mesh);
  return mesh;
}
