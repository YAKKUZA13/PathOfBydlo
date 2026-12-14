import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import type { createVoxelStage } from '@voxkera/voxel-babylon';
import { terraceAt, type TerraceLevel } from '@arpg/game-content';

// Bake blocks into three draw calls, keeping shadow receivers separate from the water.
function blocks(base: number) {
  const data = VertexData.CreateBox({ size: 1 });
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tint: number,
    angle = 0,
  ) {
    const start = positions.length / 3,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    const p = data.positions!,
      n = data.normals!;
    for (let i = 0; i < p.length; i += 3) {
      const u = p[i]! * w,
        v = p[i + 2]! * d;
      positions.push(x + u * cos - v * sin, y + p[i + 1]! * h, z + u * sin + v * cos);
      normals.push(n[i]! * cos - n[i + 2]! * sin, n[i + 1]!, n[i]! * sin + n[i + 2]! * cos);
      const k = n[i + 1] === 1 ? 1 : p[i + 1]! > 0 ? 0.87 : 0.65;
      colors.push(
        ((tint >> 16) * k) / 255,
        (((tint >> 8) & 255) * k) / 255,
        ((tint & 255) * k) / 255,
        1,
      );
    }
    for (const i of data.indices!) indices.push(start + i);
  }
  function finish(scene: Scene, name: string) {
    const mesh = new Mesh(name, scene);
    const v = new VertexData();
    Object.assign(v, { positions, normals, colors, indices });
    v.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.position.y = base;
    mesh.freezeWorldMatrix();
    return mesh;
  }
  return { box, finish };
}

function waterSurface(scene: Scene) {
  const material = new ShaderMaterial(
    'underground-water',
    scene,
    {
      vertexSource: `precision highp float;
 attribute vec3 position,normal;
 uniform mat4 worldViewProjection;
 varying vec3 p,n;
 void main(){p=position;n=normal;gl_Position=worldViewProjection*vec4(position,1.);}`,
      fragmentSource: `precision highp float;
 varying vec3 p,n;
 uniform float time;
 float hash(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
 float noise(vec2 p){
   vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
   return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
 }
 void main(){
   bool flatTop=abs(n.y)>.5;
   vec2 uv=flatTop?p.xz*.36+vec2(.052,-.08)*time:vec2((p.x+p.z)*2.6,p.y*.46+time*2.7);
   float a=noise(uv+noise(uv*1.5+time*.35))*.70+noise(uv*3.1)*.21+noise(uv*8.)*.09;
   vec3 col=mix(vec3(.015,.065,.12),vec3(.11,.88,.97),a*a*(flatTop?.46:1.55));
   gl_FragColor=vec4(col,1.);
 }`,
    },
    { attributes: ['position', 'normal'], uniforms: ['worldViewProjection', 'time'] },
  );
  return material;
}

