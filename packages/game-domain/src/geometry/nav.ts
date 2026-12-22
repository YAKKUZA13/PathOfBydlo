import { clamp, type Vec2 } from '../contracts/core';
import { circleOverlapsObstacle, type Obstacle } from './primitives';
import { DynamicNavigationGrid } from '@voxkera/engine-terrain';

export interface NavBounds {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/**
 * Deterministic navigation grid for route hints, validation and authoring checks
 * (reachability of exit/arena/spawn zones, post-destruction passability).
 * Runtime movement uses analytic circle collision, never this grid.
 */
export class NavGrid {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  private readonly occupancy: DynamicNavigationGrid;
  /** Detached mask: mutating it cannot erase another obstacle's contribution. */
  get blocked(): Uint8Array {
    return this.occupancy.snapshot();
  }

  constructor(
    readonly bounds: NavBounds,
    cellSize: number,
    cols: number,
    rows: number,
    blocked: Uint8Array,
  ) {
    if (
      !Number.isFinite(cellSize) ||
      cellSize <= 0 ||
      !Object.values(bounds).every(Number.isFinite) ||
      bounds.maxX <= bounds.minX ||
      bounds.maxZ <= bounds.minZ
    )
      throw new RangeError('Invalid navigation grid bounds/cell size');
    this.cellSize = cellSize;
    this.cols = cols;
    this.rows = rows;
    this.occupancy = new DynamicNavigationGrid(cols, rows);
    if (blocked.length && blocked.length !== cols * rows)
      throw new RangeError('Navigation mask dimensions mismatch');
    if (blocked.length)
      this.occupancy.setBlockedCells(
        'base',
        [...blocked.keys()].filter((index) => blocked[index] !== 0),
      );
  }

