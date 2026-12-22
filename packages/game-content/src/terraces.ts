import { TERRACE_PLANS } from './terrace-plans';
import type {
  EncounterDefinitionV1,
  FixedWallDefinition,
  TemplateDefinitionV1,
} from '@arpg/game-domain';

export interface Terrace {
  x: number;
  z: number;
  width: number;
  depth: number;
  // Heights at the negative and positive ends of the run.
  from: number;
  to: number;
  axis: 'x' | 'z';
  kind: 'court' | 'passage' | 'chamber';
}
type Room = [x: number, z: number, y: number, size?: number];
export interface TerracePlan {
  seed: number;
  atlas: [number, number];
  brief: string;
  landmarks: ['idol' | 'tomb' | 'chapel', x: number, z: number, y: number][];
  id: string;
  title: string;
  rooms: Record<string, Room>;
  paths: [string, string, number?][];
  revisedGroups?: readonly EncounterDefinitionV1[];
  groups: [room: string, mob: string, count: number, optional?: boolean][];
  falls: [x: number, z: number, lip: number, width: number][];
}

export function terraceHeight(t: Terrace, x: number, z: number) {
  const u = t.axis === 'x' ? (x - t.x) / t.width : (z - t.z) / t.depth;
  return t.from + (t.to - t.from) * Math.min(1, Math.max(0, u + 0.5));
}

export function terraceAt(tiles: Terrace[], x: number, z: number) {
  return tiles.find(
    (t) => Math.abs(t.x - x) <= t.width / 2 + 1e-6 && Math.abs(t.z - z) <= t.depth / 2 + 1e-6,
  );
}

// Partition the negative space at slab edges. Coalesce empty runs along X then Z.
// This keeps the collision grid, projectile blockers and visible edges identical.
function voidWalls(tiles: Terrace[], xs: number[], zs: number[]) {
  const walls: FixedWallDefinition[] = [];
  for (let j = 1; j < zs.length; j++) {
    const top = zs[j - 1]!,
      bottom = zs[j]!,
      z = (top + bottom) / 2;
    let left: number | undefined;
    for (let i = 1; i < xs.length; i++) {
      const lo = xs[i - 1]!,
        hi = xs[i]!,
        empty = !terraceAt(tiles, (lo + hi) / 2, z);
      if (empty) left ??= lo;
      if (left === undefined || (empty && i !== xs.length - 1)) continue;
      const right = empty ? hi : lo,
        x = (left + right) / 2,
        width = right - left;
      const prior = walls.findIndex(
        (w) => w.x === x && w.width === width && w.z + w.depth / 2 === top,
      );
      if (prior >= 0) {
        const w = walls[prior]!;
        walls[prior] = { ...w, z: w.z + (bottom - top) / 2, depth: w.depth + bottom - top };
      } else
        walls.push({
          id: 'rift-' + walls.length,
          prefabId: 'crypt-wall-01',
          x,
          z,
          width,
          depth: bottom - top,
          height: 3,
          blocksNav: true,
          blocksLineOfSight: true,
        });
      left = undefined;
    }
  }
  return walls;
}

type FloorPlan = Pick<TerracePlan, 'paths' | 'landmarks' | 'falls'> & {
  name: string;
  theme: 'ruins' | 'cistern' | 'crypt';
  rooms: Record<string, [x: number, z: number, size?: number]>;
};
export type StoreyPlan = Pick<
  TerracePlan,
  'id' | 'title' | 'seed' | 'atlas' | 'brief' | 'groups' | 'revisedGroups'
> & {
  floors: FloorPlan[];
  stairs: TerracePlan['paths'];
};

