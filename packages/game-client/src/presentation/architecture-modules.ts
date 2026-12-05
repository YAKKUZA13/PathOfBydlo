import { Rng } from '@arpg/game-domain';
import type { MasonryBatch } from './masonry';

const STONE = '#756e65',
  TRIM = '#8b8070',
  IRON = '#403939',
  DARK = '#302b30';

export function pier(
  batch: MasonryBatch,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  stone = STONE,
  trim = TRIM,
): void {
  batch.box(x, 0.14, z, width, 0.28, depth, trim);
  batch.box(x, 0.37, z, width * 0.88, 0.19, depth * 0.9, stone);
  const courses = Math.max(2, Math.round((height - 0.64) / 0.44));
  const step = (height - 0.64) / courses;
  for (let i = 0; i < courses; i++) {
    const edge = i % 3 === 1 ? 0.73 : 0.81;
    batch.box(x, 0.46 + (i + 0.5) * step, z, width * edge, step - 0.021, depth * edge, stone);
  }
  batch.box(x, height - 0.18, z, width * 0.9, 0.13, depth * 0.9, trim);
  batch.box(x, height - 0.065, z, width, 0.13, depth, trim);
}

/** Vertical elevation. u runs across the opening; v measures wall depth. */
export function elevation(batch: MasonryBatch, x: number, z: number, turn = false) {
  return (u: number, y: number, v: number, w: number, h: number, d: number, color: string) =>
    batch.box(x + (turn ? v : u), y, z + (turn ? -u : v), w, h, d, color, turn ? Math.PI / 2 : 0);
}

export function lancet(
  batch: MasonryBatch,
  glow: MasonryBatch,
  x: number,
  z: number,
  bottom: number,
  width: number,
  height: number,
  cool = false,
): void {
  const frame = elevation(batch, x, z);
  const glass = elevation(glow, x, z);
  const colors = cool ? ['#447586', '#72a9ae', '#a8d7ce'] : ['#98552c', '#d09047', '#edb76a'];
  const crown = Math.ceil((height * 0.3) / 0.13);
  const rows = Math.ceil(height / 0.13);
  const step = height / rows;
  for (let row = 0; row < rows; row++) {
    const y = bottom + step * (row + 0.5);
    const opening = width * Math.min(1, (rows - row - 0.25) / crown);
    frame(0, y, -0.02, opening + 0.27, step + 0.012, 0.16, row % 3 ? TRIM : STONE);
    frame(0, y, -0.12, opening + 0.04, step + 0.013, 0.07, DARK);
    const pane = opening / 3;
    for (let column = 0; column < 3; column++) {
      if (pane < 0.035) continue;
      glass(
        (column - 1) * pane,
        y,
        -0.165,
        pane - 0.021,
        step - 0.016,
        0.026,
        colors[(row * 5 + column * 7) % 3]!,
      );
    }
  }
  frame(0, bottom - 0.08, -0.05, width + 0.52, 0.17, 0.32, TRIM);
}

/** Stone voussoirs follow a pointed arch; the entire opening stays above the gate. */
export function arch(
  batch: MasonryBatch,
  x: number,
  z: number,
  opening: number,
  spring: number,
  rise: number,
  depth: number,
  turn = false,
  stone = STONE,
): void {
  const set = elevation(batch, x, z, turn);
  const count = 11;
  const step = opening / count;
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * step;
    const y = spring + rise * (1 - (2 * Math.abs(offset)) / opening) ** 0.75;
    const upper = y + 0.66;
    set(offset, (y + upper) / 2, 0, step + 0.009, upper - y, depth * 0.86, stone);
    set(offset, y + 0.19, 0, step - 0.025, 0.44, depth, i % 2 ? TRIM : '#988775');
    set(offset, upper, 0, step + 0.018, 0.092, depth * 1.02, TRIM);
  }
  set(0, spring + rise + 0.82, 0, step + 0.08, 0.26, depth, TRIM);
}

export function stairs(
  batch: MasonryBatch,
  x: number,
  z: number,
  width: number,
  height: number,
  stepCount: number,
): void {
  for (let i = 0; i < stepCount; i++) {
    const y = (height * (i + 1)) / stepCount;
    batch.box(x, y / 2, z + i * 0.39, width - i * 0.06, y, 0.39, STONE);
    batch.box(x, y - 0.035, z + i * 0.39 - 0.17, width - i * 0.06, 0.07, 0.07, TRIM);
  }
}

