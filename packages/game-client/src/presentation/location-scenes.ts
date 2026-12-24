import { Rng, type CompiledDungeon, type FixedWallDefinition } from '@arpg/game-domain';
import {
  arch,
  elevation,
  grate,
  lamp,
  lancet,
  pier,
  rubble,
  sepulchre,
  stairs,
} from './architecture-modules';
import { MasonryBatch, type ArchitecturalLight } from './masonry';

export type LocationStyle =
  | 'court'
  | 'hollow'
  | 'reliquary'
  | 'vault'
  | 'glacier'
  | 'furnace'
  | 'grove';

export function locationStyle(dungeon: CompiledDungeon): LocationStyle | undefined {
  // These themes also have authored templates in the published atlas.
  if (dungeon.themeId === 'glacier' || dungeon.themeId === 'furnace' || dungeon.themeId === 'grove')
    return dungeon.themeId;
  if (dungeon.templateId === 'ash-courtyard-v1') return 'court';
  if (dungeon.templateId !== 'crypt-small-v1') return undefined;
  if (dungeon.id === 'royal-tomb') return 'hollow';
  if (dungeon.id === 'hollow-vestibule' && dungeon.authorId === 'user_002') return 'hollow';
  if (dungeon.id === 'frost-reliquary' && dungeon.authorId === 'user_003') return 'reliquary';
  if (dungeon.id === 'ember-vault' && dungeon.authorId === 'user_001') return 'vault';
  return undefined;
}

interface LocationPalette {
  readonly floor: string;
  readonly worn: string;
  readonly mineral: string;
  readonly wall: string;
  readonly trim: string;
  readonly light: string;
  readonly haze: string;
}

export const LOCATION_COLORS: Record<LocationStyle, LocationPalette> = {
  court: {
    floor: '#494a4b',
    worn: '#656256',
    mineral: '#515746',
    wall: '#49454a',
    trim: '#777062',
    light: '#ffc278',
    haze: '#14171d',
  },
  hollow: {
    floor: '#4d474c',
    worn: '#685951',
    mineral: '#554958',
    wall: '#48424a',
    trim: '#71615c',
    light: '#dca46c',
    haze: '#181419',
  },
  reliquary: {
    floor: '#485763',
    worn: '#748488',
    mineral: '#577479',
    wall: '#435159',
    trim: '#6f8489',
    light: '#a5dcdf',
    haze: '#131b25',
  },
  vault: {
    floor: '#4d4040',
    worn: '#69554e',
    mineral: '#6c493d',
    wall: '#473b3c',
    trim: '#796254',
    light: '#ffa45e',
    haze: '#1b1416',
  },
  glacier: {
    floor: '#475663',
    worn: '#738a94',
    mineral: '#56737a',
    wall: '#41515e',
    trim: '#708996',
    light: '#a0dce6',
    haze: '#0f1822',
  },
  furnace: {
    floor: '#4c3e42',
    worn: '#6b5b54',
    mineral: '#835449',
    wall: '#483b3f',
    trim: '#73594e',
    light: '#ffac62',
    haze: '#1c1416',
  },
  grove: {
    floor: '#424b49',
    worn: '#636b5d',
    mineral: '#5e6543',
    wall: '#404a47',
    trim: '#697464',
    light: '#acd9a2',
    haze: '#141c1a',
  },
};

interface ScenePart {
  readonly id: string;
  readonly stone: MasonryBatch;
  readonly glow: MasonryBatch;
  readonly cutaway: boolean;
}

export class LocationScenes {
  readonly lights: ArchitecturalLight[] = [];
  readonly parts: ScenePart[] = [];

  constructor(private readonly y: number) {}

  part(id: string, cutaway = true): ScenePart {
    const part = { id, stone: new MasonryBatch(this.y), glow: new MasonryBatch(this.y), cutaway };
    this.parts.push(part);
    return part;
  }

  light(x: number, z: number, height: number, color: string, radius = 5): void {
    this.lights.push({ x, z, height, color, radius });
  }
}