// Unfold local floor coordinates into separate bands for the deterministic
// navigation grid. The only contact between bands is a walkable staircase.
function unfold(input: StoreyPlan) {
  const plan: TerracePlan = { ...input, rooms: {}, paths: [], falls: [], landmarks: [] };
  let south = 0;
  const floors = input.floors.map((floor, index) => {
    if (floor.theme !== 'cistern' && floor.falls.length)
      throw Error('Waterfalls require a cistern');
    if (!index && !floor.rooms.start) throw Error('The start must be on the first floor');
    if (index === input.floors.length - 1 && !floor.rooms.arena)
      throw Error('The arena must be on the final floor');
    for (const [a, b] of floor.paths)
      if (!floor.rooms[a] || !floor.rooms[b]) throw Error('Use stairs between floors');
    const entries = Object.entries(floor.rooms);
    const north = Math.max(...entries.map(([, [, z, size = 8]]) => z + size / 2));
    const offset = index ? south - 12 - north : 0;
    south = offset + Math.min(...entries.map(([, [, z, size = 8]]) => z - size / 2));
    const base = index === 0 ? 0 : -8 * index;
    for (const [id, [x, z, size = 8]] of entries) {
      if (plan.rooms[id]) throw Error('Repeated room ' + id);
      plan.rooms[id] = [x, z + offset, base, size];
    }
    const falls = floor.falls.map(
      ([x, z, y, w]) => [x, z + offset, y, w] as TerracePlan['falls'][number],
    );
    const landmarks = floor.landmarks.map(
      ([kind, x, z, y]) => [kind, x, z + offset, y] as TerracePlan['landmarks'][number],
    );
    plan.paths.push(...floor.paths);
    plan.falls.push(...falls);
    plan.landmarks.push(...landmarks);
    return { name: floor.name, theme: floor.theme, base, index, falls, landmarks };
  });
  for (const [a, b] of input.stairs) {
    const upper = plan.rooms[a],
      lower = plan.rooms[b];
    if (
      !upper ||
      !lower ||
      upper[0] !== lower[0] ||
      upper[2] - lower[2] !== 8 ||
      upper[1] <= lower[1]
    )
      throw Error('Stairs must descend south one floor: ' + a + ' / ' + b);
  }
  plan.paths.push(...input.stairs);
  return { plan, floors };
}

export function storeyIndex(tiles: Terrace[], x: number, z: number) {
  const tile = terraceAt(tiles, x, z);
  return tile ? Math.max(0, Math.round(-terraceHeight(tile, x, z) / 8)) : undefined;
}