  static build(
    bounds: NavBounds,
    cellSize: number,
    obstacles: readonly Obstacle[],
    agentRadius: number,
    extraBlocked?: (x: number, z: number) => boolean,
  ): NavGrid {
    const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
    const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cellSize));
    const nav = new NavGrid(bounds, cellSize, cols, rows, new Uint8Array(0));
    const staticCells: number[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = bounds.minX + (col + 0.5) * cellSize;
        const z = bounds.minZ + (row + 0.5) * cellSize;
        if (extraBlocked?.(x, z)) staticCells.push(row * cols + col);
      }
    }
    nav.occupancy.setBlockedCells('extra', staticCells);
    for (const obstacle of obstacles) nav.setObstacleBlocked(obstacle, true, agentRadius);
    return nav;
  }

  private index(col: number, row: number): number {
    return row * this.cols + col;
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
  }

  isBlockedCell(col: number, row: number): boolean {
    if (!this.inBounds(col, row)) return true;
    return this.occupancy.isBlocked(col, row);
  }

  worldToCell(x: number, z: number): { col: number; row: number } {
    const col = clamp(Math.floor((x - this.bounds.minX) / this.cellSize), 0, this.cols - 1);
    const row = clamp(Math.floor((z - this.bounds.minZ) / this.cellSize), 0, this.rows - 1);
    return { col, row };
  }

  cellCenter(col: number, row: number): { x: number; z: number } {
    return {
      x: this.bounds.minX + (col + 0.5) * this.cellSize,
      z: this.bounds.minZ + (row + 0.5) * this.cellSize,
    };
  }

  /** Nearest walkable cell to a world point (spiral search, deterministic). */
  nearestWalkable(x: number, z: number, maxRing = 12): { col: number; row: number } | null {
    const origin = this.worldToCell(x, z);
    if (!this.isBlockedCell(origin.col, origin.row)) return origin;
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dc = -ring; dc <= ring; dc++) {
        for (let dr = -ring; dr <= ring; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
          const col = origin.col + dc;
          const row = origin.row + dr;
          if (!this.isBlockedCell(col, row)) return { col, row };
        }
      }
    }
    return null;
  }

  /** Stable cardinal path for route hints and offline validation. */
  pathBetween(from: Vec2, to: Vec2): Vec2[] {
    const start = this.nearestWalkable(from.x, from.z),
      goal = this.nearestWalkable(to.x, to.z);
    if (!start || !goal) return [];
    const s = start.row * this.cols + start.col,
      g = goal.row * this.cols + goal.col,
      previous = new Int32Array(this.cols * this.rows).fill(-1),
      queue = [s];
    previous[s] = s;
    for (let head = 0; head < queue.length && previous[g] === -1; head++) {
      const id = queue[head]!,
        c = id % this.cols,
        r = Math.floor(id / this.cols);
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nc = c + dc,
          nr = r + dr,
          n = nr * this.cols + nc;
        if (!this.inBounds(nc, nr) || this.isBlockedCell(nc, nr) || previous[n] !== -1) continue;
        previous[n] = id;
        queue.push(n);
      }
    }
    if (previous[g] === -1) return [];
    const path: Vec2[] = [];
    for (let id = g; id !== s; id = previous[id]!)
      path.push(this.cellCenter(id % this.cols, Math.floor(id / this.cols)));
    return path.reverse();
  }

  /** BFS reachable mask from a world point. */
  reachableFrom(x: number, z: number): Uint8Array {
    const mask = new Uint8Array(this.cols * this.rows);
    const start = this.nearestWalkable(x, z);
    if (!start) return mask;
    const queue: number[] = [this.index(start.col, start.row)];
    mask[queue[0]!] = 1;
    let head = 0;
    while (head < queue.length) {
      const current = queue[head++]!;
      const col = current % this.cols;
      const row = Math.floor(current / this.cols);
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          if (dc === 0 && dr === 0) continue;
          const nc = col + dc;
          const nr = row + dr;
          if (!this.inBounds(nc, nr)) continue;
          if (this.isBlockedCell(nc, nr)) continue;
          // No diagonal corner cutting.
          if (dc !== 0 && dr !== 0) {
            if (this.isBlockedCell(col + dc, row) || this.isBlockedCell(col, row + dr)) continue;
          }
          const next = this.index(nc, nr);
          if (mask[next] === 1) continue;
          mask[next] = 1;
          queue.push(next);
        }
      }
    }
    return mask;
  }

  isReachable(mask: Uint8Array, x: number, z: number): boolean {
    const cell = this.nearestWalkable(x, z);
    if (!cell) return false;
    return mask[this.index(cell.col, cell.row)] === 1;
  }

  /** Nearest reachable point to a target, used to test "can I stand there". */
  isPointReachable(mask: Uint8Array, x: number, z: number, toleranceCells = 2): boolean {
    const origin = this.worldToCell(x, z);
    if (this.isReachable(mask, x, z)) return true;
    for (let ring = 1; ring <= toleranceCells; ring++) {
      for (let dc = -ring; dc <= ring; dc++) {
        for (let dr = -ring; dr <= ring; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
          const col = origin.col + dc;
          const row = origin.row + dr;
          if (this.isBlockedCell(col, row)) continue;
          if (mask[this.index(col, row)] === 1) return true;
        }
      }
    }
    return false;
  }

  setObstacleBlocked(obstacle: Obstacle, blocked: boolean, agentRadius: number): void {
    if (!Number.isFinite(agentRadius) || agentRadius < 0)
      throw new RangeError('Invalid navigation agent radius');
    const owner = `obstacle:${obstacle.id}`;
    if (!blocked || obstacle.broken || !obstacle.blocksNav) {
      this.occupancy.removeOwner(owner);
      return;
    }
    const minX = obstacle.kind === 'circle' ? obstacle.x - obstacle.radius : obstacle.minX;
    const maxX = obstacle.kind === 'circle' ? obstacle.x + obstacle.radius : obstacle.maxX;
    const minZ = obstacle.kind === 'circle' ? obstacle.z - obstacle.radius : obstacle.minZ;
    const maxZ = obstacle.kind === 'circle' ? obstacle.z + obstacle.radius : obstacle.maxZ;
    const cells: number[] = [];
    const minCol = clamp(
      Math.floor((minX - agentRadius - this.bounds.minX) / this.cellSize),
      0,
      this.cols - 1,
    );
    const maxCol = clamp(
      Math.floor((maxX + agentRadius - this.bounds.minX) / this.cellSize),
      0,
      this.cols - 1,
    );
    const minRow = clamp(
      Math.floor((minZ - agentRadius - this.bounds.minZ) / this.cellSize),
      0,
      this.rows - 1,
    );
    const maxRow = clamp(
      Math.floor((maxZ + agentRadius - this.bounds.minZ) / this.cellSize),
      0,
      this.rows - 1,
    );
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const center = this.cellCenter(col, row);
        const overlaps = circleOverlapsObstacle(center.x, center.z, agentRadius, {
          ...obstacle,
          broken: false,
        });
        if (overlaps) cells.push(this.index(col, row));
      }
    }
    this.occupancy.setBlockedCells(owner, cells);
  }
}
