import type { ProjectileWarning, Vec2 } from '@arpg/game-domain';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { SIM_HZ } from '@arpg/game-domain';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Color3 } from '@babylonjs/core/Maths/math.color.js';

type Ink = readonly [number, number, number, number];
const shadow: Ink = [0.025, 0.013, 0.025, 0.96];
const light: Ink = [1, 0.96, 0.78, 1];
const tau = 2 * Math.PI;
export function warningProgress(tick: number, start: number, end: number) {
  return Math.max(0, Math.min(1, (tick - start) / Math.max(1, end - start)));
}

// Shift only partially visible labels. A fully offscreen caster should not
// leave an orphaned clock at the edge of the play area.
export function clockOffset(x: number, halfWidth: number, left: number, right: number) {
  if (x + halfWidth <= left || x - halfWidth >= right || 2 * halfWidth >= right - left) return 0;
  return Math.min(right - halfWidth, Math.max(left + halfWidth, x)) - x;
}

// A single transparent draw per warning. The rim stays fixed at the damage
// boundary while the bright inner track fills towards contact.
export class GroundWarning {
  private clock?: Mesh;
  readonly mesh: Mesh;
  private tick = -1;
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private fill: Ink;
  private accent: Ink;
  constructor(
    name: string,
    material: StandardMaterial,
    color: Color3,
    private hostile: boolean,
    private ground: (x: number, z: number) => number,
    private miasma: false | 'windup' | 'active' = false,
  ) {
    this.mesh = new Mesh(name, material.getScene());
    this.mesh.material = material;
    this.mesh.hasVertexAlpha = true;
    this.mesh.alphaIndex = hostile ? 10 : 0;
    this.mesh.isPickable = false;
    this.fill = [color.r, color.g, color.b, hostile ? 0.24 : 0.11];
    this.accent = [color.r, color.g, color.b, hostile ? 0.95 : 0.62];
  }
  countdown(
    remaining: number,
    height: number,
    labels: Map<number, StandardMaterial>,
    walkOut = false,
  ) {
    if (!this.hostile || remaining <= 0) {
      this.clock?.setEnabled(false);
      return;
    }
    const scene = this.mesh.getScene();
    const tenths = Math.ceil((remaining * 10) / SIM_HZ);
    const pulse = this.miasma === 'active';
    // Reserve half-integer keys for pulse labels in the shared clock cache.
    const key = pulse ? -tenths - 0.5 : walkOut ? -tenths : tenths;
    const width = pulse || walkOut ? 356 : 144;
    let label = labels.get(key);
    if (!label) {
      const texture = new DynamicTexture('warning-seconds', { width, height: 64 }, scene, true);
      const ctx = texture.getContext() as CanvasRenderingContext2D;
      ctx.fillStyle = '#160f13';
      ctx.fillRect(0, 0, width, 64);
      ctx.strokeStyle = '#fff1cc';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, width - 4, 60);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff9e6';
      ctx.font = 'bold 46px sans-serif';
      ctx.fillText(
        (pulse ? 'Импульс  ' : walkOut ? 'Выйти  ' : '') +
          (tenths / 10).toFixed(1).replace('.', ',') +
          ' с',
        width / 2,
        48,
        width - 22,
      );
      texture.update();
      label = new StandardMaterial('countdown-' + tenths, scene);
      label.diffuseTexture = texture;
      label.disableLighting = true;
      if (pulse) {
        // A raised weapon can cross the digits, especially in portrait view.
        label.alpha = 0.999;
        label.disableDepthWrite = true;
        label.depthFunction = Constants.ALWAYS;
      }
      label.emissiveColor.set(1, 1, 1);
      label.backFaceCulling = false;
      labels.set(key, label);
    }
    if (!this.clock) {
      this.clock = MeshBuilder.CreatePlane('warning-clock', { width: 1.38, height: 0.615 }, scene);
      this.clock.parent = this.mesh;
      this.clock.billboardMode = Mesh.BILLBOARDMODE_ALL;
      this.clock.isPickable = false;
    }
    this.clock.setEnabled(true);
    const narrow = scene.getEngine().getAspectRatio(scene.activeCamera!) < 0.8;
    this.clock.scaling.setAll(narrow ? 1.35 : 1);
    this.clock.scaling.x *= width / 144;
    const camera = scene.activeCamera!;
    this.clock.position.set(0, height + (narrow ? 0.25 : 0) - (pulse ? 0.35 : 0), 0);
    if (camera.orthoLeft != null && camera.orthoRight != null) {
      const view = camera.getViewMatrix().m;
      const origin = this.mesh.position;
      const x =
        origin.x * view[0]! +
        (origin.y + this.clock.position.y) * view[4]! +
        origin.z * view[8]! +
        view[12]!;
      const offset = clockOffset(
        x,
        0.69 * this.clock.scaling.x,
        camera.orthoLeft + 0.1,
        camera.orthoRight - 0.1,
      );
      this.clock.position.x = view[0]! * offset;
      this.clock.position.z = view[8]! * offset;
    }
    this.clock.material = label;
  }
  private vertex(x: number, z: number, ink: Ink) {
    const origin = this.mesh.position;
    this.positions.push(
      x,
      this.ground(origin.x + x, origin.z + z) - origin.y + (this.hostile ? 0.105 : 0.055),
      z,
    );
    this.colors.push(...ink);
  }
  private quad(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    ink: Ink,
  ) {
    const i = this.positions.length / 3;
    this.vertex(ax, az, ink);
    this.vertex(bx, bz, ink);
    this.vertex(cx, cz, ink);
    this.vertex(dx, dz, ink);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  private strip(d: Vec2, start: number, end: number, half: number, ink: Ink, side = 0) {
    const u = side - half,
      v = side + half;
    this.quad(
      d.x * start + d.z * u,
      d.z * start - d.x * u,
      d.x * end + d.z * u,
      d.z * end - d.x * u,
      d.x * end + d.z * v,
      d.z * end - d.x * v,
      d.x * start + d.z * v,
      d.z * start - d.x * v,
      ink,
    );
  }
  private arrow(d: Vec2, dist: number, size: number, ink: Ink) {
    const x = d.x * dist,
      z = d.z * dist;
    this.quad(
      x,
      z,
      x - d.x * size + d.z * size * 0.7,
      z - d.z * size - d.x * size * 0.7,
      x - d.x * size * 0.7,
      z - d.z * size * 0.7,
      x - d.x * size - d.z * size * 0.7,
      z - d.z * size + d.x * size * 0.7,
      ink,
    );
  }
  private lane({ direction: d, offset, length, radius }: ProjectileWarning, progress: number) {
    const end = offset + length;
    this.strip(d, offset, end, radius, this.fill);
    if (!this.hostile) {
      this.strip(d, offset, end, 0.035, this.accent);
      return;
    }
    this.strip(d, offset, end, 0.113, shadow);
    this.strip(d, offset, end, 0.033, light);
    this.strip(d, offset, offset + length * progress, 0.052, this.accent);
    for (let i = 0; i < 5; i++) {
      const head = offset + Math.min(length, 1.3 + i * 3.2);
      const size = Math.min(0.35, Math.max(0, head - offset), Math.max(0, length - i * 3.2));
      this.arrow(d, head, size, shadow);
      this.arrow(d, head - size * 0.12, size * 0.74, light);
    }
  }
  private area(radius: number, angle: number, yaw: number, progress: number) {
    const count = Math.max(12, Math.ceil((72 * angle) / tau));
    const start = yaw - angle / 2;
    for (let i = 0; i < count; i++) {
      const a = start + (angle * i) / count,
        b = start + (angle * (i + 1)) / count;
      const ax = Math.sin(a),
        az = Math.cos(a),
        bx = Math.sin(b),
        bz = Math.cos(b);
      const band = (r: number, s: number, ink: Ink) =>
        this.quad(ax * r, az * r, ax * s, az * s, bx * s, bz * s, bx * r, bz * r, ink);
      band(0, radius, this.fill);
      if (!this.hostile) {
        if (i % 3 !== 2) band(radius - 0.055, radius, this.accent);
        if (i % 6 === 0) band(radius * 0.46, radius * 0.78, this.accent);
        continue;
      }
      band(radius - 0.32, radius + 0.055, shadow);
      band(radius - 0.09, radius, light);
      band(radius - 0.255, radius - 0.16, (i + 0.5) / count <= progress ? light : this.accent);
      if (this.miasma && i % 3 === 1) {
        const m = (a + b) / 2;
        const inward = { x: -Math.sin(m), z: -Math.cos(m) };
        this.arrow(inward, -(radius - 0.76), 0.6, shadow);
        this.arrow(inward, -(radius - 0.68), 0.43, progress >= 0.8 ? light : [1, 0.42, 0.13, 1]);
      } else if (!this.miasma && i % 4 === 1) {
        const m = (a + b) / 2;
        this.arrow({ x: -Math.sin(m), z: -Math.cos(m) }, -(radius - 0.6), 0.36, shadow);
        this.arrow({ x: -Math.sin(m), z: -Math.cos(m) }, -(radius - 0.54), 0.25, light);
      }
    }
    if (angle < tau && this.hostile) {
      for (const side of [start, start + angle]) {
        const d = { x: Math.sin(side), z: Math.cos(side) };
        this.strip(d, 0, radius, 0.113, shadow);
        this.strip(d, 0, radius, 0.035, light);
      }
      const d = { x: Math.sin(yaw), z: Math.cos(yaw) };
      this.arrow(d, radius * 0.7, 0.53, shadow);
      this.arrow(d, radius * 0.68, 0.36, light);
    }
  }
  update(
    tick: number,
    center: Vec2,
    radius: number,
    progress: number,
    angleDeg = 360,
    direction: Vec2 = { x: 0, z: 1 },
    lanes?: readonly ProjectileWarning[],
    shardExit?: Vec2,
  ) {
    if (this.tick === tick) return;
    this.tick = tick;
    this.mesh.position.set(center.x, this.ground(center.x, center.z), center.z);
    this.positions.length = this.colors.length = this.indices.length = 0;
    if (lanes) {
      for (const lane of lanes) this.lane(lane, progress);
      // Paired brackets distinguish the crossing from outbound damage arrows.
      // Draw in the hostile layer above allied ground textures.
      if (shardExit && this.hostile) {
        const at = Math.hypot(shardExit.x - center.x, shardExit.z - center.z);
        const mint: Ink = [0.4, 1, 0.8, 1];
        for (const side of [-1, 1]) {
          for (const [w, ink] of [
            [0.135, shadow],
            [0.063, mint],
          ] as const) {
            this.strip(direction, at - 0.54, at + 0.54, w, ink, side * 0.55);
            for (const end of [at - 0.54, at + 0.54])
              this.strip(direction, end - w, end + w, 0.16 + w, ink, side * 0.39);
          }
        }
      }
    } else
      this.area(radius, (angleDeg * Math.PI) / 180, Math.atan2(direction.x, direction.z), progress);
    if (this.mesh.getTotalVertices() !== this.positions.length / 3) {
      const data = new VertexData();
      data.positions = this.positions;
      data.colors = this.colors;
      data.indices = this.indices;
      data.applyToMesh(this.mesh, true);
    } else {
      this.mesh.updateVerticesData('position', this.positions, true);
      this.mesh.updateVerticesData('color', this.colors);
    }
  }
}
