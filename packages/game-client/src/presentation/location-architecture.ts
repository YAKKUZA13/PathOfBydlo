import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { createVoxelStage } from '@voxkera/voxel-babylon';
import type {
  CompiledDungeon,
  DungeonFloorSection,
  FixedWallDefinition,
  Vec2,
} from '@arpg/game-domain';
import { Rng } from '@arpg/game-domain';
import { lamp, pier, rubble } from './architecture-modules';
import {
  ashCourtyard,
  autumnTree,
  expeditionBackdrop,
  expeditionLandmark,
  LOCATION_COLORS,
  LocationScenes,
  officialHall,
  type LocationStyle,
} from './location-scenes';
import { MasonryBatch, pave, rgb, stoneMaterial, type ArchitectureGeometry } from './masonry';
import { createPavingResidency, type PavingResidencyOptions, type PavingTile } from './paving-residency';

type Stage = ReturnType<typeof createVoxelStage>;

export function buildLocation(
  scene: Scene,
  stage: Stage,
  dungeon: CompiledDungeon,
  walls: readonly (FixedWallDefinition & { merlon?: number })[],
  style: LocationStyle,
  geometry: ArchitectureGeometry,
  pavingResidency?: PavingResidencyOptions,
) {
  const y = dungeon.floorY;
  const palette = LOCATION_COLORS[style];
  const world = new LocationScenes(y);
  const foreground = [];
  const stone = stoneMaterial(scene, 'architecture:stone', false);
  const emission = stoneMaterial(scene, 'architecture:emission', true);
  if (style === 'court') ashCourtyard(world);
  else if (style === 'hollow' || style === 'reliquary' || style === 'vault')
    officialHall(world, style);

  const biome = style === 'glacier' || style === 'furnace' || style === 'grove' ? style : undefined;
  if (biome && !dungeon.expedition) {
    campaignTerrain(world, dungeon, biome);
  }
  const surfaceAt =
    !dungeon.expedition && (biome === 'glacier' || biome === 'grove')
      ? groundPatina(biome)
      : undefined;
  const abutments = new Map<string, ReturnType<LocationScenes['part']>>();
  for (const [index, wall] of walls.entries()) {
    if (biome && wall.id.startsWith('feature-')) {
      expeditionLandmark(world, biome, wall);
      continue;
    }
    const alongX = wall.width >= wall.depth;
    const span = alongX ? wall.width : wall.depth;
    const count = Math.ceil(span / (biome ? 8 : 5.3));
    const step = span / count;
    for (let piece = 0; piece < count; piece++) {
      const offset = (piece + 0.5) * step - span / 2;
      const panel = world.part(`masonry-${wall.id}-${piece}`, false);
      const x = wall.x + (alongX ? offset : 0),
        z = wall.z + (alongX ? 0 : offset);
      const tombBacking =
        (style === 'court' && wall.id === 'boundary-south') ||
        (style === 'hollow' && wall.id === 'wall-south');
      panel.stone.wall(
        {
          ...wall,
          x,
          z: z + (tombBacking ? 0.28 : 0),
          width: alongX ? step : wall.width,
          depth: alongX ? (tombBacking ? wall.depth - 0.56 : wall.depth) : step,
        },
        rgb(palette.wall),
        index * 149 + piece,
      );
      const caps = Math.max(1, Math.ceil(step / 0.74));
      const capWidth = step / caps;
      for (let cap = 0; cap < caps; cap++) {
        const offset = (cap + 0.5) * capWidth - step / 2;
        const chipped = (index + piece + cap) % 4 === 1;
        if (wall.merlon && (piece * caps + cap) % 2 === 0) {
          panel.stone.box(
            x + (alongX ? offset : 0),
            wall.height + wall.merlon / 2,
            z + (alongX ? 0 : offset),
            alongX ? capWidth * 0.85 : wall.width,
            wall.merlon,
            alongX ? wall.depth : capWidth * 0.85,
            palette.trim,
          );
        }
        panel.stone.box(
          x + (alongX ? offset : 0),
          wall.height + (chipped ? -0.015 : 0.015),
          z + (alongX ? 0 : offset),
          alongX ? capWidth - 0.045 : wall.width * (chipped ? 0.9 : 1),
          0.12,
          alongX ? wall.depth * (chipped ? 0.9 : 1) : capWidth - 0.045,
          chipped ? palette.wall : cap % 3 === 0 ? palette.worn : palette.trim,
        );
      }
      if (tombBacking) {
        panel.stone.box(x, 0.09, z, step, 0.18, wall.depth, palette.trim);
      }
      if (biome && dungeon.expedition && step >= 2.8) {
        for (const sign of [-1, 1]) {
          const dx = x + (alongX ? 0 : sign * 1.18),
            dz = z + (alongX ? sign * 1.18 : 0);
          const halfX = alongX ? step / 2 - 0.23 : 0.97,
            halfZ = alongX ? 0.97 : step / 2 - 0.23;
          if (
            dungeon.expedition.floor.some(
              (strip) =>
                Math.abs(dx - strip.x) < halfX + strip.width / 2 &&
                Math.abs(dz - strip.z) < halfZ + strip.depth / 2,
            )
          )
            continue;
          const key = `${Math.floor(dx / 12)}:${Math.floor(dz / 12)}`;
          const detail = abutments.get(key) ?? world.part(`outside-${key}`, false);
          abutments.set(key, detail);
          expeditionBackdrop(
            detail.stone,
            detail.glow,
            biome,
            dx,
            dz,
            step - 0.62,
            alongX,
            (dungeon.expedition.seed + index * 149 + piece) >>> 0,
            alongX ? sign > 0 : sign < 0,
          );
          break;
        }
      }
      if (!dungeon.expedition && span > 3 && piece % 2 === 0 && !tombBacking) {
        const thickness = alongX ? wall.depth : wall.width;
        const w = Math.min(0.66, step * 0.84);
        pier(
          panel.stone,
          x,
          z,
          alongX ? w : thickness,
          alongX ? thickness : w,
          wall.height + 0.22,
          palette.wall,
          palette.trim,
        );
      }
      const mesh = panel.stone.mesh(`architecture:${panel.id}`, scene, stone, geometry);
      if (!mesh) continue;
      stage.addMesh(mesh, true);
      mesh.receiveShadows = false;
      foreground.push({ body: mesh });
    }
  }
  const propIds = new Set<string>();
  const details = world.part('ground-weathering', false);
  for (const [index, prop] of dungeon.obstacles.entries()) {
    if (prop.placementId.startsWith('fixed:')) continue;
    if (prop.prefabId === 'crypt-rubble') {
      rubble(details.stone, prop.x, prop.z, 1, index * 41, palette.trim);
      propIds.add(prop.id);
    }
    if (prop.prefabId === 'crypt-brazier') {
      // Small walk-over details reuse the original decorative footprint.
      pier(details.stone, prop.x, prop.z, 0.42, 0.42, 0.91, palette.wall, palette.trim);
      lamp(
        details.stone,
        details.glow,
        prop.x,
        prop.z,
        0.98,
        style === 'reliquary' || style === 'glacier',
      );
      world.light(prop.x, prop.z, 1.65, palette.light, 4.65);
      propIds.add(prop.id);
    }
    if (prop.prefabId === 'crypt-pillar-01' && prop.shape === 'box') {
      const column = world.part(`column-${prop.placementId}`);
      if (style === 'court' && prop.placementId === 'cloister-column-west') {
        autumnTree(column.stone, prop.x, prop.z, prop.width, prop.depth);
      } else {
        pier(
          column.stone,
          prop.x,
          prop.z,
          prop.width,
          prop.depth,
          prop.height,
          palette.wall,
          palette.trim,
        );
      }
      propIds.add(prop.id);
    }
  }
  if (dungeon.expedition && biome) {
    expeditionInlay(world, dungeon.expedition, biome);
    const tracks = world.part('side-passage-markers', false);
    const path = dungeon.expedition.alternate;
    for (const [i, point] of path.entries()) {
      const next = path[i + 1] ?? path[i - 1];
      if (!next) continue;
      const yaw = next.x !== point.x ? 0 : Math.PI / 2;
      tracks.stone.box(point.x, 0.007, point.z, 1.46, 0.008, 0.11, palette.trim, yaw);
      for (const sign of [-1, 1])
        tracks.glow.box(
          point.x + (yaw ? sign * 0.28 : 0),
          0.011,
          point.z + (yaw ? 0 : sign * 0.28),
          0.45,
          0.008,
          0.052,
          palette.light,
          yaw,
        );
    }
  } else {
    groundInlay(world, dungeon, style);
  }

  const base = stoneMaterial(scene, 'architecture:grout', false);
  base.diffuseColor.scaleInPlace(0.52);
  base.diffuseColor.multiplyInPlace(Color3.FromHexString(palette.floor));
  const floor = new MasonryBatch(y);
  const bounds = dungeon.bounds;
  const slab = {
    x: (bounds.minX + bounds.maxX) / 2,
    z: (bounds.minZ + bounds.maxZ) / 2,
    width: bounds.maxX - bounds.minX,
    depth: bounds.maxZ - bounds.minZ,
  };
  const foundation = dungeon.expedition?.floor ?? [slab];
  for (const strip of foundation)
    floor.box(strip.x, -0.375, strip.z, strip.width, 0.68, strip.depth, '#ffffff');
  const ground = floor.mesh('architecture:foundation', scene, base, geometry);
  if (ground) stage.addMesh(ground, false);

  const tiles = new Map<string, MasonryBatch>();
  const tileSections = new Map<string, { column: number; row: number; sections: {
    section: DungeonFloorSection; tone: string; pitch: number; seed: number;
  }[] }>();
  const lights = world.lights;
  const chunkSize = 10;
  let seed = dungeon.expedition?.seed ?? 671;
  const copies = pavingResidency?.logicalCopies ?? 1;
  const stride = Math.ceil((bounds.maxX - bounds.minX + chunkSize) / chunkSize) * chunkSize;
  const pavingStrips = copies === 1 ? foundation : Array.from({ length: copies }, (_, index) =>
    foundation.map(strip => ({ ...strip, x: strip.x + index * stride }))).flat();
  for (const strip of pavingStrips) {
    const left = strip.x - strip.width / 2,
      right = left + strip.width;
    const north = strip.z - strip.depth / 2,
      south = north + strip.depth;
    for (let z = north; z < south - 0.001; ) {
      const row = Math.floor(z / chunkSize);
      const far = Math.min(south, (row + 1) * chunkSize);
      for (let x = left; x < right - 0.001; ) {
        const column = Math.floor(x / chunkSize);
        const end = Math.min(right, (column + 1) * chunkSize);
        const key = `${column}:${row}`;
        const section = { x: (x + end) / 2, z: (z + far) / 2, width: end - x, depth: far - z };
        const room = dungeon.expedition?.rooms.find((candidate) => inside(section, candidate));
        // Deeper side aisles, a tighter bond in the crypt and broad flagstones in rooms.
        const tone =
          style === 'court'
            ? section.x > 16 && Math.abs(section.z) < 8
              ? '#494553'
              : section.z > 6 && section.x < 10
                ? '#4a4045'
                : section.z < -5
                  ? '#465061'
                  : palette.floor
            : dungeon.expedition && !room
              ? palette.wall
              : palette.floor;
        const pitch = dungeon.expedition ? (room ? 1.48 : 0.93) : 1.21;
        const sectionSeed = seed++ >>> 0;
        if (pavingResidency) {
          let plan = tileSections.get(key);
          if (!plan) {
            plan = { column, row, sections: [] };
            tileSections.set(key, plan);
          }
          plan.sections.push({ section, tone, pitch, seed: sectionSeed });
        } else {
          const batch = tiles.get(key) ?? new MasonryBatch(y);
          tiles.set(key, batch);
          pave(batch, section, { floor: tone, worn: palette.worn, mineral: palette.mineral }, pitch, sectionSeed,
            lights, surfaceAt);
        }
        x = end;
      }
      z = far;
    }
  }
  for (const [name, batch] of tiles) {
    const mesh = batch.mesh(`architecture:paving-${name}`, scene, stone, geometry);
    if (mesh) stage.addMesh(mesh, false);
  }
  const sources: PavingTile[] = [...tileSections].map(([key, { column, row, sections }]) => ({
    key, column, row,
    prepare() {
      const batch = new MasonryBatch(y);
      for (const { section, tone, pitch, seed: sectionSeed } of sections) {
        pave(batch, section, { floor: tone, worn: palette.worn, mineral: palette.mineral }, pitch, sectionSeed,
          lights, surfaceAt);
      }
      return { ...batch.pavingFootprint(geometry),
        publish() {
          const mesh = batch.mesh(`architecture:paving-${key}`, scene, stone, geometry);
          if (mesh) try { stage.addMesh(mesh, false); } catch (error) {
            mesh.dispose(false, false);
            throw error;
          }
          return mesh;
        },
      };
    },
  }));
  const paving = pavingResidency ? createPavingResidency(sources, y, pavingResidency) : undefined;

  for (const part of world.parts) {
    // Wall panels have already been submitted individually for foreground cutaway.
    if (part.id.startsWith('masonry-')) continue;
    const body = part.stone.mesh(`architecture:${part.id}`, scene, stone, geometry);
    const glow = part.glow.mesh(`architecture:${part.id}:light`, scene, emission, geometry);
    if (body) {
      stage.addMesh(body, part.cutaway);
      if (part.cutaway) body.receiveShadows = false;
    }
    if (glow) stage.addMesh(glow, false);
    if (body && part.cutaway) foreground.push({ body, cap: glow });
  }
  const lantern = stage.addPointLight(new Vector3(0, y + 2, 0), Color3.White(), 1.05, 6);
  let active: (typeof lights)[number] | undefined;
  const lightNear = (player: Vec2) => {
    let best = Infinity;
    let nearest: typeof active;
    for (const light of lights) {
      const distance = Math.hypot(light.x - player.x, light.z - player.z);
      if (distance > light.radius + 1.5 || distance >= best) continue;
      nearest = light;
      best = distance;
    }
    if (active && nearest && Math.hypot(active.x - player.x, active.z - player.z) < best + 0.65)
      nearest = active;
    if (nearest === active) return;
    active = nearest;
    lantern.intensity = nearest ? 1.2 : 0;
    if (!nearest) return;
    lantern.position.set(nearest.x, y + nearest.height, nearest.z);
    lantern.diffuse.copyFrom(Color3.FromHexString(nearest.color));
    lantern.range = nearest.radius;
  };
  lantern.intensity = 0;
  lightNear(dungeon.spawn);
  return { foreground, propIds, lightNear, paving };
}

