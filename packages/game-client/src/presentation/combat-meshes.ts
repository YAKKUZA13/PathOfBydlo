import { SoulVortex } from './soul-vortex';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { CharacterInstance } from '@voxkera/voxel-babylon';
import type { MissileKind, WeaponKind } from './combat-visuals';

type Surface = (color: Color3, alpha?: number, emissive?: boolean) => Material;

const WOOD = Color3.FromHexString('#724b30');
const WOOD_EDGE = Color3.FromHexString('#bc8650');
const STEEL = Color3.FromHexString('#becbd0');
const BLACK_IRON = Color3.FromHexString('#505461');
const BINDING = Color3.FromHexString('#a36a4a');
const BONE = Color3.FromHexString('#bdbc9d');
const UP = Vector3.Up();

function box(
  root: TransformNode,
  name: string,
  width: number,
  height: number,
  depth: number,
  position: [number, number, number],
  material: Material,
): Mesh {
  const mesh = MeshBuilder.CreateBox(name, { width, height, depth }, root.getScene());
  mesh.parent = root;
  mesh.position.set(...position);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

function rod(root: TransformNode, name: string, thickness: number, material: Material): Mesh {
  const mesh = MeshBuilder.CreateBox(
    name,
    { width: thickness, height: 1, depth: thickness },
    root.getScene(),
  );
  mesh.parent = root;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.rotationQuaternion = Quaternion.Identity();
  return mesh;
}

function placeRod(mesh: Mesh, a: Vector3, b: Vector3): void {
  const axis = b.subtract(a);
  mesh.position.copyFrom(a.add(b).scaleInPlace(0.5));
  mesh.scaling.y = axis.length();
  if (mesh.scaling.y > 0.0001)
    Quaternion.FromUnitVectorsToRef(UP, axis.normalize(), mesh.rotationQuaternion!);
}

function segment(
  root: TransformNode,
  name: string,
  thickness: number,
  a: Vector3,
  b: Vector3,
  material: Material,
): Mesh {
  const mesh = rod(root, name, thickness, material);
  placeRod(mesh, a, b);
  return mesh;
}

function point(
  root: TransformNode,
  name: string,
  width: number,
  length: number,
  z: number,
  material: Material,
): Mesh {
  const mesh = MeshBuilder.CreateCylinder(
    name,
    {
      height: length,
      diameterTop: 0,
      diameterBottom: width,
      tessellation: 4,
    },
    root.getScene(),
  );
  mesh.parent = root;
  mesh.rotation.x = Math.PI / 2;
  mesh.position.z = z;
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

/** +Z is the flight direction and the origin is the nock for physical arrows. */
export function createMissile(
  scene: Scene,
  name: string,
  kind: MissileKind,
  color: Color3,
  surface: Surface,
  pinning = false,
): Mesh {
  const root = new Mesh(name, scene);
  root.isPickable = false;
  if (kind === 'arrow' || kind === 'bolt') {
    if (pinning) {
      const glow = surface(Color3.FromHexString('#6cfaff'), 0.88, true);
      for (const side of [-1, 1]) {
        box(root, 'pin-trail', 0.045, 0.045, 1.06, [side * 0.09, 0, -0.38], glow);
        box(root, 'pin-hook', 0.055, 0.055, 0.32, [side * 0.095, 0, 0.52], glow).rotation.y = -side * 0.65;
      }
    }
    const bolt = kind === 'bolt';
    const length = bolt ? 0.54 : 0.71;
    box(
      root,
      'shaft',
      bolt ? 0.045 : 0.031,
      bolt ? 0.045 : 0.031,
      length,
      [0, 0, length / 2],
      surface(WOOD_EDGE),
    );
    point(
      root,
      'forged-tip',
      bolt ? 0.13 : 0.091,
      bolt ? 0.21 : 0.17,
      length - 0.012,
      surface(STEEL, 1, true),
    );
    box(root, 'vane-h', 0.135, 0.024, 0.19, [0, 0, 0.092], surface(bolt ? BINDING : BONE));
    box(root, 'vane-v', 0.025, 0.115, 0.17, [0, 0, 0.082], surface(bolt ? BINDING : BONE));
    return root;
  }
  const solid = kind === 'shard' || kind === 'frost';
  const core = surface(color, 1, true);
  const trail = surface(color.scale(0.8), 0.65, true);
  point(root, 'leading-facet', kind === 'shard' ? 0.14 : 0.22, 0.34, 0.07, core);
  if (solid) {
    box(root, 'fragment-spine', 0.105, 0.07, 0.28, [0.02, 0, -0.12], core);
    box(root, 'fragment-splinter', 0.045, 0.045, 0.3, [-0.08, 0.045, -0.23], trail).rotation.y =
      -0.2;
  } else {
    segment(
      root,
      'flare-left',
      0.062,
      new Vector3(0, 0, 0.08),
      new Vector3(-0.15, 0.065, -0.55),
      trail,
    );
    segment(
      root,
      'flare-right',
      0.043,
      new Vector3(0.04, 0.01, 0),
      new Vector3(0.11, -0.045, -0.46),
      trail,
    );
    box(root, 'afterglow', 0.034, 0.044, 0.18, [-0.13, 0.04, -0.68], trail);
  }
  return root;
}

const upperTip = new Vector3(0, 0.67, -0.09);
const lowerTip = new Vector3(0, -0.67, -0.09);

export class HandWeapon {
  private node?: TransformNode;
  private kind?: WeaponKind;
  private string?: [Mesh, Mesh];
  private vortex?: SoulVortex;
  private lantern?: TransformNode;
  private loaded?: Mesh;

  constructor(
    private readonly scene: Scene,
    private readonly surface: Surface,
    private readonly trackMesh: (mesh: Mesh) => void,
    private readonly removeMesh: (mesh: Mesh) => void,
    private readonly sizes: Readonly<Record<string, number>> = {},
  ) {}

  update(
    kind: WeaponKind | undefined,
    rig: CharacterInstance,
    yaw: number,
    phase = 1,
    time = 0,
    reduced = false,
    rolling = false,
  ): Vector3 | undefined {
    const blade = rig.parts.get('greatsword');
    if (blade) {
      blade.setEnabled(!rolling && kind === 'greatsword');
      if (kind === 'greatsword') {
        if (this.node) this.dispose();
        return;
      }
    }
    const socket = kind && rig.sockets.get(kind === 'bow' ? 'hand_l' : 'hand_r');
    if (!socket) {
      this.dispose();
      return;
    }
    if (kind !== this.kind) {
      this.dispose();
      this.kind = kind;
      this.node = new TransformNode(`weapon:${kind}`, this.scene);
      this.node.scaling.setAll(this.sizes[kind!] ?? 1);
      this.build(kind!);
      this.meshes()
        .filter((mesh) => !mesh.name.startsWith('nocked:'))
        .forEach(this.trackMesh);
    }
    const node = this.node!;
    node.position.copyFrom(socket.computeWorldMatrix(true).getTranslation());
    node.rotation.set(0, yaw, 0);
    const aiming = phase > 0 && phase < 0.82;
    if (kind === 'greatsword') {
      node.rotation.x = -1.26 + 2.45 * Math.sin(phase * Math.PI);
      node.rotation.z = 0.12;
    }
    if (kind === 'spear') node.rotation.x = aiming ? 0.025 : -1.32;
    if (kind === 'staff') {
      node.rotation.z = -0.12;
      node.rotation.x = -0.08 - 0.22 * Math.sin(phase * Math.PI);
    }
    node.setEnabled(!rolling);
    this.vortex?.setVisible(!rolling);
    if (rolling) return;
    if (kind === 'wand') {
      node.rotation.z = -0.095;
      if (this.lantern)
        this.lantern.rotation.z = reduced
          ? 0
          : Math.sin(time * 3) * 0.1 + 0.16 * Math.sin(phase * Math.PI);
      const palm = rig.sockets.get('hand_l');
      if (palm)
        this.vortex?.update(palm.computeWorldMatrix(true).getTranslation(), time, phase, reduced);
    }
    if (kind === 'bow') node.rotation.z = aiming ? -0.03 : 0.17;
    if (this.loaded && (kind === 'bow' || kind === 'crossbow')) {
      const drawing = phase < 0.5 ? Math.min(1, Math.max(0, (phase - 0.1) / 0.36)) : 0;
      const world = node.computeWorldMatrix(true);
      const rightHand = rig.sockets.get('hand_r');
      const full =
        kind === 'bow' && rightHand
          ? Vector3.TransformCoordinates(
              rightHand.computeWorldMatrix(true).getTranslation(),
              world.clone().invert(),
            )
          : new Vector3(0, 0.09, 0.08);
      const nock =
        kind === 'bow' ? Vector3.Lerp(new Vector3(0, 0.065, -0.09), full, drawing) : full;
      if (this.string) {
        placeRod(this.string[0], lowerTip, nock);
        placeRod(this.string[1], nock, upperTip);
      }
      this.loaded.position.copyFrom(nock);
      this.loaded.setEnabled(phase > 0.15 && phase < 0.5);
      return Vector3.TransformCoordinates(full, world);
    }
  }

  private meshes(): Mesh[] {
    return this.node?.getChildMeshes().filter((mesh): mesh is Mesh => mesh instanceof Mesh) ?? [];
  }

  dispose(): void {
    this.meshes()
      .filter((mesh) => !mesh.name.startsWith('nocked:'))
      .forEach(this.removeMesh);
    this.vortex?.dispose();
    this.vortex = undefined;
    this.lantern = undefined;
    this.node?.dispose();
    this.node = undefined;
    this.kind = undefined;
    this.string = undefined;
    this.loaded = undefined;
  }

  private build(kind: WeaponKind): void {
    const node = this.node!;
    const wood = this.surface(WOOD);
    const edge = this.surface(WOOD_EDGE);
    const steel = this.surface(STEEL);
    const iron = this.surface(BLACK_IRON);
    if (kind === 'bow') {
      box(node, 'leather-grip', 0.1, 0.25, 0.12, [0, 0, 0], this.surface(BINDING));
      for (const [sign, tip] of [
        [1, upperTip],
        [-1, lowerTip],
      ] as const) {
        const shoulder = new Vector3(0, sign * 0.32, 0.125);
        const bend = new Vector3(0, sign * 0.55, 0.105);
        segment(node, 'ash-limb', 0.067, new Vector3(0, sign * 0.1, 0), shoulder, wood);
        segment(node, 'backed-limb', 0.058, shoulder, bend, edge);
        segment(node, 'recurved-tip', 0.048, bend, tip, edge);
      }
      this.string = [
        rod(node, 'bowstring-low', 0.025, this.surface(BONE)),
        rod(node, 'bowstring-high', 0.025, this.surface(BONE)),
      ];
    } else if (kind === 'crossbow') {
      box(node, 'carved-stock', 0.16, 0.16, 0.98, [0, -0.03, 0.01], wood);
      box(node, 'bolt-rail', 0.115, 0.044, 0.63, [0, 0.056, 0.26], steel);
      box(node, 'iron-prod', 0.94, 0.088, 0.14, [0, 0.064, 0.48], iron);
      for (const sign of [-1, 1]) {
        const tip = new Vector3(sign * 0.49, 0.071, 0.38);
        segment(node, 'stirrup-arm', 0.067, new Vector3(sign * 0.25, 0.071, 0.52), tip, steel);
        segment(
          node,
          'crossbow-string',
          0.02,
          tip,
          new Vector3(0, 0.095, 0.18),
          this.surface(BONE),
        );
      }
      box(node, 'trigger-guard', 0.14, 0.12, 0.26, [0, -0.145, -0.1], iron);
    } else if (kind === 'greatsword') {
      const gold = this.surface(Color3.FromHexString('#deb363'));
      box(node, 'blade', 0.22, 0.085, 1.48, [0, 0, 0.94], iron);
      box(node, 'blade-edge', 0.25, 0.04, 1.49, [0, 0, 0.94], gold);
      box(node, 'guard', 0.48, 0.13, 0.09, [0, 0, 0.18], gold);
      box(node, 'hilt', 0.065, 0.065, 0.46, [0, 0, -0.05], wood);
    } else if (kind === 'spear') {
      box(node, 'long-haft', 0.065, 0.065, 2.26, [0, 0, 0.28], wood);
      box(node, 'wrapped-grip', 0.095, 0.095, 0.42, [0, 0, 0.04], this.surface(BINDING));
      box(node, 'iron-socket', 0.109, 0.105, 0.22, [0, 0, 1.37], iron);
      point(node, 'grave-spearhead', 0.225, 0.55, 1.67, steel);
    } else if (kind === 'wand') {
      this.vortex = new SoulVortex(this.scene);
      const brass = this.surface(Color3.FromHexString('#d49242'));
      const flame = this.surface(Color3.FromHexString('#ffbd56'), 1, true);
      box(node, 'crook', 0.058, 1.72, 0.058, [0, 0.04, 0], wood);
      for (const y of [-0.77, -0.13, 0.14, 0.67, 0.82])
        box(node, 'ferrule', 0.083, 0.054, 0.083, [0, y, 0], brass);
      for (let i = 0; i < 9; i++) {
        const a = (i * Math.PI) / 8;
        box(
          node,
          'briar',
          0.084,
          0.092,
          0.069,
          [0.17 * (1 - Math.cos(a)), 0.9 + 0.17 * Math.sin(a), 0],
          wood,
        );
      }
      const lamp = (this.lantern = new TransformNode('votive', this.scene));
      lamp.parent = node;
      lamp.position.set(0.34, 0.9, 0);
      box(lamp, 'chain', 0.024, 0.15, 0.024, [0, -0.07, 0], brass);
      box(lamp, 'glass', 0.16, 0.205, 0.16, [0, -0.27, 0], flame);
      for (const y of [-0.16, -0.38]) box(lamp, 'rim', 0.208, 0.037, 0.208, [0, y, 0], iron);
      box(lamp, 'cap', 0.14, 0.043, 0.14, [0, -0.12, 0], brass);
      for (const x of [-0.08, 0.08])
        for (const z of [-0.08, 0.08]) box(lamp, 'rail', 0.024, 0.22, 0.024, [x, -0.27, z], iron);
      // Batch repeated details by material, preserving the pendulum pivot.
      for (const root of [node, lamp]) {
        for (const material of [wood, brass, iron]) {
          const pieces = root
            .getChildMeshes(true)
            .filter((m): m is Mesh => m instanceof Mesh && m.material === material);
          if (pieces.length < 2) continue;
          const merged = Mesh.MergeMeshes(pieces, true)!;
          merged.parent = root;
          merged.position.subtractInPlace(root.position);
          merged.isPickable = false;
        }
      }
    } else {
      const amber = this.surface(Color3.FromHexString('#d59b52'));
      const jade = this.surface(Color3.FromHexString('#45ffbb'), 1, true);
      box(node, 'heartwood', 0.072, 1.48, 0.072, [0, -0.045, 0], wood);
      for (const y of [-0.74, 0.19, 0.59])
        box(node, 'binding', 0.096, 0.059, 0.096, [0, y, 0], amber);
      for (const side of [-1, 1]) {
        const fork = new Vector3(side * 0.139, 0.81, 0);
        segment(node, 'twig', 0.062, new Vector3(0, 0.61, 0), fork, wood);
        segment(node, 'thorn', 0.041, fork, new Vector3(side * 0.077, 0.97, 0.01), edge);
      }
      box(node, 'spirit-seed', 0.109, 0.109, 0.109, [0, 0.82, 0], jade).rotation.z = Math.PI / 4;
      box(node, 'sprout', 0.064, 0.064, 0.064, [0, 0.98, 0], jade).rotation.z = Math.PI / 4;
    }
    if (kind === 'bow' || kind === 'crossbow') {
      this.loaded = createMissile(
        this.scene,
        `nocked:${kind}`,
        kind === 'bow' ? 'arrow' : 'bolt',
        STEEL,
        this.surface,
      );
      this.loaded.parent = node;
      this.loaded.setEnabled(false);
    }
  }
}