export function ashCourtyard(world: LocationScenes): void {
  const amber = LOCATION_COLORS.court.light;
  // The ossuary's north wall is also the abbey elevation facing the courtyard.
  const abbey = world.part('abbey-rose-and-lancets');
  const { stone, glow } = abbey;
  const frontZ = 5.5;
  for (const x of [-4.8, -2.03, 1.01, 3.92])
    pier(stone, x, 6, 0.62, 1, x === -4.8 || x === 3.92 ? 5.95 : 5.13);
  stone.box(-0.5, 3.95, 6, 9.8, 2.32, 0.93, '#615952');
  stone.box(-0.5, 5.23, 6, 9.8, 0.25, 1, '#928472');
  for (const x of [-3.35, -0.5, 2.47]) {
    for (let course = 0; course < 5; course++)
      stone.box(x, 3.02 + course * 0.43, 6, 2.36, 0.056, 0.97, '#514946');
    lancet(stone, glow, x, frontZ, 1.43, 1.18, x === -0.5 ? 3.3 : 2.68);
  }
  for (let i = 0; i < 9; i++) {
    const width = 8.55 * (1 - i / 9);
    stone.box(-0.5, 5.41 + i * 0.245, 6, width, 0.25, 0.86, i % 2 ? '#6d665d' : '#73695d');
    for (const side of [-1, 1])
      stone.box(-0.5 + (side * width) / 2, 5.46 + i * 0.245, 6, 0.3, 0.18, 0.99, '#9d8b72');
  }
  for (let row = -4; row <= 4; row++)
    for (let col = -4; col <= 4; col++) {
      const radius = Math.hypot(row, col);
      if (radius > 4.65) continue;
      const x = -0.5 + col * 0.154,
        y = 5.96 + row * 0.154;
      if (radius > 3.56 || row === 0 || col === 0 || Math.abs(col) === Math.abs(row))
        stone.box(x, y, 5.465, 0.155, 0.155, 0.14, '#8e7c68');
      else glow.box(x, y, 5.452, 0.141, 0.141, 0.11, (row + col) % 2 ? '#be783c' : '#e5a65f');
    }
  for (const x of [-4.8, 3.92]) {
    lamp(stone, glow, x, 5.44, 2.15);
    world.light(x, 4.85, 2.4, amber, 6.2);
  }

  const buttresses = world.part('ossuary-rear-tombs');
  for (const [x, open] of [
    [-3.1, false],
    [-0.5, true],
    [2.28, false],
    [4.85, true],
  ] as const) {
    sepulchre(buttresses.stone, x, 14.35, 2.24, 0.8, open);
    pier(buttresses.stone, x - 1.12, 14.39, 0.23, 0.82, 2.95, '#6d635b');
    lancet(buttresses.stone, buttresses.glow, x, 13.94, 1.1, 0.62, 1.52);
    for (const side of [-1, 1]) {
      buttresses.stone.box(x + side * 0.65, 0.16, 13.972, 0.61, 0.32, 0.068, '#8a7867');
      buttresses.stone.box(x + side * 0.97, 0.55, 13.987, 0.26, 0.43, 0.088, '#9d8b73');
    }
  }
  const cryptSkyline = world.part('ossuary-buried-vaults', false);
  for (const x of [-4.3, -0.5, 3.35]) {
    cryptSkyline.stone.box(x, 0.98, 16.4, 3.54, 2.59, 2.7, '#504750');
    for (let tier = 0; tier < 7; tier++)
      cryptSkyline.stone.box(
        x,
        2.36 + tier * 0.28,
        16.46,
        3.54 - tier * 0.42,
        0.283,
        2.69 - tier * 0.23,
        tier % 2 ? '#64545b' : '#6b5b5e',
      );
  }
  // The plaque and the niches sit in the existing perimeter and contain the burial shelf.
  const crypt = world.part('ossuary-entrance');
  pier(crypt.stone, 4.4, 6, 1.34, 1.34, 3.4);
  lamp(crypt.stone, crypt.glow, 4.79, 6.52, 1.58);
  world.light(3.88, 8.16, 1.85, '#f2a66f', 6.3);
  world.light(-2.7, 12.8, 2.15, '#eca96f', 5.3);

  const gate = world.part('keeper-gate');
  for (const side of [-1, 1]) {
    const z = side * 3.84;
    pier(gate.stone, 16, z, 1.1, 1.28, 4.37, '#696061');
    pier(gate.stone, 16, side * 6.51, 1.1, 1.33, 5.25, '#62595e');
    grate(gate.stone, 15.43, side * 5.26, 1.13, 1.05, 2.09, true);
    lamp(gate.stone, gate.glow, 15.38, z, 2.38);
    world.light(14.55, z * 0.78, 2.5, '#ffc58f', 5.3);
  }
  arch(gate.stone, 16, 0, 6.38, 3.48, 1.62, 1.14, true, '#645961');
  const farGate = world.part('arena-reliquary');
  for (const z of [-5.4, 5.4]) pier(farGate.stone, 30.41, z, 0.8, 2.06, 7.9, '#655b60');
  arch(farGate.stone, 30.43, 0, 9.9, 4.33, 2.18, 0.8, true, '#615960');
  grate(farGate.stone, 30.01, 0, 0.12, 7.8, 4.48, true);
  for (const z of [-5.2, 5.2]) {
    lamp(farGate.stone, farGate.glow, 30, z, 2.4);
    world.light(28.4, z, 2.45, '#ec9b6b', 6);
  }
  world.light(23.1, 2.8, 3.15, '#edbd87', 7.1);

  const reliquary = world.part('keeper-effigy');
  // The funerary effigy rises from the far retaining wall, outside combat navigation.
  const face = elevation(reliquary.stone, 30.75, 4.52, true);
  face(0, 4.05, 0.19, 3.3, 1.05, 1.1, '#5e5256');
  face(0, 5.21, 0.16, 3.57, 1.68, 0.98, '#62565b');
  face(0, 6.37, 0.08, 2.36, 1.43, 0.99, '#807068');
  face(0, 6.86, -0.07, 2.76, 0.38, 0.98, '#8e7c6d');
  face(0, 5.97, -0.4, 1.59, 0.29, 0.17, '#3c3438');
  face(0, 6.35, -0.49, 0.41, 0.62, 0.32, '#967f6f');
  for (const side of [-1, 1]) {
    face(side * 0.7, 6.48, -0.43, 0.55, 0.23, 0.22, '#413639');
    face(side * 1.01, 7.27, 0.05, 0.48, 0.83, 0.78, '#7f6d62');
    face(side * 1.11, 7.79, 0.11, 0.3, 0.33, 0.57, '#8e7869');
  }

  const terrace = world.part('buried-abbey-terrace');
  const ruins = new Rng(522);
  stairs(terrace.stone, -12.9, 14.83, 7.1, 1.9, 8);
  for (const x of [-20.25, -16.9, -9.05, -5.69]) {
    pier(terrace.stone, x, 15.74, 1.4, 1.65, 4.65, '#68655f');
    terrace.stone.box(x, 4.86, 15.74, 0.74, 0.44, 0.84, '#69605a');
  }
  for (let i = 0; i < 18; i++) {
    const x = -21.2 + i * 1.07;
    terrace.stone.box(x, 0.75, 15.95, 1.02, 1.5, 2.24, '#514c49');
    rubble(terrace.stone, x, 15.1 + ruins.range(0, 1.5), 0.43, i + 71);
  }
  const ravine = world.part('arena-ravine', false);
  for (let i = 0; i < 24; i++) {
    const x = 14.5 + i * 0.91;
    const width = ruins.range(0.65, 1.24);
    const lip = ruins.range(-1.5, 0.2);
    ravine.stone.box(
      x,
      lip - 3.2,
      14.87 + ruins.range(-0.13, 0.88),
      width,
      6.4,
      ruins.range(0.65, 2),
      i % 2 ? '#443d46' : '#534853',
    );
    ravine.stone.box(x, lip - 5.4, 16.81 + ruins.range(0, 1.9), width * 1.4, 4.7, 1.55, '#352f3f');
    if (i > 4) {
      ravine.glow.box(
        x,
        -6.92 + ruins.range(-0.65, 0.2),
        19 + ruins.range(0, 2.1),
        0.63,
        0.1,
        ruins.range(2, 5.4),
        i % 3 ? '#98402f' : '#d77949',
      );
      ravine.stone.box(
        x,
        -2.3 + ruins.range(-1.9, 1.9),
        23 + ruins.range(-0.4, 2.3),
        width,
        ruins.range(4, 8),
        1.6,
        '#332d37',
      );
    }
  }
  for (const x of [18.3, 24.7, 30.2]) {
    pier(ravine.stone, x, 15.13, 1.16, 1.42, 3.7, '#615659');
    lamp(ravine.stone, ravine.glow, x, 15.08, 3.73);
  }
  for (let i = 0; i < 17; i++) {
    const z = -7.0 + i * 1.04;
    const top = ruins.range(-1.9, -0.76);
    const height = ruins.range(4.5, 6.5);
    ravine.stone.box(
      31.3 + ruins.range(-0.2, 0.8),
      top - height / 2,
      z,
      ruins.range(0.65, 1.43),
      height,
      1.13,
      i % 2 ? '#573f43' : '#433944',
    );
    ravine.stone.box(
      34 + ruins.range(-0.4, 0.6),
      -5.3,
      z,
      0.96,
      3.9,
      ruins.range(0.56, 1.3),
      '#432f38',
    );
    ravine.glow.box(
      35.2 + ruins.range(-0.25, 1.1),
      -5.8 + ruins.range(0, 0.24),
      z,
      ruins.range(3.2, 5.2),
      0.11,
      0.96,
      i % 3 ? '#aa4631' : '#de794e',
    );
  }
}