function campaignTerrain(
  world: LocationScenes,
  dungeon: CompiledDungeon,
  biome: 'glacier' | 'furnace' | 'grove',
): void {
  const { minX, maxX, minZ, maxZ } = dungeon.bounds;
  // Continue the terrain behind the playable walls and keep the near edge clear of the camera.
  for (let x = minX + 4; x < maxX; x += 8) {
    const ridge = world.part(`outer-ridge-${x}`, false);
    expeditionBackdrop(ridge.stone, ridge.glow, biome, x, minZ - 1.8, 8, true, x + 971, true);
  }
  for (let z = minZ + 3.5; z < maxZ; z += 7) {
    const ridge = world.part(`side-ridge-${z}`, false);
    expeditionBackdrop(ridge.stone, ridge.glow, biome, minX - 1.75, z, 7, false, z + 171, true);
  }

  if (biome === 'furnace') {
    const { stone, glow } = world.part('campaign-ground-details', false);
    // Recessed casting rails cross the paving beside the working furnaces.
    for (const z of [-5.7, 5.7]) {
      for (let x = -24; x < 10; x += 1.2) {
        stone.box(x, 0.008, z, 1.19, 0.013, 0.76, '#231d25');
        glow.box(x, 0.014, z, 0.98, 0.008, 0.22, '#8e3e32');
        for (const offset of [-0.38, 0, 0.38])
          stone.box(x + offset, 0.024, z, 0.09, 0.02, 0.72, '#50414b');
      }
    }
  }
}

