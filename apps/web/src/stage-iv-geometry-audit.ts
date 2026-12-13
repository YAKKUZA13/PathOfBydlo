import { Ray } from '@babylonjs/core/Culling/ray.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';

type CpuSource = NonNullable<ReturnType<VertexBuffer['getData']>>;
const ownerKey = '__stageIvR12GeometryOwners';
const immutableKinds = [VertexBuffer.PositionKind, VertexBuffer.NormalKind, VertexBuffer.ColorKind] as const;

function category(names: string[]) {
  if (names.some(name => name.startsWith('architecture:paving-'))) return 'architecturePaving';
  if (names.some(name => name.startsWith('architecture:masonry-'))) return 'architectureWalls';
  if (names.some(name => name.startsWith('architecture:'))) return 'architectureOther';
  if (names.some(name => name.startsWith('terrain-patch-'))) return 'terrainEdits';
  if (names.some(name => name.startsWith('prefab:'))) return 'prefabs';
  if (names.some(name => name.startsWith('packed:'))) return 'packedCharacter';
  if (names.some(name => name.startsWith('character-template:'))) return 'characterTemplate';
  return 'other';
}

function formatBits(source: CpuSource, sizing: 'f32' | 'u16' | 'u32') {
  if (sizing === 'f32') return new Uint8Array(Float32Array.from(source as ArrayLike<number>).buffer);
  if (sizing === 'u16') return new Uint8Array(Uint16Array.from(source as ArrayLike<number>).buffer);
  return new Uint8Array(Uint32Array.from(source as ArrayLike<number>).buffer);
}