export function autumnTree(
  batch: MasonryBatch,
  x: number,
  z: number,
  width: number,
  depth: number,
): void {
  const rng = new Rng(404);
  batch.box(x, 0.14, z, width, 0.28, depth, '#827466');
  batch.box(x, 0.37, z, width * 0.79, 0.21, depth * 0.8, '#5e5148');
  batch.box(x, 1.93, z, 0.48, 3.1, 0.45, '#574337');
  batch.box(x + 0.145, 1.88, z - 0.11, 0.103, 2.92, 0.095, '#786151');
  for (const sign of [-1, 1]) {
    batch.box(x + sign * 0.48, 3.24, z - sign * 0.2, 0.2, 1.82, 0.27, '#665042', 0, -sign * 0.5);
    batch.box(x + sign * 0.9, 3.97, z - sign * 0.3, 0.14, 0.9, 0.2, '#694f41', 0, -sign * 0.65);
  }
  for (let i = 0; i < 82; i++) {
    const dx = rng.range(-1.73, 1.78),
      dz = rng.range(-1.29, 1.36),
      dy = rng.range(-0.47, 1.06);
    if ((dx / 1.8) ** 2 + (dz / 1.5) ** 2 + (dy / 1.25) ** 2 > 1.02) continue;
    batch.box(
      x + dx,
      4.23 + dy,
      z + dz,
      rng.range(0.23, 0.68),
      rng.range(0.12, 0.32),
      rng.range(0.21, 0.58),
      ['#804c35', '#7a493a', '#9c6544', '#ad7650'][i % 4]!,
      rng.range(0, 3.14),
    );
  }
}