function groundPatina(biome: 'glacier' | 'grove') {
  const ice = biome === 'glacier';
  const base = rgb(ice ? '#6d899a' : '#354948');
  const edge = rgb(ice ? '#829ba6' : '#63694a');
  const patches = [
    { x: -21, z: -6.5 },
    { x: -17, z: 7.5 },
    { x: -11, z: -9.5 },
    { x: -5, z: 6.7 },
    { x: 5, z: -8.7 },
    { x: 17, z: 8.5 },
  ];
  return (x: number, z: number) => {
    const patch = patches.find(
      (point) => Math.abs(x - point.x) < 3.2 && Math.abs(z - point.z) < 2.4,
    );
    if (!patch) return undefined;
    return (px: number, pz: number, stone: ReturnType<typeof rgb>): ReturnType<typeof rgb> => {
      const reach = Math.hypot((px - patch.x) / 2.3, (pz - patch.z) / 1.5);
      const erosion = (Math.sin(px * 7.9 + pz * 4.3) + Math.cos(pz * 9.1 - px * 2.7)) * 0.13;
      const coverage = Math.max(0, Math.min(1, (1 - reach + erosion) * 2.7));
      const pigment = coverage > 0.48 ? base : edge;
      return [
        stone[0] + (pigment[0] - stone[0]) * coverage,
        stone[1] + (pigment[1] - stone[1]) * coverage,
        stone[2] + (pigment[2] - stone[2]) * coverage,
      ];
    };
  };
}

