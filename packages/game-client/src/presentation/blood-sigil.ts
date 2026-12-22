import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import type { Scene } from '@babylonjs/core/scene.js';

// A single stamped texture per scene. Keep the outside tips exactly at hit radius.
function engrave(scene: Scene) {
  const texture = new DynamicTexture('blood-engraving', 512, scene, true);
  const c = texture.getContext() as CanvasRenderingContext2D;
  c.translate(256, 256);
  const tau = Math.PI * 2;
  const stroke = (color: string, width: number) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  };
  const path = (...p: number[]) => {
    c.beginPath();
    c.moveTo(p[0]!, p[1]!);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
  };
  const circle = (r: number) => {
    c.beginPath();
    c.arc(0, 0, r, 0, tau);
  };
  const wash = c.createRadialGradient(0, 0, 0, 0, 0, 256);
  wash.addColorStop(0, '#e6194520');
  wash.addColorStop(0.64, '#85061988');
  wash.addColorStop(0.85, '#fa22334a');
  wash.addColorStop(1, '#85000000');
  circle(256);
  c.fillStyle = wash;
  c.fill();
  let seed = 814;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  for (let i = 0; i < 690; i++) {
    c.rotate(random() * tau);
    c.fillStyle = i % 3 ? '#5c001bb0' : '#b10728a0';
    c.fillRect(56 + random() * 183, 0, 2 + random() ** 3 * 16, 1 + random() * 5);
  }
  c.setTransform(1, 0, 0, 1, 256, 256);
  for (let i = 0; i < 8; i++) {
    c.rotate(tau / 8);
    path(-33, 205, 0, 254, 33, 205);
    c.fillStyle = '#830620';
    c.fill();
    stroke('#2a0613', 6);
    stroke('#e03941', 2);
    path(0, 224, 0, 238);
    stroke('#ff9c6a', 4);
    path(-124, 124, 124, 124);
    stroke('#220916', 9);
    stroke('#c12535', 3);
    path(-14, 144, 0, 162, 14, 144, 0, 151, -14, 144);
    stroke('#ff624f', 3);
  }
  for (let i = 0; i < 3; i++) {
    c.rotate(tau / 3);
    c.beginPath();
    c.arc(0, 0, 45, 0, 1.9);
    c.lineTo(-8, 26);
    c.arc(0, 0, 27, 1.88, 0.5, true);
    c.fillStyle = '#70071ba8';
    c.fill();
    stroke('#3d081e', 3);
  }
  circle(195);
  stroke('#340918de', 38);
  for (const r of [62, 84, 93, 174, 214, 220]) {
    circle(r);
    stroke('#260818', 8);
    stroke(r === 214 ? '#ff604c' : '#b41b32', 3);
  }
  for (let i = 0; i < 32; i++) {
    c.rotate(tau / 32);
    path(0, 177, 0, 213);
    stroke('#180919', 3);
    c.save();
    c.rotate(tau / 64);
    c.shadowColor = '#ff1433';
    c.shadowBlur = 10;
    path(0, 183, 0, 207);
    stroke('#ffaf79', 4);
    // Branches of a carved stave, with a different cut in each cell.
    for (let bit = 0; bit < 4; bit++) {
      const sign = bit % 2 ? 1 : -1,
        y = bit < 2 ? 185 : 195;
      if ((i * 13 + 3) % 17 & (1 << bit)) {
        path(0, y + 8, sign * 9, y, sign * 9, y + 6);
        stroke('#ff936d', 3);
      }
    }
    c.restore();
    if (i % 2 === 0) {
      path(-5, 69, 2, 76, 6, 69);
      stroke('#f35843', 3);
    }
  }
  texture.hasAlpha = true;
  texture.update();
  return texture;
}

export class BloodSigils {
  private waveMaterial?: StandardMaterial;
  private texture?: DynamicTexture;
  constructor(private readonly scene: Scene) {}
  create(id: string, radius: number) {
    const stamp = MeshBuilder.CreateGround(
      'zone:' + id,
      { width: 2 * radius, height: 2 * radius },
      this.scene,
    );
    const mat = new StandardMaterial('blood:' + id, this.scene);
    mat.diffuseTexture = this.texture ??= engrave(this.scene);
    mat.useAlphaFromDiffuseTexture = true;
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.alpha = 0.99;
    stamp.material = mat;
    // Draw allied ink before hostile ground warnings (alphaIndex 10).
    stamp.alphaIndex = 0;
    stamp.isPickable = false;
    if (!this.waveMaterial) {
      const wave = (this.waveMaterial = new StandardMaterial('blood:pulse', this.scene));
      wave.disableLighting = true;
      wave.emissiveColor.set(1, 0.17, 0.08);
      wave.alpha = 0.68;
    }
    const wave = MeshBuilder.CreateTorus(
      'blood:wave',
      { diameter: radius * 1.98, thickness: 0.026, tessellation: 80 },
      this.scene,
    );
    wave.material = this.waveMaterial;
    wave.alphaIndex = 0;
    wave.isPickable = false;
    wave.parent = stamp;
    wave.position.y = 0.018;
    stamp.onDisposeObservable.addOnce(() => mat.dispose());
    return { stamp, mat, wave };
  }
  update(
    { mat, wave }: ReturnType<BloodSigils['create']>,
    ticks: number,
    interval: number,
    reduced = false,
  ) {
    const phase = 1 - (ticks % Math.max(1, interval)) / Math.max(1, interval);
    const pulse = reduced ? 0 : phase ** 4;
    wave.visibility = reduced ? 0 : Math.sin(phase * Math.PI) * Math.min(1, ticks / 9);
    wave.scaling.setAll(0.28 + 0.72 * phase);
    mat.emissiveColor.set(1.05 + pulse * 0.65, 0.82 + pulse * 0.52, 0.89 + pulse * 0.4);
    mat.alpha = 0.98 * Math.min(1, ticks / 9);
  }
  dispose() {
    this.texture?.dispose();
    this.waveMaterial?.dispose();
  }
}