export function officialHall(world: LocationScenes, style: 'hollow' | 'reliquary' | 'vault'): void {
  const palette = LOCATION_COLORS[style];
  const cool = style === 'reliquary';
  for (const [x, width] of [
    [-5, 6],
    [11, 6],
  ] as const) {
    const hall = world.part(`${style}-crossing-${x}`);
    arch(hall.stone, x, 0, width, 3.15, cool ? 1.22 : 0.95, 1, true, palette.wall);
    for (const sign of [-1, 1]) {
      pier(hall.stone, x, sign * 3.52, 1.0, 1.04, 4.36, palette.wall, palette.trim);
      lamp(hall.stone, hall.glow, x - 0.47, sign * 3.54, 2.03, cool);
      world.light(x - 1.05, sign * 2.98, 2.3, palette.light, 6.1);
    }
  }
  const landmark = world.part(`${style}-altar`);
  if (style === 'hollow') {
    for (const x of [-11, -7, -3, 1, 5]) {
      sepulchre(landmark.stone, x, 16.52, 2.75, 0.98, x === -3 || x === 5);
      pier(landmark.stone, x - 1.71, 16.53, 0.56, 1, 3.8, palette.wall, palette.trim);
      lancet(landmark.stone, landmark.glow, x, 15.99, 1.4, 0.84, 1.99);
    }
    return;
  }
  if (style === 'vault') {
    for (const sign of [-1, 1]) {
      const z = sign * 5.9;
      pier(landmark.stone, 22.54, z, 1, 1.71, 4.2, palette.wall, palette.trim);
      grate(landmark.stone, 21.99, z, 0.28, 2.97, 2.67, true);
      landmark.glow.box(22.11, 1.15, z, 0.12, 1.87, 2.5, '#b75135');
    }
    arch(landmark.stone, 22.53, 0, 10.1, 2.85, 1.29, 1, true, '#55494a');
    world.light(20.8, 2.1, 2.9, palette.light, 6.8);
    return;
  }
  const far = elevation(landmark.stone, 22.54, 0, true);
  far(0, 2.35, 0, 4.1, 4.7, 0.98, '#557582');
  for (let layer = 0; layer < 9; layer++) {
    const size = 3.6 * (1 - layer / 10);
    far(0, 4.83 + layer * 0.25, 0, size, 0.252, 0.96, layer % 3 ? '#6e9ba8' : '#a2c6c8');
  }
  sepulchre(landmark.stone, 18.5, 16.51, 4, 0.98, false);
  for (const z of [-5.4, 5.4]) {
    pier(landmark.stone, 22.5, z, 1, 1.5, 5.7, palette.wall, palette.trim);
    lamp(landmark.stone, landmark.glow, 21.97, z, 2.48, true);
  }
  world.light(21.3, 0, 3.6, palette.light, 8);
}

