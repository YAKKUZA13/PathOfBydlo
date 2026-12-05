import { Rng } from '@arpg/game-domain';

type Point = { x: number; z: number };
type Edge = readonly [from: number, to: number];
type Room = Point & { width: number; depth: number };

const neighbors = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Empty circumcircles define the Delaunay edges. There are at most nine centers. */
function triangulate(rooms: readonly Room[]): Edge[] {
  // Deterministic sub-tile perturbation resolves aligned and cocircular lattice positions.
  const centers = rooms.map(({ x, z }, i) => ({ x: x + i * i * 0.001, z: z + i * i * i * 0.0001 }));
  const edges = new Map<string, Edge>();
  for (let i = 0; i < centers.length; i++) {
    const a = centers[i]!;
    for (let j = i + 1; j < centers.length; j++) {
      const b = centers[j]!;
      for (let k = j + 1; k < centers.length; k++) {
        const c = centers[k]!;
        const bx = b.x - a.x,
          bz = b.z - a.z,
          cx = c.x - a.x,
          cz = c.z - a.z;
        const determinant = 2 * (bx * cz - bz * cx);
        if (Math.abs(determinant) < 1e-10) continue;
        const b2 = bx * bx + bz * bz,
          c2 = cx * cx + cz * cz;
        const x = (cz * b2 - bz * c2) / determinant;
        const z = (bx * c2 - cx * b2) / determinant;
        const radius2 = x * x + z * z;
        if (
          centers.some(
            (p, m) =>
              m !== i &&
              m !== j &&
              m !== k &&
              (p.x - a.x - x) ** 2 + (p.z - a.z - z) ** 2 < radius2 - 1e-7,
          )
        )
          continue;
        edges.set(`${i}:${j}`, [i, j]);
        edges.set(`${i}:${k}`, [i, k]);
        edges.set(`${j}:${k}`, [j, k]);
      }
    }
  }
  return [...edges.values()];
}

/** Select the shortest Delaunay chain that visits each room once. */
function orderedRoutes(rooms: readonly Room[]): number[][] {
  const links = rooms.map(() => [] as { room: number; distance: number }[]);
  for (const [a, b] of triangulate(rooms)) {
    const distance = Math.hypot(rooms[a]!.x - rooms[b]!.x, rooms[a]!.z - rooms[b]!.z);
    links[a]!.push({ room: b, distance });
    links[b]!.push({ room: a, distance });
  }
  const routes: { order: number[]; distance: number }[] = [];
  const visit = (order: number[], used: number, distance: number) => {
    const last = order[order.length - 1]!;
    if (order.length === rooms.length) {
      routes.push({ order, distance });
      return;
    }
    for (const link of links[last]!) {
      const bit = 1 << link.room;
      if (!(used & bit)) visit([...order, link.room], used | bit, distance + link.distance);
    }
  };
  rooms.forEach((_, room) => visit([room], 1 << room, 0));
  return routes.sort((a, b) => a.distance - b.distance).map((route) => route.order);
}

/** Four-neighbor A* with clearance for the corridor walls and neighboring rooms. */
function corridor(
  columns: number,
  rows: number,
  ownership: Int8Array,
  carved: Uint8Array,
  rooms: readonly Room[],
  [from, to]: Edge,
  radius: number,
): number[] | undefined {
  const start = rooms[from]!,
    target = rooms[to]!;
  const index = (x: number, z: number) => z * columns + x;
  const first = index(start.x, start.z),
    last = index(target.x, target.z);
  const parent = new Int32Array(ownership.length).fill(-1);
  const cost = new Float64Array(ownership.length).fill(Infinity);
  const priority = new Float64Array(ownership.length).fill(Infinity);
  const open = new Set([first]);
  const clearance = new Uint8Array(ownership.length);
  const canCarve = (x: number, z: number) => {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tile = index(x + dx, z + dz);
        const owner = ownership[tile]!;
        if (owner === from || owner === to) continue;
        if (owner !== -1 || carved[tile]) return false;
        for (const [sx, sz] of neighbors) {
          const neighbor = index(x + dx + sx, z + dz + sz);
          const other = ownership[neighbor]!;
          if (carved[neighbor] || (other !== -1 && other !== from && other !== to)) return false;
        }
      }
    }
    return true;
  };
  cost[first] = 0;
  priority[first] = Math.abs(start.x - target.x) + Math.abs(start.z - target.z);
  while (open.size) {
    let choice = -1,
      best = Infinity;
    for (const cell of open) {
      if (priority[cell]! < best) {
        choice = cell;
        best = priority[cell]!;
      }
    }
    if (choice === last) {
      const path = [last];
      while (path[path.length - 1] !== first) path.push(parent[path[path.length - 1]!]!);
      return path;
    }
    open.delete(choice);
    const x = choice % columns,
      z = Math.floor(choice / columns);
    for (const [dx, dz] of neighbors) {
      const nx = x + dx,
        nz = z + dz;
      if (nx <= radius || nz <= radius || nx >= columns - radius - 1 || nz >= rows - radius - 1)
        continue;
      const cell = index(nx, nz),
        owner = ownership[cell]!;
      if (owner !== -1 && owner !== from && owner !== to) continue;
      if (!clearance[cell]) clearance[cell] = canCarve(nx, nz) ? 2 : 1;
      if (clearance[cell] === 1) continue;
      const step = cost[choice]! + 1;
      if (step >= cost[cell]!) continue;
      cost[cell] = step;
      parent[cell] = choice;
      priority[cell] = step + Math.abs(nx - target.x) + Math.abs(nz - target.z);
      open.add(cell);
    }
  }
  return undefined;
}