function inside(point: Vec2, rect: DungeonFloorSection): boolean {
  return Math.abs(point.x - rect.x) < rect.width / 2 && Math.abs(point.z - rect.z) < rect.depth / 2;
}

function expeditionInlay(
  world: LocationScenes,
  expedition: NonNullable<CompiledDungeon['expedition']>,
  style: 'glacier' | 'furnace' | 'grove',
): void {
  for (const [index, room] of expedition.rooms.entries()) {
    const { stone, glow } = world.part(`chamber-pavement-${index}`, false);
    const rng = new Rng((expedition.seed + 197 * index) >>> 0);
    const { x, z, width, depth } = room;
    const axisX = width >= depth;
    const span = (axisX ? width : depth) * 0.39;
    const put = (
      u: number,
      v: number,
      w: number,
      d: number,
      color: string,
      tint = false,
      offset = 0,
    ) => {
      (tint ? glow : stone).box(
        x + (axisX ? u : v),
        0.006 + offset,
        z + (axisX ? v : u),
        axisX ? w : d,
        0.008,
        axisX ? d : w,
        color,
      );
    };
    if (style === 'furnace') {
      for (const side of [-1, 1]) {
        const v = side * (axisX ? depth : width) * 0.33;
        for (let u = -span; u < span; u += 1.12) {
          put(u, v, 1.12, 0.82, '#362c2c');
          put(u, v, 0.86, 0.47, index % 2 ? '#643d36' : '#9a4f3a', index % 2 === 0, 0.006);
          for (let bar = -2; bar <= 2; bar++)
            put(u + bar * 0.21, v, 0.075, 0.84, '#705247', false, 0.013);
        }
      }
    } else if (style === 'glacier') {
      for (let i = 0; i < 80; i++) {
        const side = i % 2 ? 1 : -1;
        const u = rng.range(-span, span);
        const v = side * ((axisX ? depth : width) * 0.36 + rng.range(-1, 1.12));
        put(u, v, rng.range(0.1, 0.63), rng.range(0.05, 0.19), i % 4 ? '#7f9da3' : '#acc4bf');
      }
      for (let u = -span; u < span; u += 0.72) {
        put(u, 1.05, 0.63, 0.073, '#a3b2ac');
        put(u, -1.05, 0.63, 0.073, '#a3b2ac');
      }
    } else {
      for (let i = 0; i < 105; i++) {
        const side = i % 2 ? 1 : -1;
        const u = rng.range(-span, span);
        const v =
          side *
          ((axisX ? depth : width) * 0.33 + Math.sin(u * 1.2) * 0.55 + rng.range(-0.74, 0.85));
        put(
          u,
          v,
          rng.range(0.08, 0.45),
          rng.range(0.08, 0.33),
          ['#576049', '#737e54', '#687452', '#3e513b'][i % 4]!,
        );
      }
      const rx = room.landmark?.x ?? x,
        rz = room.landmark?.z ?? z;
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        stone.box(
          rx + Math.cos(angle) * 1.45,
          0.008,
          rz + Math.sin(angle) * 1.45,
          0.39,
          0.01,
          0.26,
          '#96947b',
          -angle,
        );
      }
    }
  }
}