export function expeditionLandmark(
  world: LocationScenes,
  style: 'glacier' | 'furnace' | 'grove',
  feature: FixedWallDefinition,
): void {
  const { x, z, width, depth } = feature;
  const palette = LOCATION_COLORS[style];
  const { stone, glow } = world.part(`${style}-${feature.id}`);
  const large = feature.id.endsWith('-0');
  stone.box(x, 0.14, z, width, 0.28, depth, palette.trim);
  stone.box(x, 0.37, z, width * 0.85, 0.18, depth * 0.87, palette.wall);
  if (style === 'furnace') {
    for (const dx of [-0.33, 0.33])
      for (const dz of [-0.33, 0.33])
        pier(
          stone,
          x + dx * width,
          z + dz * depth,
          0.26 * width,
          0.26 * depth,
          large ? 2.26 : 1.22,
          palette.wall,
          palette.trim,
        );
    glow.box(x, 0.67, z, width * 0.7, 0.23, depth * 0.7, '#df7345');
    grate(stone, x, z - depth * 0.36, 0.49, width * 0.7, large ? 1.56 : 0.58);
    if (large) {
      glow.box(x, 1.3, z, width * 0.51, 1.46, depth * 0.51, '#a74539');
      stone.box(x, 2.16, z, width * 0.93, 0.25, depth * 0.93, palette.trim);
      stone.box(x, 2.39, z, width * 0.75, 0.25, depth * 0.75, palette.wall);
    }
  } else if (style === 'glacier') {
    const height = large ? 14 : 8;
    for (let i = 0; i < height; i++) {
      const span = (0.76 - 0.033 * i) * width;
      stone.box(
        x - i * 0.012,
        0.55 + i * 0.19,
        z,
        span,
        0.191,
        span * 0.83,
        ['#84adb7', '#719fae', '#97bfc6'][i % 3]!,
        0.18,
      );
      if (i % 4 === 2)
        glow.box(x, 0.58 + i * 0.19, z - span * 0.34, span * 0.31, 0.082, 0.092, '#82c6ce');
    }
  } else {
    pier(stone, x, z, width, depth, large ? 3.18 : 1.68, '#667161', '#929178');
    const rng = new Rng(Math.round((x + 101) * (z + 117)));
    for (let i = 0; i < 17; i++) {
      const y = rng.range(0.18, large ? 3.21 : 1.7);
      const u = rng.range(-0.34, 0.34) * width;
      stone.box(
        x + u,
        y,
        z - depth * rng.range(0.35, 0.43),
        0.13,
        rng.range(0.06, 0.46),
        0.085,
        i % 3 ? '#6d8154' : '#8b9b66',
        0,
        rng.range(-0.8, 0.8),
      );
    }
    lamp(stone, glow, x, z - depth * 0.31, large ? 2.2 : 1.05, true);
  }
  if (large) world.light(x, z, 2.62, palette.light, 6.3);
}