async function hashBits(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function auditGeometryOwners(scene: Scene, pin = false) {
  const groups: Record<string, { geometryCount: number; cpuNumberArrays: number; cpuNumberElements: number;
    cpuTypedViews: number; cpuTypedViewBytes: number; uniqueCpuBackingBytes: number; logicalWebGLBytes: number }> = {};
  const cpuOwners: Record<string, object[]> = {};
  const unique = new Set<object>(), buffers = new Set<object>();
  const large: { mesh: string; group: string; kind: string; components: number }[] = [];
  const rubble = [];
  let firstRubble: readonly (ArrayLike<number> | null)[] | undefined;
  for (const geometry of scene.geometries) {
    const names = geometry.meshes.map(mesh => mesh.name);
    const group = category(names);
    const total = groups[group] ??= { geometryCount: 0, cpuNumberArrays: 0, cpuNumberElements: 0,
      cpuTypedViews: 0, cpuTypedViewBytes: 0, uniqueCpuBackingBytes: 0, logicalWebGLBytes: 0 };
    const tally = (kind: string, data: CpuSource | null, gpu: object | null | undefined, width: number) => {
      if (!data) return;
      if (ArrayBuffer.isView(data)) {
        total.cpuTypedViews++;
        total.cpuTypedViewBytes += data.byteLength;
        if (!unique.has(data.buffer)) total.uniqueCpuBackingBytes += data.buffer.byteLength;
        unique.add(data.buffer);
      } else if (data instanceof ArrayBuffer) {
        if (!unique.has(data)) total.uniqueCpuBackingBytes += data.byteLength;
        unique.add(data);
      } else {
        if (!unique.has(data)) {
          total.cpuNumberArrays++;
          total.cpuNumberElements += data.length;
          large.push({ mesh: names[0] ?? '?', group, kind, components: data.length });
        }
        unique.add(data);
      }
      if (pin) (cpuOwners[group] ??= []).push(data);
      if (gpu && !buffers.has(gpu)) {
        buffers.add(gpu);
        total.logicalWebGLBytes += Array.isArray(data) ? data.length * width : data.byteLength;
      }
    };
    total.geometryCount++;
    const indexBuffer = geometry.getIndexBuffer();
    for (const [kind, vertex] of Object.entries(geometry.getVertexBuffers() ?? {})) {
      if (vertex) tally(kind, vertex.getData(), vertex.getBuffer(), 4);
    }
    tally('indices', geometry.getIndices(), indexBuffer, indexBuffer?.is32Bits ? 4 : 2);
    if (names.some(name => name.startsWith('prefab:crypt-rubble'))) {
      const positions = geometry.getVerticesData(VertexBuffer.PositionKind);
      const indices = geometry.getIndices();
      const matrix = geometry.getVertexBuffer('world0')?.getData();
      const staticData = [...immutableKinds.map(kind => geometry.getVerticesData(kind)), indices];
      firstRubble ??= staticData;
      const identicalStaticData = staticData.every((data, kind) => {
        const reference = firstRubble![kind];
        if (!data || !reference || data.length !== reference.length) return data === reference;
        for (let i = 0; i < data.length; i++) if (!Object.is(data[i], reference[i])) return false;
        return true;
      });
      rubble.push({ names, staticComponents: positions?.length ?? 0, indices: indices?.length ?? 0,
        identicalStaticData, logicalStaticWebGLBytes: staticData.reduce((sum, data, kind) =>
          sum + (data?.length ?? 0) * (kind !== immutableKinds.length || indexBuffer?.is32Bits ? 4 : 2), 0),
        cpuMatrixBytes: matrix && !Array.isArray(matrix) ? matrix.byteLength : null });
    }
  }
  if (pin) Object.assign(window, { [ownerKey]: cpuOwners });
  return { groups, largestNumberArrays: large.sort((a, b) => b.components - a.components).slice(0, 15), rubble };
}

export function dropGeometryAuditOwners() {
  Reflect.deleteProperty(window, ownerKey);
}

export async function proofGeometry(scene: Scene, canvas: HTMLCanvasElement) {
  const sources = scene.geometries.filter(geometry => geometry.meshes.some(mesh => mesh.name.startsWith('architecture:')));
  const families: Record<string, unknown[]> = {};
  for (const geometry of sources) {
    const mesh = geometry.meshes[0]!;
    const indices = geometry.getIndices()!;
    const [positions, normals, colors, indexHash] = await Promise.all([
      ...immutableKinds.map(kind => hashBits(formatBits(geometry.getVertexBuffer(kind)!.getData()!, 'f32'))),
      hashBits(formatBits(indices, geometry.getIndexBuffer()?.is32Bits ? 'u32' : 'u16')),
    ]);
    const box = mesh.getBoundingInfo().boundingBox;
    const cell = category([mesh.name]);
    (families[cell] ??= []).push([mesh.name, positions, normals, colors, indexHash, mesh.receiveShadows,
      mesh.isPickable, box.minimum.asArray().concat(box.maximum.asArray())]);
  }
  const mesh = scene.meshes.find(item => item.name.startsWith('architecture:paving-'));
  if (!mesh) throw new Error('Expected rendered architecture paving');
  const indices = mesh.getIndices()!, positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const point = (index: number) => Vector3.FromArray(positions, indices[index]! * 3);
  const a = point(0), b = point(1), c = point(2);
  const center = a.add(b).addInPlace(c).scaleInPlace(1 / 3);
  const normal = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
  const ray = new Ray(center.add(normal.scale(.1)), normal.negate(), .2);
  const pick = mesh.intersects(ray);
  if (!pick.hit) throw new Error('Expected exact CPU triangle pick on the selected tile');
  const gl = canvas.getContext('webgl2');
  if (!gl) throw new Error('Expected actual Babylon WebGL2 buffers');
  const geometry = (mesh as Mesh).geometry!;
  const sourcesToRead = immutableKinds.map(kind => ([kind, geometry.getVertexBuffer(kind)!.getBuffer(),
    geometry.getVertexBuffer(kind)!.getData()!, 'f32'] as const));
  const index = geometry.getIndexBuffer()!;
  const parts = [...sourcesToRead, ['indices', index, indices, index.is32Bits ? 'u32' : 'u16'] as const];
  const gpu = {};
  const priorErrors = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    const error = gl.getError();
    if (error === gl.NO_ERROR) break;
    priorErrors.push(error);
  }
  const previous = gl.getParameter(gl.COPY_READ_BUFFER_BINDING) as WebGLBuffer | null;
  for (const [kind, buffer, source, width] of parts) {
    const expected = formatBits(source, width);
    const actual = new Uint8Array(expected.byteLength);
    const view = buffer?.underlyingResource as WebGLBuffer | undefined;
    if (!view || !gl.isBuffer(view)) throw new Error(`Babylon GPU buffer for ${kind} was not rebuilt`);
    try {
      gl.bindBuffer(gl.COPY_READ_BUFFER, view);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, actual);
      const readError = gl.getError(), firstMismatch = actual.findIndex((value, i) => value !== expected[i]);
      if (readError !== gl.NO_ERROR || firstMismatch !== -1)
        throw new Error(JSON.stringify({ kind, readError, priorErrors, firstMismatch,
          expected: expected[firstMismatch], actual: actual[firstMismatch] }));
    } finally { gl.bindBuffer(gl.COPY_READ_BUFFER, previous); }
    Object.assign(gpu, { [kind]: { bytes: actual.byteLength, sha256: await hashBits(actual) } });
  }
  return {
    digest: await hashBits(new TextEncoder().encode(JSON.stringify(families))),
    meshCounts: Object.fromEntries(Object.entries(families).map(([name, meshes]) => [name, meshes.length])),
    pick: { mesh: mesh.name, face: pick.faceId, distance: pick.distance, point: pick.pickedPoint?.asArray() },
    gpuSample: gpu,
    glErrorsBeforeGpuSample: priorErrors,
  };
}

export async function recoverGeometry(scene: Scene, canvas: HTMLCanvasElement) {
  const engine = scene.getEngine();
  const gl = canvas.getContext('webgl2');
  const extension = gl?.getExtension('WEBGL_lose_context');
  if (!gl || !extension) return { supported: false };
  const lost = new Promise<void>(resolve => engine.onContextLostObservable.addOnce(() => resolve()));
  extension.loseContext();
  await lost;
  await new Promise(resolve => setTimeout(resolve, 1100));
  const restored = new Promise<void>(resolve => engine.onContextRestoredObservable.addOnce(() => resolve()));
  extension.restoreContext();
  await restored;
  const drawBefore = scene.getFrameId();
  scene.render();
  return { supported: true, contextLost: gl.isContextLost(), drawBefore, drawAfter: scene.getFrameId() };
}
