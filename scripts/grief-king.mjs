import { heroParts } from './hero-parts.mjs';

export function griefKing() {
  const { parts, palette, layer } = heroParts(
    {
      void: '0e0916',
      cloth: '201929',
      fold: '393043',
      rim: '574559',
      iron: '51485d',
      silver: 'a3999c',
      wine: '47152b',
      flesh: '89213f',
      red: 'c1415b',
      ash: '9d7a6a',
      bone: 'd6b692',
      ivory: 'ffe2b0',
      fire: '882fdd',
      eye: 'f6aaff',
    },
    [0.84, 0.1, 1],
  );
  palette.find((p) => p.id === 'fire').surface = {
    emissive: [0.33, 0.015, 0.72],
    emissiveStrength: 0.83,
  };
  const hips = layer('hips', undefined, [0, 21, 0]);
  hips('cloth', -7, 14, -5, 14, 10, 10);
  hips('void', -6, 10, -4, 12, 5, 8);
  hips('wine', -3, 4, -3, 6, 9, 6);
  hips('flesh', -2, 1, 0, 3, 9, 3);
  hips('void', -1, 0, 2, 2, 3, 2);
  const chest = layer('spine', 'hips', [0, 23, 0]);
  chest('wine', -7, 22, -4, 14, 12, 9);
  chest('flesh', -10, 28, -5, 20, 9, 10);
  chest('void', -3, 23, 5, 6, 14, 2);
  chest('fire', -2, 26, 7, 4, 12, 1);
  chest('eye', -1, 30, 8, 2, 6, 1);
  chest('eye', -1, 25, 7, 1, 4, 1);
  chest('cloth', -3, 24, -6, 6, 13, 2);
  const skull = layer('head', 'spine', [0, 36, 2]);
  skull('ash', -6, 40, -4, 12, 12, 11);
  skull('bone', -7, 43, -3, 14, 8, 11);
  skull('ivory', -5, 49, -2, 10, 4, 9);
  skull('bone', -4, 37, 3, 8, 8, 6);
  skull('void', -4, 37, 8, 8, 3, 2);
  skull('fire', -3, 37, 9, 6, 2, 2);
  skull('ash', -3, 36, 8, 6, 1, 3);
  skull('void', -1, 40, 10, 2, 3, 1);
  skull('void', -3, 37, 11, 6, 3, 1);
  for (let x = -3; x < 4; x += 2) {
    skull('ivory', x, 39, 12, 1, 1, 1);
    skull('bone', x, 37, 12, 1, 1, 1);
  }
  const crown = layer('crown', 'spine', [0, 59, 1]);
  // An open iron circlet. Each tooth is silhouetted against the fire.
  for (let i = 0; i < 16; i++) {
    const angle = (i * Math.PI) / 8,
      x = Math.round(8 * Math.sin(angle)),
      z = 1 + Math.round(8 * Math.cos(angle));
    crown('cloth', x - 2, 58, z - 2, 4, 2, 4);
    crown('iron', x - 1, 59, z - 1, 2, 1, 2);
  }
  const spikes = layer('spikes', 'crown', [0, 59, 1]);
  for (let i = 0; i < 12; i++) {
    const angle = ((i + 0.5) * Math.PI) / 6,
      x = Math.round(9 * Math.sin(angle)),
      z = 1 + Math.round(9 * Math.cos(angle));
    spikes('void', x - 1, 57, z - 1, 2, 6, 2);
    spikes('iron', x, 59, z, 1, i % 3 === 1 ? 6 : 8, 1);
    spikes('rim', x, 58, z + 1, 1, 2, 1);
  }
  const flame = layer('soul', 'crown', [0, 59, 1]);
  flame('fire', -3, 58, -1, 6, 5, 5);
  flame('eye', -1, 59, 2, 2, 5, 3);
  flame('fire', -2, 63, 0, 3, 3, 3);
  flame('fire', 0, 65, 1, 2, 3, 2);
  flame('eye', 1, 68, 1, 1, 1, 1);
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'L' : 'R';
    const pair =
      (draw) =>
      (...args) =>
        draw(...args, s);
    const part = (id, parent, x, y, z) => pair(layer(id + side, parent, [s * x, y, z]));
    const face = pair(skull);
    face('ash', 1, 41, 7, 5, 5, 2);
    face('void', 1, 42, 9, 5, 4, 1);
    face('fire', 2, 43, 10, 3, 2, 1);
    face('eye', 2, 43, 11, 2, 1, 1);
    face('ivory', 1, 46, 8, 5, 1, 2);
    face('bone', 4, 40, 8, 2, 2, 2);
    face('ivory', 1, 47, 8, 3, 2, 1);
    pair(flame)('fire', 4, 59, 0, 1, 4, 2);
    pair(flame)('eye', 3, 61, 1, 1, 2, 1);
    // Hands over the temples, with fingertips curling onto the brow.
    const grip = part('grip', 'head', 8, 42, 2);
    grip('wine', 6, 39, -2, 4, 10, 9);
    grip('flesh', 6, 43, 5, 3, 7, 4);
    for (let i = 0; i < 3; i++) {
      const y = 47 + 2 * i,
        x = 2 + (i === 1 ? 0 : 1);
      grip('wine', x + 1, y, 8, 7 - x, 1, 2);
      grip('flesh', x + 1, y, 10, 6 - x, 1, 1);
      grip('red', x, y, 9, 1, 1, 2);
    }
    grip('wine', 5, 49, 0, 3, 4, 7);
    grip('flesh', 3, 52, 1, 4, 2, 4);
    grip('red', 1, 53, 2, 3, 1, 2);
    grip('wine', 4, 40, 10, 5, 2, 2);
    grip('flesh', 4, 40, 12, 3, 1, 1);
    grip('wine', 6, 39, 6, 4, 4, 4);
    grip('red', 7, 41, 9, 1, 3, 1);
    // The lower hands meet at the sternum, leaving a luminous fissure.
    const ribs = part('ribs', 'spine', 11, 33, 2);
    ribs('wine', 7, 28, 4, 5, 10, 4);
    ribs('flesh', 8, 32, 6, 5, 5, 3);
    ribs('wine', 8, 36, 3, 4, 5, 5);
    ribs('red', 6, 36, 8, 5, 2, 2);
    for (let i = 0; i < 4; i++) {
      const x = 1 + Math.abs(i - 1),
        y = 27 + 3 * i;
      ribs('wine', x, y, 7, 9 - x, 2, 2);
      ribs('flesh', x, y + 1, 9, 9 - x, 1, 1);
      ribs('red', x, y, 10, 3, 1, 1);
      ribs('flesh', 6, y + 1, -6, 4, 2, 2);
    }
    const mantle = part('mantle', 'hips', 5, 21, 0);
    for (let i = 0; i < 3; i++) {
      const x = 2 + 2 * i,
        y = 3 + 2 * i;
      mantle('wine', x, y, -3, 2, 14, 7);
      mantle('flesh', x, y + 1, 3, 1, 11, 2);
      mantle('cloth', x, y + 4, -5, 2, 10, 2);
      mantle('void', x, y - 1, 2, 1, 3, 2);
      mantle('fold', x, 11 + i, -5, 3, 7, 11);
    }
    for (let i = 0; i < 8; i++) {
      const y = 14 + Math.floor(i / 2);
      mantle('rim', i, y, 6, 1, 1, 1);
      mantle(i % 2 ? 'iron' : 'silver', i, 18 + Math.floor(i / 3), 6, 1, 1, 1);
      mantle(i % 2 ? 'silver' : 'iron', i, 23 - Math.floor(i / 2), 6, 1, 1, 1);
      mantle('iron', i, y, -6, 1, 1, 1);
    }
    mantle('silver', 4, 16, 7, 2, 3, 1);
    mantle('void', 4, 17, 8, 1, 1, 1);
    const arm = part('upperArm', 'spine', 12, 34, 0);
    arm('wine', 10, 29, -4, 6, 8, 9);
    arm('flesh', 12, 26, -3, 5, 8, 7);
    for (let i = 0; i < 3; i++) {
      arm('cloth', 10 + i, 31 + 2 * i, -5, 6, 2, 10);
      arm('rim', 10 + i, 32 + 2 * i, 4, 6, 1, 2);
    }
    arm('iron', 13, 27, -3, 5, 2, 8);
    arm('cloth', 12, 22, -4, 1, 9, 2);
    const wrist = part('forearm', 'upperArm' + side, 15, 27, 0);
    wrist('wine', 14, 23, -2, 5, 5, 6);
    wrist('flesh', 16, 22, 0, 5, 5, 5);
    wrist('iron', 18, 21, 0, 2, 6, 6);
    wrist('wine', 20, 20, 2, 5, 4, 6);
    wrist('red', 21, 23, 3, 4, 1, 5);
    for (let i = 0; i < 3; i++) {
      wrist('flesh', 24, 20 + (i % 2), 2 + 2 * i, 3, 3, 1);
      wrist('wine', 26, 22 + (i % 2), 2 + 2 * i, 1, 3, 1);
      wrist('rim', 26, 24 + (i % 2), 2 + 2 * i, 1, 1, 1);
    }
    const spark = part('pyre', 'forearm' + side, 23, 24, 5);
    spark('fire', 21, 24, 3, 5, 4, 4);
    spark('eye', 22, 25, 6, 3, 3, 2);
    spark('fire', 22, 28, 4, 2, 3, 2);
    spark('eye', 24, 30, 4, 1, 2, 1);
    spark('fire', 26, 27, 4, 1, 2, 2);
  }
  // Leave air between the brow and circlet, even from an elevated camera.
  for (const part of parts) {
    const lift = ['crown', 'spikes', 'soul'].includes(part.id)
      ? 7
      : part.id === 'head' || part.parent === 'head'
        ? 2
        : 0;
    part.pivot[1] += lift;
    for (const shape of part.shapes) {
      shape.min[1] += lift;
      shape.max[1] += lift;
      // Voxkera includes both endpoints. Preserve one-cell teeth and chain links.
      shape.max = shape.max.map((v) => v - 1);
    }
  }
  return { parts, palette, sockets: [{ id: 'core', part: 'spine', position: [0, 32, 9] }] };
}