export function grate(
  batch: MasonryBatch,
  x: number,
  z: number,
  bottom: number,
  width: number,
  height: number,
  turn = false,
): void {
  const set = elevation(batch, x, z, turn);
  const bars = Math.max(4, Math.floor(width / 0.32));
  for (let i = 0; i <= bars; i++)
    set(width * (i / bars - 0.5), bottom + height / 2, 0, 0.067, height, 0.11, IRON);
  for (const fraction of [0.08, 0.42, 0.92])
    set(0, bottom + height * fraction, 0, width + 0.04, 0.08, 0.14, '#66524a');
}

export function rubble(
  batch: MasonryBatch,
  x: number,
  z: number,
  spread: number,
  seed: number,
  stone = STONE,
): void {
  const rng = new Rng(seed);
  for (let i = 0; i < 13; i++) {
    const size = rng.range(0.06, 0.24);
    const ang = rng.range(0, 6.283),
      dist = rng.range(0, spread);
    batch.box(
      x + Math.cos(ang) * dist,
      size * 0.25,
      z + Math.sin(ang) * dist,
      size,
      size * 0.49,
      size * rng.range(0.7, 1.65),
      i % 3 ? stone : '#8b7967',
      ang,
    );
  }
}

export function lamp(
  batch: MasonryBatch,
  glow: MasonryBatch,
  x: number,
  z: number,
  y: number,
  cold = false,
): void {
  batch.box(x, y - 0.12, z, 0.33, 0.12, 0.33, '#594139');
  batch.box(x, y + 0.39, z, 0.37, 0.075, 0.37, '#584741');
  batch.box(x, y + 0.45, z, 0.27, 0.08, 0.27, '#786356');
  for (const dx of [-0.13, 0.13])
    for (const dz of [-0.13, 0.13])
      batch.box(x + dx, y + 0.13, z + dz, 0.043, 0.42, 0.043, '#4e3a32');
  glow.box(x, y + 0.12, z, 0.19, 0.36, 0.19, cold ? '#72c1cb' : '#f1a94f');
  glow.box(x, y + 0.03, z, 0.22, 0.14, 0.22, cold ? '#ade1db' : '#ffcc75');
}

export function sepulchre(
  batch: MasonryBatch,
  x: number,
  z: number,
  width: number,
  depth: number,
  open: boolean,
): void {
  batch.box(x, 0.12, z, width, 0.24, depth, '#928474');
  batch.box(x, 0.34, z, width * 0.93, 0.28, depth * 0.91, '#6c6259');
  batch.box(x, 0.5, z, width * 0.96, 0.09, depth, '#a09581');
  batch.box(x, 0.54, z, width * 0.79, 0.05, depth * 0.76, '#332e2f');
  for (const side of [-1, 1]) {
    batch.box(x, 0.61, z + side * depth * 0.41, width * 0.96, 0.22, depth * 0.18, STONE);
    batch.box(x + side * width * 0.44, 0.61, z, width * 0.09, 0.22, depth, TRIM);
  }
  if (open) {
    batch.box(x - width * 0.25, 0.59, z, width * 0.13, 0.13, depth * 0.31, '#c1ab89');
    batch.box(x + width * 0.07, 0.56, z, width * 0.48, 0.075, depth * 0.07, '#a39174');
    for (let i = 0; i < 5; i++)
      batch.box(
        x + (i - 1) * width * 0.061,
        0.58,
        z,
        width * 0.028,
        0.077,
        depth * 0.34,
        '#b7a080',
      );
  } else {
    batch.box(x, 0.75, z, width * 0.96, 0.09, depth * 0.97, '#978873');
    batch.box(x, 0.85, z, width * 0.84, 0.12, depth * 0.63, '#73695f');
    batch.box(x, 0.92, z, width * 0.65, 0.025, depth * 0.1, '#a3855d');
    batch.box(x - width * 0.21, 0.925, z, width * 0.04, 0.035, depth * 0.49, '#a3855d');
  }
}