function tryLayout(rng: Rng, radius: number) {
  const columns = 48,
    rows = 48;
  const sectors = Array.from({ length: 9 }, (_, i) => i);
  const roomCount = 6 + rng.int(4);
  const rooms: Room[] = [];
  const ownership = new Int8Array(columns * rows).fill(-1);
  for (let id = 0; id < roomCount; id++) {
    const [sector] = sectors.splice(rng.int(sectors.length), 1);
    const x = (sector! % 3) * 15 + 8 + rng.int(5) - 2;
    const z = Math.floor(sector! / 3) * 15 + 8 + rng.int(5) - 2;
    const width = 7 + 2 * rng.int(2),
      depth = 5 + 2 * rng.int(3);
    rooms.push({ x, z, width, depth });
    for (let dz = -Math.floor(depth / 2); dz <= Math.floor(depth / 2); dz++) {
      for (let dx = -Math.floor(width / 2); dx <= Math.floor(width / 2); dx++) {
        const cell = (z + dz) * columns + x + dx;
        ownership[cell] = id;
      }
    }
  }
  for (const order of orderedRoutes(rooms)) {
    const carved = new Uint8Array(ownership.length);
    const corridorCells = new Set<number>();
    const carve = (path: readonly number[], span: number) => {
      for (const cell of path) {
        corridorCells.add(cell);
        for (let dz = -span; dz <= span; dz++) {
          for (let dx = -span; dx <= span; dx++) {
            const tile = cell + dz * columns + dx;
            if (ownership[tile] === -1) carved[tile] = 1;
          }
        }
      }
    };
    let connected = true;
    for (let i = 1; i < order.length; i++) {
      const edge: Edge = [order[i - 1]!, order[i]!];
      const path = corridor(columns, rows, ownership, carved, rooms, edge, radius);
      if (!path) {
        connected = false;
        break;
      }
      carve(path, radius);
    }
    if (!connected) continue;

    // Both passages join the same combat rooms. The shoulder between them and
    // every other room remains solid, even when the main corridors are wide.
    for (let i = 1; i < order.length - 2; i++) {
      const edge: Edge = [order[i]!, order[i + 1]!];
      const path = corridor(columns, rows, ownership, carved, rooms, edge, 0);
      if (!path) continue;
      const alternate = path.filter((cell) => ownership[cell] === -1);
      if (alternate.length < 3) continue;
      carve(path, 0);
      const floor = carved.map((tile, index) => Number(Boolean(tile) || ownership[index] !== -1));
      return {
        columns,
        rows,
        rooms: order.map((id) => rooms[id]!),
        floor,
        corridorCells,
        alternate,
        alternateFrom: i,
      };
    }
  }
  return undefined;
}

export function createExpeditionLayout(seed: number, wideCorridors: boolean) {
  const rng = new Rng(seed);
  for (let attempt = 0; attempt < 12; attempt++) {
    const layout = tryLayout(rng, wideCorridors ? 1 : 0);
    if (layout) return layout;
  }
  throw new Error('Could not generate an expedition with separate passages');
}