export function expeditionBackdrop(
  batch: MasonryBatch,
  glow: MasonryBatch,
  style: 'glacier' | 'furnace' | 'grove',
  x: number,
  z: number,
  length: number,
  alongX: boolean,
  seed: number,
  tall: boolean,
): void {
  const rng = new Rng(seed);
  const yaw = alongX ? 0 : Math.PI / 2;
  for (let i = 0; i < Math.max(2, Math.floor(length / 1.21)); i++) {
    const u = -length / 2 + 0.63 + i * 1.21,
      v = rng.range(-0.18, 0.48);
    const px = x + (alongX ? u : v),
      pz = z + (alongX ? v : -u);
    const h = tall ? rng.range(0.9, 2.8) : rng.range(0.26, 0.89);
    const w = rng.range(0.65, 1.28);
    if (style === 'glacier') {
      batch.box(px, h * 0.22, pz, w, h * 0.9, 1.07, '#456576', yaw);
      batch.box(px, h * 0.59, pz, w * 0.59, h * 0.9, 0.67, '#6890a1', yaw, 0.1);
      batch.box(px, h * 1.06, pz, w * 0.26, h * 0.31, 0.29, '#9ab9bb', yaw, 0.1);
    } else if (style === 'furnace') {
      batch.box(px, h * 0.14 - 0.42, pz, w, h + 0.77, 1.27, '#494041', yaw);
      if (i % 2 === 0) glow.box(px, -0.1, pz, w * 0.11, 0.24, 1.32, '#ad4b35', yaw);
      batch.box(px, h * 0.77, pz, w * 0.59, h * 0.4, 0.61, '#6d5149', yaw);
    } else {
      batch.box(px, h * 0.11, pz, w, h * 0.65, 1.19, '#464a3d', yaw);
      if (tall && i % 3 === 0) {
        batch.box(px, h * 0.51, pz, 0.24, h * 1.2, 0.42, '#594638', yaw, 0.105);
        for (let tuft = 0; tuft < 9; tuft++)
          batch.box(
            px + rng.range(-0.54, 0.58),
            h + rng.range(-0.04, 0.53),
            pz + rng.range(-0.54, 0.56),
            rng.range(0.3, 0.7),
            0.26,
            rng.range(0.18, 0.54),
            tuft % 3 ? '#647347' : '#82915f',
            yaw,
          );
      } else {
        batch.box(px, h * 0.4, pz, w * 0.9, 0.21, 0.94, '#6a754c', yaw);
      }
    }
  }
}