export function buildTerraces(input: StoreyPlan) {
  const { plan, floors } = unfold(input);
  const { rooms, groups } = plan;
  const room = (id: string) => {
    const r = rooms[id];
    if (!r) throw Error('Missing terrace ' + id);
    return r;
  };
  const tiles: Terrace[] = Object.entries(rooms).map(([id, [x, z, y, size = 8]]) => ({
    x,
    z,
    width: size,
    depth: size,
    from: y,
    to: y,
    axis: 'x',
    kind: id === 'arena' ? 'chamber' : 'court',
  }));
  for (const [a, b, span = 4] of plan.paths) {
    const [x, z, y, s = 8] = room(a),
      [u, v, h, r = 8] = room(b);
    if ((x === u) === (z === v)) throw Error('Expected aligned terraces ' + a + ' / ' + b);
    const horizontal = z === v;
    const sign = Math.sign(horizontal ? u - x : v - z);
    const length = Math.abs(horizontal ? u - x : v - z) - (s + r) / 2;
    if (length <= 0 || span > Math.min(s, r) || span < 2)
      throw Error('Invalid span ' + a + ' / ' + b);
    const center = (sign * (s + length)) / 2;
    tiles.push({
      x: horizontal ? x + center : x,
      z: horizontal ? z : z + center,
      width: horizontal ? length : span,
      depth: horizontal ? span : length,
      axis: horizontal ? 'x' : 'z',
      from: sign > 0 ? y : h,
      to: sign > 0 ? h : y,
      kind: 'passage',
    });
  }
  for (const [i, t] of tiles.entries())
    for (const other of tiles.slice(i + 1)) {
      if (
        Math.abs(t.x - other.x) * 2 < t.width + other.width &&
        Math.abs(t.z - other.z) * 2 < t.depth + other.depth
      )
        throw Error('Overlapping terraces in ' + plan.id);
    }
  const edges = (axis: 'x' | 'z') =>
    [
      ...new Set(
        tiles.flatMap((t) => {
          const d = (axis === 'x' ? t.width : t.depth) / 2;
          return [t[axis] - d, t[axis] + d];
        }),
      ),
    ].sort((a, b) => a - b);
  const xs = edges('x'),
    zs = edges('z');
  const [x, z] = room('start'),
    [ax, az, , size = 8] = room('arena'),
    [gx, gz, gy] = room('gate');
  const bridge = tiles.find(
    (t) => t.kind === 'passage' && t.z === az && t.x + t.width / 2 === ax - size / 2,
  );
  if (!bridge || gz !== az || gx >= ax || bridge.from !== gy || bridge.to !== gy)
    throw Error('Level west gate required');
  if (
    plan.paths.filter(([a, b]) => a === 'arena' || b === 'arena').length !== 1 ||
    !plan.paths.some(([a, b]) => [a, b].includes('gate') && [a, b].includes('arena'))
  )
    throw Error('The gate must be the only arena entrance');
  for (const [x, z, , w] of plan.falls) {
    if (
      tiles.some(
        (t) =>
          Math.abs(x - t.x) < (w + t.width) / 2 + 0.94 && Math.abs(z - t.z) < t.depth / 2 + 1.25,
      )
    )
      throw Error('Spillway intersects path at ' + [x, z]);
  }
  if (!/^[a-z][a-z0-9-]+$/.test(plan.id)) throw Error('Invalid terrace id');
  for (const [kind, x, z] of plan.landmarks) {
    const w = kind === 'tomb' ? 1 : kind === 'chapel' ? 3 : 1.75;
    const d = kind === 'tomb' ? 3 : 0.9;
    if (
      tiles.some((t) => Math.abs(x - t.x) < t.width / 2 + w && Math.abs(z - t.z) < t.depth / 2 + d)
    )
      throw Error('Landmark intersects path at ' + [x, z]);
  }
  const template: TemplateDefinitionV1 = {
    schemaVersion: 1,
    id: plan.id + '-v1',
    title: plan.title,
    themeId: 'crypt',
    bounds: { minX: xs[0]!, maxX: xs.at(-1)!, minZ: zs[0]!, maxZ: zs.at(-1)! },
    floorY: 0,
    startPoint: { x, z },
    exitPoint: { x: ax + size / 2 - 2, z: az },
    spawnZones: groups.map(([id]) => ({ id, x: room(id)[0], z: room(id)[1], radius: 2.5 })),
    arenas: [{ id: 'arena-1', x: ax, z: az, radius: size / 2 - 0.8 }],
    arenaGates: [
      { arenaId: 'arena-1', x: bridge.x, z: az, width: 0.7, depth: bridge.depth, height: 2.7 },
    ],
    fixedWalls: voidWalls(tiles, xs, zs),
    allowedPrefabIds: [],
    maxPlacements: 0,
    maxEncounters: 6,
    maxMobs: 12,
    maxAliveMobs: 12,
    perimeterWalls: true,
    exploration: {
      bossApproach: { x: gx, z: gz },
      noticeDistance: 7.8,
      optionalSpawnZoneIds: groups.filter((g) => g[3]).map((g) => g[0]),
      floorSections: tiles.map(({ kind, x, z, width, depth }) => ({ kind, x, z, width, depth })),
    },
  };
  return {
    plan,
    template,
    tiles,
    floors: floors.map((floor) => {
      const visible = tiles.filter((t) => t.from === floor.base || t.to === floor.base);
      const bounds = {
        minX: Math.min(...visible.map((t) => t.x - t.width / 2)),
        maxX: Math.max(...visible.map((t) => t.x + t.width / 2)),
        minZ: Math.min(...visible.map((t) => t.z - t.depth / 2)),
        maxZ: Math.max(...visible.map((t) => t.z + t.depth / 2)),
      };
      return { ...floor, tiles: visible, bounds };
    }),
    encounters: groups.map(([id, mobId, count]) => ({ id, mobId, count, spawnZoneId: id })),
  };
}

export const TERRACES = TERRACE_PLANS.map(buildTerraces);
export type TerraceLevel = (typeof TERRACES)[number];