function groundInlay(world: LocationScenes, dungeon: CompiledDungeon, style: LocationStyle): void {
  const { stone } = world.part('floor-inlays', false);
  const rng = new Rng(127);
  const palette = LOCATION_COLORS[style];
  if (style === 'court') {
    // Paved gutter, leaf drifts and the old square's weathered survey seal.
    for (const z of [-3.35, 3.48]) {
      for (let x = -21.2; x < 5.2; x += 1.19) {
        stone.box(x, 0.003, z, 1.17, 0.008, 0.27, '#817462');
        stone.box(x, 0.009, z + 0.11, 0.98, 0.008, 0.05, '#4d4340');
      }
    }
    for (let i = 0; i < 48; i++) {
      const angle = (i * Math.PI) / 24;
      const radius = 1.78;
      const x = -14.1 + Math.cos(angle) * radius,
        z = 2.45 + Math.sin(angle) * radius;
      stone.box(x, 0.006, z, 0.2, 0.011, 0.115, i % 4 ? '#9a8465' : '#a9a18b', -angle);
      if (i % 3 === 0) stone.box(x, 0.007, z, 0.61, 0.009, 0.064, '#7b6c56', -angle);
    }
    for (const [x, z] of [
      [-18, 5.1],
      [-13, 4.4],
      [-8.4, 5.13],
      [-5.3, 5.24],
      [1.1, 5.14],
      [6.8, 8.54],
      [9.5, 12.36],
      [-3.7, 12.5],
    ] as const) {
      for (let i = 0; i < 28; i++) {
        const tone = ['#83583d', '#a16e45', '#664c39', '#634d42', '#775b40'][i % 5]!;
        stone.box(
          x + rng.range(-1.28, 1.42),
          0.009,
          z + rng.range(-0.51, 0.57),
          rng.range(0.057, 0.15),
          0.012,
          rng.range(0.04, 0.11),
          tone,
          rng.range(0, Math.PI),
        );
      }
    }
    for (let i = 0; i < 145; i++) {
      const x = rng.range(-21.9, 15.4);
      const z = rng.pick([-12.9, -5.46, 4.82, 12.9])! + rng.range(-0.54, 0.54);
      stone.box(
        x,
        0.004,
        z,
        rng.range(0.035, 0.14),
        0.006,
        rng.range(0.05, 0.17),
        ['#776348', '#685341', '#8f6446'][i % 3]!,
        rng.range(0, Math.PI),
      );
    }
    for (const z of [-2.57, 2.57]) {
      for (let x = 8.6; x < 16; x += 0.55) stone.box(x, 0.003, z, 0.52, 0.008, 0.24, '#8e7c68');
    }
    for (let x = -4.5; x < 3.8; x += 0.75) {
      stone.box(x, 0.008, 12.31, 0.72, 0.016, 0.23, '#736658');
      stone.box(x, 0.008, 7.34, 0.72, 0.016, 0.23, '#625750');
    }
  }
  for (const arena of dungeon.arenas) {
    for (let i = 0; i < 68; i++) {
      const angle = (i * 2 * Math.PI) / 68;
      const d = arena.radius * 0.9;
      stone.box(
        arena.x + Math.cos(angle) * d,
        0.005,
        arena.z + Math.sin(angle) * d,
        0.28,
        0.008,
        0.36,
        palette.trim,
        -angle,
      );
      if (i % 8 === 0)
        stone.box(
          arena.x + Math.cos(angle) * (d - 0.46),
          0.007,
          arena.z + Math.sin(angle) * (d - 0.46),
          0.19,
          0.008,
          0.72,
          palette.trim,
          -angle + Math.PI / 2,
        );
    }
  }
}
