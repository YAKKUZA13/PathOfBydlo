import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Frustum } from '@babylonjs/core/Maths/math.frustum.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';

async function digest(data: ArrayBuffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Observable per-tile CPU views and the equivalent WebGL attribute/index layout. */
export async function inspectPaving(scene: Scene, canvas: HTMLCanvasElement) {
  const camera = scene.activeCamera!;
  const planes = Frustum.GetPlanes(camera.getViewMatrix().multiply(camera.getProjectionMatrix()));
  const meshes = scene.meshes.filter(mesh => mesh.name.startsWith('architecture:paving-')) as Mesh[];
  let numberElements = 0, backingBytes = 0, logicalGpuBytes = 0;
  const backings = new Set<ArrayBufferLike>();
  const visible = [];
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    if (!geometry) continue;
    const kinds = [VertexBuffer.PositionKind, VertexBuffer.NormalKind, VertexBuffer.ColorKind];
    const indexSize = geometry.getIndexBuffer()?.is32Bits ? 4 : 2;
    const arrays = [...kinds.map(kind => geometry.getVerticesData(kind)!), geometry.getIndices()!];
    for (const [index, data] of arrays.entries()) {
      logicalGpuBytes += data.length * (index < kinds.length ? 4 : indexSize);
      if (ArrayBuffer.isView(data)) {
        if (!backings.has(data.buffer)) backingBytes += data.buffer.byteLength;
        backings.add(data.buffer);
      } else numberElements += data.length;
    }
    if (!mesh.isEnabled() || !mesh.isInFrustum(planes)) continue;
    const hashes = await Promise.all(arrays.map((data, index) => digest(index < kinds.length
      ? Float32Array.from(data).buffer : indexSize === 4 ? Uint32Array.from(data).buffer : Uint16Array.from(data).buffer)));
    visible.push({ name: mesh.name, hashes, pickable: mesh.isPickable, receivesShadows: mesh.receiveShadows,
      indexSize, bounds: mesh.getBoundingInfo().boundingBox.minimum.asArray()
        .concat(mesh.getBoundingInfo().boundingBox.maximum.asArray()) });
  }
  visible.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const first = visible[0];
  const gpuSample = first ? await inspectUploadedTile(meshes.find(mesh => mesh.name === first.name)!, canvas) : null;
  return { residentMeshes: meshes.length, numberElements, backingBytes, logicalGpuBytes, visible, gpuSample };
}

async function inspectUploadedTile(mesh: Mesh, canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2');
  if (!gl) throw new Error('Paving upload proof requires WebGL2');
  const geometry = mesh.geometry!;
  const kinds = [VertexBuffer.PositionKind, VertexBuffer.NormalKind, VertexBuffer.ColorKind];
  const index = geometry.getIndexBuffer()!;
  const width = index.is32Bits ? 4 : 2;
  const channels = [...kinds.map(kind => {
    const vertex = geometry.getVertexBuffer(kind)!;
    return { buffer: vertex.getBuffer(), bytes: geometry.getVerticesData(kind)!.length * 4 };
  }), { buffer: index, bytes: geometry.getIndices()!.length * width }];
  for (let attempt = 0; attempt < 8 && gl.getError() !== gl.NO_ERROR; attempt++) { /* discard earlier draw errors */ }
  const previous = gl.getParameter(gl.COPY_READ_BUFFER_BINDING) as WebGLBuffer | null;
  try {
    const hashes = [];
    for (const { buffer, bytes } of channels) {
      const resource = buffer?.underlyingResource as WebGLBuffer | undefined;
      if (!resource || !gl.isBuffer(resource)) throw new Error('Pavement mesh has no live WebGL buffer');
      gl.bindBuffer(gl.COPY_READ_BUFFER, resource);
      const data = new Uint8Array(bytes);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Pavement WebGL readback failed');
      hashes.push(await digest(data.buffer));
    }
    return { name: mesh.name, hashes };
  } finally { gl.bindBuffer(gl.COPY_READ_BUFFER, previous); }
}