export function buildTerraceScene(
  scene: Scene,
  stage: ReturnType<typeof createVoxelStage>,
  level: TerraceLevel,
  floor: TerraceLevel['floors'][number],
) {
  const { base, theme, bounds } = floor;
  const stone = blocks(base),
    light = blocks(base),
    water = blocks(base);
  const crypt = theme === 'crypt',
    ruined = theme === 'ruins';
  const b = stone.box,
    glow = light.box;
  const iron = 0x302937,
    basalt = crypt ? 0x47405c : ruined ? 0x575e4f : 0x35546a,
    brass = 0xb38b5d,
    gold = crypt ? 0xb897ff : ruined ? 0xffeb9b : 0x7adfff,
    cyan = 0x68fff4;
  let seed = level.plan.seed;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function ring(
    x: number,
    y: number,
    z: number,
    r: number,
    count: number,
    color: number,
    lit = false,
  ) {
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count;
      (lit ? glow : b)(
        x + Math.cos(a) * r,
        y,
        z + Math.sin(a) * r,
        0.105,
        0.032,
        (r * 6.23) / count,
        color,
        a,
      );
    }
  }
  function lantern(x: number, y: number, z: number, h: number, color: number) {
    b(x, y + 0.12, z, 0.68, 0.24, 0.68, iron);
    b(x, y + h / 2, z, 0.36, h, 0.36, basalt);
    b(x, y + h, z, 0.58, 0.14, 0.58, brass);
    glow(x, y + h + 0.32, z, 0.32, 0.52, 0.32, color);
    b(x, y + h + 0.62, z, 0.55, 0.13, 0.55, iron);
    b(x, y + h + 0.76, z, 0.27, 0.15, 0.27, brass);
  }
  const palette = ruined
    ? [0xaca78a, 0x899174, 0xa5a386, 0x9ca087, 0x7a8968]
    : !crypt
      ? [0x82a8bc, 0x6888a0, 0x6d8d9f, 0x96aab4, 0x758fa8]
      : [0x867f97, 0x978ea4, 0x77718a, 0x887e96, 0x746e80, 0x958da3];
  for (const slab of floor.tiles) {
    const t = { ...slab, from: slab.from - base, to: slab.to - base };
    const { x, z, width: w, depth: d, from: y, to, axis } = t;
    const alongX = axis === 'x',
      span = alongX ? d : w,
      len = alongX ? w : d;
    const run = (
      u: number,
      v: number,
      top: number,
      l: number,
      s: number,
      h: number,
      color: number,
      lit = false,
    ) => {
      (lit ? glow : b)(
        x + (alongX ? u : v),
        top - h / 2,
        z + (alongX ? v : u),
        alongX ? l : s,
        h,
        alongX ? s : l,
        color,
      );
    };
    if (t.kind === 'passage') {
      const steps = Math.ceil(Math.max(len, Math.abs(y - to) * 4));
      if (y === to)
        for (let k = 0; k < steps; k++) {
          const along = ((k + 0.5) / steps - 0.5) * len;
          for (const side of [-1, 1]) {
            run(along, side * (span / 2 + 0.2), 0.48, len / steps - 0.02, 0.46, 1.65, basalt);
            run(along, side * (span / 2 + 0.2), 0.57, len / steps - 0.01, 0.55, 0.09, iron);
          }
        }
      if (y !== to) {
        // A lintel and two illuminated jambs mark the shared cut between floors.
        const h = (y + to) / 2;
        const down = y < 0;
        const gem = down ? 0xffad48 : cyan;
        for (const side of [-1, 1]) {
          const px = x + side * (span / 2 + 0.24);
          b(px, h - 1.6, z, 0.82, 10.6, 1.6, basalt);
          for (let j = 0; j < 5; j++) b(px, h - 0.64 + j, z, 1.02, 0.16, 1.82, brass);
          glow(px, h + 1.66, z - 0.84, 0.19, 2.4, 0.15, gem);
          lantern(px, h + 3.68, z, 0.44, gem);
        }
        if (down) {
          // Recess the flight in a masonry well instead of ending it in open air.
          b(x, h - 2.9, z - 1.6, span + 2.2, 5.1, 2.1, iron);
          b(x, h - 0.41, z - 1.6, span + 1.6, 0.24, 1.9, 0x15141d);
          for (const side of [-1, 1]) {
            for (let j = 0; j < 5; j++) {
              const px = x + side * (span / 2 + 0.63);
              const pz = z + 1.4 + j * 0.98;
              b(px, h - 1.2, pz, 0.98, 8.35, 0.96, basalt);
              b(px, h + 3, pz, 1.1, 0.19, 0.95, iron);
              if (j % 2 === 0) glow(px, h + 3.13, pz, 0.34, 0.1, 0.38, gem);
            }
          }
        }
        if (!down) {
          // The stairs vanish into a black doorway in the north wall.
          b(x, h - 2, z + len * 0.145, span + 1, 12, 0.54, 0x110e1b);
          for (let side of [-1, 1])
            for (let i = 0; i < 4; i++) {
              b(
                x + side * (span / 2 - i * 0.31),
                h + 2.7 + i * 0.42,
                z + 0.55,
                0.85,
                0.58,
                1.84,
                basalt,
              );
            }
          b(x, h + 4.14, z + 0.55, span * 0.52, 0.52, 1.84, brass);
        }
        // Amber points to the descent, turquoise marks the return.
        for (let i = 0; i < 3; i++)
          for (const side of [-1, 1]) {
            const pz = z + (down ? 1 : -1) * (2 + i * 1.22);
            const height = h + ((pz - z) * (to - y)) / len;
            glow(
              x + side * 0.33,
              height + 0.14,
              pz,
              0.87,
              0.083,
              0.15,
              gem,
              side * (down ? 0.59 : -0.59),
            );
          }
      }
      for (let i = 0; i < steps; i++) {
        if (y !== to && ((y < 0 && i < steps * 0.38) || (to > 0 && i > steps * 0.62))) continue;
        const u = (i + 0.5) / steps,
          mid = (u - 0.5) * len,
          top = y + (to - y) * u;
        run(mid, 0, top - 0.12, len / steps, span, 1.13, iron);
        run(mid, 0, top, len / steps - 0.018, span - 0.1, 0.28, palette[i % 5]!);
        for (const side of [-1, 1]) {
          run(mid, side * (span / 2 - 0.11), top + 0.14, len / steps - 0.014, 0.24, 0.55, basalt);
          run(mid, side * (span / 2 - 0.35), top + 0.012, len / steps - 0.02, 0.055, 0.03, brass);
          if (i % 3 === 0)
            run(
              mid,
              side * (span / 2 - 0.11),
              top + 0.16,
              (len / steps) * 0.61,
              0.12,
              0.04,
              gold,
              true,
            );
        }
      }
      continue;
    }
    // Deep shafts, stepped corbels, warm copper string courses, individual flagstones.
    b(x, y - 1.15, z, w, 1.7, d, iron);
    b(x, y - 1.65, z, w + 0.14, 0.14, d + 0.14, brass);
    for (let i = 0; i < 3; i++)
      b(x, y - 2.1 - i * 0.46, z, w - 0.75 * i, 0.48, d - 0.75 * i, basalt);
    b(x, (y - 12) / 2, z, w - 2, y + 8, d - 2, iron);
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const px = x + i * (w / 2 - 0.91),
          pz = z + j * (d / 2 - 0.91);
        b(px, (y - 10) / 2 - 1, pz, 1.25, y + 8, 1.25, basalt);
        for (let k = 3; k < y + 9; k += 3) b(px, y - k, pz, 1.48, 0.27, 1.48, iron);
        lantern(
          x + i * (w / 2 - 0.36),
          y,
          z + j * (d / 2 - 0.36),
          t.kind === 'chamber' ? 1.8 : 0.74,
          t.kind === 'chamber' ? gold : cyan,
        );
      }
    for (let i = 0; i < w; i++)
      for (let j = 0; j < d; j++) {
        const edge = !i || !j || i === w - 1 || j === d - 1;
        const px = x - w / 2 + i + 0.5,
          pz = z - d / 2 + j + 0.5;
        b(
          px,
          y - 0.16,
          pz,
          0.977,
          0.32,
          0.977,
          edge
            ? crypt
              ? 0x716473
              : ruined
                ? 0x697553
                : 0x416682
            : palette[Math.floor(rand() * palette.length)]!,
        );
        if (edge && (i + j) % 2 === 0) b(px, y + 0.01, pz, 0.18, 0.025, 0.18, brass, Math.PI / 4);
        if (!edge && rand() < 0.26)
          b(px + 0.32, y + 0.006, pz + 0.27, 0.22, 0.014, 0.036, 0x665862, rand() - 0.5);
      }
    const radius = t.kind === 'chamber' ? w / 2 - 1.6 : 2.24;
    const site = level.template.spawnZones.find((zone) => zone.x === x && zone.z === z);
    if (site || t.kind === 'chamber') {
      const optional = site && level.template.exploration?.optionalSpawnZoneIds.includes(site.id);
      const tint = optional ? cyan : gold;
      const scale = t.kind === 'chamber' ? 2.2 : 1;
      for (const side of [-1, 1]) {
        for (const sign of [-1, 1]) {
          const a = (sign * side * Math.PI) / 4;
          b(
            x + 0.58 * side * scale,
            y + 0.019,
            z + 0.58 * sign * scale,
            1.76 * scale,
            0.033,
            0.25 * scale,
            iron,
            a,
          );
          glow(
            x + 0.58 * side * scale,
            y + 0.041,
            z + 0.58 * sign * scale,
            1.45 * scale,
            0.02,
            0.061 * scale,
            tint,
            a,
          );
        }
      }
      ring(x, y + 0.045, z, 0.62 * scale, 8, brass);
    }
    if (
      !site &&
      t.kind !== 'chamber' &&
      (x !== level.template.startPoint.x || z !== level.template.startPoint.z)
    ) {
      for (const side of [-1, 1])
        for (const sign of [-1, 1]) {
          b(
            x + side * 1.04,
            y + 0.012,
            z + sign * 1.04,
            2.96,
            0.025,
            0.13,
            basalt,
            (-side * sign * Math.PI) / 4,
          );
        }
      b(x, y + 0.014, z, 1.31, 0.026, 1.31, iron, Math.PI / 4);
      b(x, y + 0.033, z, 1.05, 0.021, 1.05, brass, Math.PI / 4);
      b(x, y + 0.05, z, 0.88, 0.025, 0.88, basalt, Math.PI / 4);
      continue;
    }
    ring(x, y + 0.01, z, radius, 48, iron);
    ring(x, y + 0.014, z, radius - 0.16, 48, brass);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        r = radius - 0.46;
      b(
        x + Math.cos(a) * r,
        y + 0.018,
        z + Math.sin(a) * r,
        0.31,
        0.035,
        0.31,
        iron,
        a + Math.PI / 4,
      );
      glow(
        x + Math.cos(a) * r,
        y + 0.04,
        z + Math.sin(a) * r,
        0.14,
        0.024,
        0.14,
        t.kind === 'chamber' ? gold : cyan,
        a + Math.PI / 4,
      );
    }
  }
  // Landmarks stand outside collision slabs, facing the approach.
  for (const [kind, x, z, y] of floor.landmarks) {
    if (kind === 'idol') {
      // Mask above the lip, with a split crown and inset eyes.
      b(x, y + 2.35, z + 0.52, 2.38, 2.55, 1.48, iron);
      for (const side of [-1, 1]) {
        b(x + side * 0.96, y + 2.32, z - 0.17, 0.54, 1.94, 0.76, basalt);
        b(x + side * 0.62, y + 2.56, z - 0.32, 0.91, 0.29, 0.45, brass);
        glow(x + side * 0.52, y + 2.23, z - 0.31, 0.51, 0.21, 0.23, gold);
        b(x + side * 0.43, y + 1.44, z - 0.36, 0.22, 0.71, 0.44, brass);
        b(x + side * 1.36, y + 3.46, z + 0.28, 0.5, 1.22, 0.55, brass);
        b(x + side * 1.55, y + 4.25, z + 0.28, 0.26, 0.56, 0.4, brass);
      }
      b(x, y + 2.36, z - 0.56, 0.41, 1.38, 0.42, basalt);
      glow(x, y + 3.14, z - 0.34, 0.32, 0.4, 0.32, cyan);
      b(x, y + 3.72, z + 0.32, 2.7, 0.28, 1.55, brass);
    } else if (kind === 'chapel') {
      for (let i = -1; i <= 1; i++) {
        const px = x + i * 1.9,
          h = i === 0 ? 5.1 : 3.88;
        b(px, (y + h - 10) / 2, z, 1.86, y + h + 10, 1.28, iron);
        for (let j = 0; j < 3; j++) {
          glow(px, y + 1.54 + j * 0.96, z - 0.65, 1.16, 0.89, 0.12, 0x3fabbf);
          b(px, y + h - 0.2 + j * 0.24, z, 2 - j * 0.5, 0.26, 1.46, basalt);
        }
        b(px, y + 2.51, z - 0.74, 0.11, 3.04, 0.15, brass);
        b(px, y + 0.42, z - 0.68, 1.62, 0.24, 0.64, brass);
        b(px + 0.89, y + 1.93, z - 0.68, 0.26, 4.55, 0.56, basalt);
        glow(px, y + 4, z - 0.73, 0.42, 0.49, 0.18, cyan);
      }
    } else {
      // Sealed burial niches, each with a carved lid and paired votive candles.
      b(x, -4.8, z, 1.98, 9.6, 6, basalt);
      for (const side of [-1, 1]) {
        const pz = z + 1.48 * side;
        b(x, 0.38, pz, 1.56, 0.76, 2.38, iron);
        b(x, 0.79, pz, 1.84, 0.22, 2.65, basalt);
        b(x, 0.96, pz, 1.62, 0.16, 2.36, 0x897f85);
        b(x, 1.08, pz, 0.19, 0.12, 1.7, brass);
        b(x, 1.08, pz + 0.31, 1.1, 0.12, 0.19, brass);
        b(x, 1.32, pz + 1.17, 1.43, 1.64, 0.27, basalt);
        b(x, 2.21, pz + 1.17, 0.97, 0.22, 0.29, basalt);
        for (const v of [-1, 1]) glow(x + v * 0.49, 1.22, pz - 0.88, 0.11, 0.44, 0.11, gold);
      }
    }
  }
  const { startPoint, exitPoint, arenaGates } = level.template;
  if (ruined) {
    // Walled garden with cypresses and a half-collapsed arcade over the moat.
    for (let i = 0; i < 18; i++) {
      const px = bounds.minX - 3 + rand() * (bounds.maxX - bounds.minX + 6);
      const pz = bounds.maxZ + 2 + rand() * 4;
      const h = 2 + rand() * 5;
      b(px, -3, pz, 1.2, 11, 1.2, 0x554535);
      for (let j = 0; j < 5; j++) {
        const w = 2.7 - j * 0.42;
        b(
          px,
          1.3 + (h * j) / 6,
          pz,
          w,
          h / 3,
          w,
          [0x233d33, 0x375837, 0x476a39, 0x668746, 0x91a554][j]!,
          i * 0.32,
        );
      }
    }
    for (let i = 0; i < 7; i++) {
      const px = bounds.minX + i * 4;
      b(px, -2, bounds.maxZ + 0.9, 1.4, 11, 1.3, basalt);
      b(px, 3.54, bounds.maxZ + 0.9, 1.78, 0.44, 1.68, brass);
      if (i !== 3 && i !== 6) b(px + 2, 3.9, bounds.maxZ + 0.9, 4.2, 0.56, 1.54, basalt);
    }
  }
  if (theme === 'cistern') {
    // Ribbed buttresses and horizontal pipes set the underground silhouette.
    for (const side of [-1, 1]) {
      const x = side < 0 ? bounds.minX - 2 : bounds.maxX + 2;
      for (let z = bounds.minZ; z < bounds.maxZ; z += 5) {
        b(x, -1, z, 1.85, 15, 2, basalt);
        b(x, 6.6, z, 2.12, 0.62, 2.3, brass);
        glow(x - side * 0.95, 2.64, z, 0.17, 5, 0.36, cyan);
        for (let i = 0; i < 2; i++) {
          b(x - side * 0.55, 4 + i * 1.25, z + 2.5, 1, 1, 5, iron);
          b(x - side * 0.55, 4 + i * 1.25, z + 2.5, 1.2, 1.2, 0.44, brass);
        }
      }
    }
  }
  const cx = (bounds.minX + bounds.maxX) / 2,
    cz = (bounds.minZ + bounds.maxZ) / 2;
  const width = bounds.maxX - bounds.minX,
    depth = bounds.maxZ - bounds.minZ;
  if (theme === 'cistern') water.box(cx, -9.6, cz, width + 400, 1, depth + 400, 0xffffff);
  else {
    // Uneven ground outside the nave, with stones, moss and sunken grave plots.
    b(cx, -8.7, cz, width + 400, 1, depth + 400, ruined ? 0x273128 : 0x151223);
    for (let x = bounds.minX - 28; x < bounds.maxX + 28; x += 3) {
      for (let z = bounds.minZ - 28; z < bounds.maxZ + 28; z += 3) {
        const h = ruined ? 2.45 + rand() * 0.45 : 1 + rand() * 0.19;
        const shade = ruined
          ? [0x44583b, 0x354932, 0x394834, 0x37422e]
          : [0x211c30, 0x242034, 0x292637, 0x292538];
        b(x, -8.5 + h / 2, z, 2.994, h, 2.994, shade[Math.floor(rand() * 4)]!);
        if (rand() < 0.43) {
          const count = ruined ? 6 : 3;
          for (let k = 0; k < count; k++) {
            const size = 0.12 + rand() * 0.45;
            b(
              x + rand() * 2 - 1,
              -8.5 + h + size * 0.22,
              z + rand() * 2 - 1,
              size,
              size * 0.8,
              size * 0.88,
              ruined ? 0x5c703f : 0x443c50,
              rand() * 3,
            );
          }
        }
      }
    }
  }
  // Water pours from the upper cisterns into the basin.
  for (const [x, z, y, w] of floor.falls) {
    b(x, (y - 9) / 2, z + 0.9, w + 1.6, y + 9, 1.65, iron);
    for (const side of [-1, 1]) {
      b(x + side * (w / 2 + 0.5), (y - 8) / 2, z + 0.26, 0.74, y + 10, 1.4, basalt);
      b(x + side * (w / 2 + 0.5), y + 0.86, z + 0.26, 0.96, 0.35, 1.6, brass);
      glow(x + side * (w / 2 + 0.5), y + 0.15, z - 0.47, 0.35, 0.36, 0.15, gold);
    }
    b(x, y + 1, z + 0.8, w + 0.2, 0.4, 1.3, basalt);
    for (let i = 0; i < 5; i++) {
      const px = x + ((i - 2) * w) / 5;
      b(px, y + 0.54, z + 0.08, w * 0.19, 0.93, 0.58, iron);
      b(px, y + 0.36, z - 0.23, w * 0.15, 0.15, 0.13, brass);
    }
    for (let side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const px = x + side * (w / 2 + 0.5);
        b(px, y - 0.8 - i * 2.7, z + 0.26, 0.91, 0.26, 1.54, brass);
        glow(px, y - 0.58 - i * 2.7, z - 0.48, 0.16, 0.17, 0.1, gold);
      }
    water.box(x, (y - 9) / 2, z - 0.32, w, y + 9, 0.91, 0xffffff);
    for (let i = 0; i < w * 3; i++) {
      const h = y + 9 - rand() * 3;
      water.box(
        x + (rand() - 0.5) * w,
        y - h / 2,
        z - 0.8,
        0.12 + rand() * 0.28,
        h,
        rand() * 0.45,
        0xffffff,
      );
    }
    for (let i = 0; i < 14; i++)
      glow(x + (rand() - 0.5) * (w + 1), -8.94, z - rand() * 2, 0.28, rand() * 0.58, 0.32, gold);
  }
  // Basalt columns beyond the route. Keep the near bank low for sight lines.
  for (let i = 0; i < 95; i++) {
    const x = cx + (rand() - 0.5) * (width + 36),
      z = cz + (rand() - 0.5) * (depth + 34);
    if (x > bounds.minX - 2 && x < bounds.maxX + 2 && z > bounds.minZ - 2 && z < bounds.maxZ + 2)
      continue;
    const height = rand() * (z > bounds.maxZ + 2 ? 17 : 6);
    for (let j = 0; j < 8; j++) {
      const h = 0.6 + height * (0.45 + rand() * 0.55);
      b(
        x + rand() * 3 - 1.5,
        h / 2 - 9.6,
        z + rand() * 3 - 1.5,
        1 + rand(),
        h,
        1 + rand(),
        j % 2 ? iron : basalt,
        rand(),
      );
    }
  }
  if (floor.index === 0) ring(startPoint.x, 0.026, startPoint.z, 1.16, 28, cyan, true);
  if (floor.tiles.some((t) => t.kind === 'chamber')) {
    const gate = arenaGates[0]!,
      y = 0;
    for (const side of [-1, 1]) {
      const z = gate.z + side * (gate.depth / 2 + 0.32);
      lantern(gate.x, y - 0.32, z, 3, gold);
      b(gate.x, y - 0.53, z, 0.9, 0.52, 1.4, iron);
    }

    // A stepped shrine marks the far side of the arena.
    for (let i = 0; i < 11; i++) {
      const x = exitPoint.x + 2.32,
        z = exitPoint.z + i - 5,
        h = 2 + Math.floor((5 - Math.abs(i - 5)) * 0.86);
      b(x, y + h / 2, z, 1.12, h, 0.97, basalt);
      b(x, y + h, z, 1.25, 0.25, 1.08, brass);
      glow(x - 0.58, y + h / 2, z, 0.12, h * 0.74, 0.16, gold);
    }
  }
  // The walls follow exposed tile edges. Low parapets on the camera side
  // preserve a sightline to the player. Openings use the same path widths as movement.
  for (const t of floor.tiles) {
    if (t.from !== t.to) continue;
    for (const axis of ['x', 'z'] as const)
      for (const side of [-1, 1]) {
        const alongX = axis === 'x';
        const len = alongX ? t.width : t.depth;
        const extent = alongX ? t.depth : t.width;
        const rear = alongX ? side > 0 : side < 0;
        for (let j = 0; j < len; j++) {
          const along = j - len / 2 + 0.5;
          const u = t.x + (alongX ? along : side * (extent / 2 + 0.1));
          const v = t.z + (alongX ? side * (extent / 2 + 0.1) : along);
          if (terraceAt(floor.tiles, u, v)) continue;
          const wall = (dy: number, w: number, h: number, d: number, tint: number, offset = 0) => {
            b(
              u + (alongX ? 0 : offset * side),
              dy,
              v + (alongX ? offset * side : 0),
              alongX ? w : d,
              h,
              alongX ? d : w,
              tint,
            );
          };
          const pillar = j % 4 === 0 || j === len - 1;
          const high = rear && t.kind !== 'passage';
          const rows = high ? (ruined ? 1 + Math.floor(rand() * 5) : crypt ? 6 : 4) : 1;
          wall(-0.55, 1, 1.2, 0.53, iron);
          for (let k = 0; k < rows; k++)
            wall(
              0.24 + 0.46 * k,
              0.986,
              0.445,
              0.53,
              rand() < 0.4 ? basalt : ruined ? 0x777862 : crypt ? 0x605872 : 0x48677a,
            );
          const top = rows * 0.46;
          wall(top + 0.08, 1, 0.17, 0.68, ruined ? 0x5c773b : basalt);
          if (pillar) {
            wall(top / 2, 0.56, top + 0.59, 0.81, basalt);
            wall(top + 0.38, 0.76, 0.19, 0.91, brass);
            if (high && !ruined) {
              wall(top + 0.78, 0.59, 0.65, 0.7, iron);
              glow(u, top + 1.16, v, 0.39, 0.2, 0.39, gold);
            }
          } else if (high && crypt && j % 4 === 2) {
            wall(1.63, 0.88, 2.18, 0.13, 0x43275e, -0.32);
            wall(1.82, 0.13, 1.25, 0.1, brass, -0.41);
            wall(2.07, 0.59, 0.13, 0.1, brass, -0.41);
          }
        }
      }
  }
  const mesh = stone.finish(scene, 'vault:masonry');
  const vertices = mesh.getVerticesData('position')!,
    colors = mesh.getVerticesData('color')!;
  for (let i = 0; i < vertices.length / 3; i++) {
    const x = vertices[3 * i]!,
      y = vertices[3 * i + 1]!,
      z = vertices[3 * i + 2]!;
    let bounce = 0;
    for (const [fx, fz, lip, w] of floor.falls) {
      bounce +=
        Math.max(
          0,
          1 - Math.hypot(Math.max(0, Math.abs(x - fx) - w / 2), Math.max(0, y - lip), z - fz) / 5,
        ) ** 2;
    }
    colors[4 * i + 2] = Math.min(1, colors[4 * i + 2]! + bounce * 0.6);
    colors[4 * i + 1] = Math.min(1, colors[4 * i + 1]! + bounce * 0.35);
  }
  mesh.setVerticesData('color', colors);
  const rock = new StandardMaterial('andesite', scene);
  rock.specularColor.set(0.06, 0.05, 0.06);
  mesh.material = rock;
  mesh.receiveShadows = true;
  stage.addMesh(mesh, false);
  const inlay = light.finish(scene, 'vault:inlay');
  const enamel = new StandardMaterial('vitreous', scene);
  enamel.disableLighting = true;
  enamel.emissiveColor.set(1, 1, 1);
  inlay.material = enamel;
  const meshes = [mesh, inlay];
  const flow = theme === 'cistern' ? waterSurface(scene) : undefined;
  if (flow) {
    const pool = water.finish(scene, 'vault:flow');
    pool.material = flow;
    meshes.push(pool);
  }
  return {
    floor,
    enable(on: boolean) {
      for (const m of meshes) m.setEnabled(on);
    },
    animate(seconds: number) {
      flow?.setFloat('time', seconds);
    },
  };
}
