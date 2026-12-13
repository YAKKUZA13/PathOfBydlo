import { Camera } from '@babylonjs/core/Cameras/camera.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Frustum } from '@babylonjs/core/Maths/math.frustum.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';

type Weight = { cpuBytes: number; gpuBytes: number; stagingBytes: number };
type PreparedTile = Weight & { publish(): Mesh | undefined };
export type PavingTile = {
  key: string;
  column: number;
  row: number;
  prepare(): PreparedTile;
};
type Page = Omit<Weight, 'stagingBytes'> & { mesh: Mesh | undefined; used: number; pinned: boolean; prefetched: boolean };
export type PavingResidencyOptions = { maxPages: number; maxBytes: number; logicalCopies?: 1 | 10 };

// Paving is non-pickable, does not cast shadows, and can overhang the section
// slightly (wear strips and floor patina). Include a one-unit tile collar.
const width = 10, collar = 1;

/** Owns the pavement meshes and their stage registrations while the scene is live. */
export function createPavingResidency(sources: readonly PavingTile[], floorY: number, limits: PavingResidencyOptions) {
  if (!Number.isSafeInteger(limits.maxPages) || limits.maxPages < 1 ||
      !Number.isSafeInteger(limits.maxBytes) || limits.maxBytes < 1) throw new RangeError('Invalid pavement residency limits');
  const pages = new Map<string, Page>();
  const weights = new Map<string, number>();
  const required = new Set<string>();
  const transform = Matrix.Identity();
  const planes = Frustum.GetPlanes(transform);
  const cullingExcess = planes.map(() => 0);
  const half = width / 2 + collar;
  const diagonalSide = Math.hypot(half, collar);
  const diagonalGround = Math.hypot(half, half);
  const diagonalAll = Math.hypot(half, collar, half);
  let closed = false, stamp = 0, cpuBytes = 0, gpuBytes = 0, peakBytes = 0, peakStagingBytes = 0;
  let builds = 0, coldBuilds = 0, evictions = 0, fallbackLoads = 0, prefetchBuilds = 0;
  let prefetchHits = 0, warmHits = 0, visiblePages = 0;

  function intersects(source: PavingTile, margin: number) {
    const minX = source.column * width - margin, maxX = minX + width + 2 * margin;
    const minZ = source.row * width - margin, maxZ = minZ + width + 2 * margin;
    for (const [index, { normal, d }] of planes.entries()) {
      const x = normal.x < 0 ? minX : maxX;
      const y = normal.y < 0 ? floorY - margin : floorY + margin;
      const z = normal.z < 0 ? minZ : maxZ;
      if (normal.x * x + normal.y * y + normal.z * z + d + cullingExcess[index]! < 0) return false;
    }
    return true;
  }

  function free(key: string, page: Page) {
    page.mesh?.dispose(false, false);
    pages.delete(key);
    cpuBytes -= page.cpuBytes;
    gpuBytes -= page.gpuBytes;
  }

  function makeRoom(extraPages: number, bytes: number) {
    if (extraPages > limits.maxPages || bytes > limits.maxBytes) return false;
    if (pages.size + extraPages <= limits.maxPages && cpuBytes + gpuBytes + bytes <= limits.maxBytes) return true;
    let pins = 0, bytesPinned = 0;
    for (const page of pages.values()) {
      if (!page.pinned) continue;
      pins++;
      bytesPinned += page.cpuBytes + page.gpuBytes;
    }
    if (pins + extraPages > limits.maxPages || bytesPinned + bytes > limits.maxBytes) return false;
    while (pages.size + extraPages > limits.maxPages || cpuBytes + gpuBytes + bytes > limits.maxBytes) {
      let victim: [string, Page] | undefined;
      for (const entry of pages) {
        if (!entry[1].pinned && (!victim || entry[1].used < victim[1].used)) victim = entry;
      }
      if (!victim) return false;
      free(...victim);
      evictions++;
    }
    return true;
  }

  function load(source: PavingTile, required: boolean) {
    const knownBytes = weights.get(source.key);
    if (!required && knownBytes !== undefined && !makeRoom(1, knownBytes)) return;
    const prepared = source.prepare();
    peakStagingBytes = Math.max(peakStagingBytes, prepared.stagingBytes);
    const bytes = prepared.cpuBytes + prepared.gpuBytes;
    weights.set(source.key, bytes);
    const fits = makeRoom(1, bytes);
    if (!fits && !required) return;
    // Visible coverage takes precedence if a fixed budget cannot fit the viewport.
    // This counted fallback keeps only required leases and stops all prefetch work.
    if (!fits) {
      fallbackLoads++;
      for (const [key, page] of pages) if (!page.pinned) {
        free(key, page);
        evictions++;
      }
    }
    const mesh = prepared.publish();
    mesh?.setEnabled(required);
    const page: Page = { mesh, cpuBytes: prepared.cpuBytes, gpuBytes: prepared.gpuBytes,
      pinned: required, prefetched: !required, used: ++stamp };
    pages.set(source.key, page);
    cpuBytes += page.cpuBytes;
    gpuBytes += page.gpuBytes;
    peakBytes = Math.max(peakBytes, cpuBytes + gpuBytes);
    builds++;
    if (required) coldBuilds++;
    else prefetchBuilds++;
  }

  function update(camera: Camera, focus: Readonly<{ x: number; z: number }>) {
    if (closed) return;
    camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), transform);
    Frustum.GetPlanesToRef(transform, planes);
    // Babylon Mesh defaults to sphere-only culling. Consider any mesh AABB
    // contained in the tile collar, including a partial tile at the world edge.
    // The excess of its sphere support over its AABB support is convex in the
    // three unknown half-extents, so checking the eight extreme spans suffices.
    for (const [index, { normal }] of planes.entries()) {
      const x = Math.abs(normal.x) * half, y = Math.abs(normal.y) * collar, z = Math.abs(normal.z) * half;
      cullingExcess[index] = Math.max(0, half - x, collar - y, half - z, diagonalSide - x - y,
        diagonalSide - y - z, diagonalGround - x - z, diagonalAll - x - y - z);
    }
    const safeFrustum = camera.mode === Camera.ORTHOGRAPHIC_CAMERA && transform.m.every(Number.isFinite);
    required.clear();
    let hint: PavingTile | undefined, nearest = Infinity, nearbyRetained = 0;
    for (const source of sources) {
      if (!safeFrustum || intersects(source, collar)) {
        required.add(source.key);
      } else if (intersects(source, collar + width)) {
        if (pages.has(source.key)) nearbyRetained++;
        else {
          const dx = (source.column + .5) * width - focus.x;
          const dz = (source.row + .5) * width - focus.z;
          const distance = dx * dx + dz * dz;
          if (distance < nearest) {
            nearest = distance;
            hint = source;
          }
        }
      }
    }
    visiblePages = required.size;
    // Mark all existing required pages before eviction so warming or a cold page
    // cannot retire a page that will be drawn by this same submission.
    for (const [key, page] of pages) {
      const pinned = required.has(key);
      if (pinned === page.pinned) continue;
      page.pinned = pinned;
      page.used = ++stamp;
      page.mesh?.setEnabled(pinned);
      if (pinned) {
        if (page.prefetched) prefetchHits++;
        else warmHits++;
        page.prefetched = false;
      }
    }
    for (const source of sources) {
      if (required.has(source.key) && !pages.has(source.key)) load(source, true);
    }
    if (makeRoom(0, 0) && hint && nearbyRetained < 6) load(hint, false);
  }

  return {
    update,
    stats() {
      return { totalPages: sources.length, residentPages: pages.size, visiblePages, cpuBytes, gpuBytes, peakBytes,
        peakStagingBytes, builds, coldBuilds, evictions, fallbackLoads, prefetchBuilds, prefetchHits, warmHits, closed,
        limits };
    },
    close() {
      if (closed) return;
      closed = true;
      for (const [key, page] of pages) free(key, page);
      visiblePages = 0;
    },
  };
}
