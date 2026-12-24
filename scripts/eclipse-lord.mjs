import { heroParts } from './hero-parts.mjs';

// Floating cuirass, with the broken lower plates and gauntlets suspended separately.
export function eclipseLord() {
  const { parts, palette, layer } = heroParts(
    {
      void: '100f17',
      black: '211e27',
      iron: '39343e',
      steel: '554e54',
      rim: '7b7070',
      shade: '59402e',
      brass: 'a67c45',
      gold: 'dfb970',
      eye: 'fff1b0',
    },
    [1, 0.56, 0.12],
  );
  const hips = layer('hips', undefined, [0, 20, 0]);
  hips('black', -5, 18, -3, 10, 8, 7);
  for (let i = 0; i < 4; i++) {
    const w = 1 + (i % 2);
    hips(i === 2 ? 'gold' : 'iron', -w, 1 + i * 4, 1, 2 * w, 2 + (i % 2), 2);
  }
  const chest = layer('spine', 'hips', [0, 22, 0]);
  chest('black', -8, 22, -5, 16, 14, 10);
  chest('iron', -12, 28, -4, 24, 9, 9);
  chest('steel', -9, 34, -4, 18, 5, 8);
  chest('void', -5, 27, 5, 10, 12, 2);
  chest('brass', -1, 18, 5, 2, 11, 1);
  chest('eye', -1, 22, 6, 2, 4, 1);
  const head = layer('head', 'spine', [0, 34, 5]);
  head('black', -4, 30, 5, 8, 10, 5);
  head('iron', -3, 33, 9, 6, 6, 2);
  head('void', -4, 31, 10, 8, 4, 2);
  head('brass', -1, 29, 12, 2, 9, 1);
  head('gold', -1, 28, 12, 2, 3, 2);
  head('eye', -1, 36, 13, 2, 2, 1);
  const halo = layer('halo', 'spine', [0, 32, -7]);
  halo('iron', -1, 45, -9, 2, 12, 3);
  halo('gold', -1, 48, -6, 2, 3, 1);
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'L' : 'R';
    const mirror =
      (draw) =>
      (...args) =>
        draw(...args, s);
    const skirt = mirror(layer('tasset' + side, 'hips', [6 * s, 22, 0]));
    for (let i = 0; i < 5; i++) {
      skirt('black', 4 + i, 6 + 3 * i, -3, 2 + i, 4, 6);
      skirt('iron', 4 + i, 8 + 3 * i, 2, 1 + i, 3, 2);
      skirt('steel', 4 + i, 10 + 3 * i, 3, 1 + i, 1, 1);
      skirt('brass', 4 + i, 9 + 3 * i, 4, 1, 3, 1);
    }
    skirt('void', 10, 9, -1, 2, 5, 3);
    skirt('steel', 11, 15, -2, 2, 2, 3);
    // Two concentric bands. Keep the halo behind the pauldrons during slams.
    const arc = mirror(layer('arc' + side, 'halo', [0, 32, -7]));
    for (const [radius, thickness, z] of [
      [19, 2, -8],
      [16, 1, -7],
    ]) {
      for (let x = 0; x < radius; x++) {
        const y = Math.round(Math.sqrt(radius * radius - x * x));
        const next = Math.round(Math.sqrt(radius * radius - (x + 1) ** 2));
        arc('black', x, 32 + next, z, 1, y - next + thickness, 2);
        if (radius === 19 && x % 3 === 0) arc('brass', x, 32 + y, z + 2, 1, 1, 1);
      }
    }
    for (const [x, y] of [
      [0, 51],
      [8, 49],
      [14, 44],
    ]) {
      arc('iron', x, y, -9, 2, 4, 3);
      arc('gold', x, y, -6, 1, 2, 1);
    }
    const breast = mirror(chest);
    for (let i = 0; i < 4; i++) {
      breast('iron', 1 + 2 * i, 23 + 2 * i, 4, 4, 5, 3);
      breast('steel', 1 + 2 * i, 26 + 2 * i, 7, 4, 2, 1);
      breast('gold', 1 + 2 * i, 25 + 2 * i, 8, 2, 1, 1);
      breast('brass', 1 + 2 * i, 24 + 2 * i, -6, 3, 1, 1);
      breast('steel', 5 + 2 * i, 35 - i, -4, 3, 3, 7);
    }
    const mask = mirror(head);
    mask('eye', 1, 33, 12, 3, 1, 1);
    mask('gold', 3, 34, 12, 2, 1, 1);
    mask('steel', 3, 31, 10, 2, 2, 3);
    mask('brass', 2, 30, 12, 2, 2, 1);
    mask('gold', 1, 34, 12, 1, 2, 1);
    mask('iron', 3, 35, 8, 2, 4, 3);
    for (let i = 0; i < 3; i++) {
      mask('brass', 1 + i, 36 + 2 * i, 9 - i, 1, 3, 3);
      mask('steel', 4 + i, 36 + 2 * i, 5 - i, 2, 3, 3);
      mask('gold', 4 + i, 38 + 2 * i, 7 - i, 1, 1, 1);
    }
    mask('rim', 6, 42, 2, 1, 2, 3);
    const arm = mirror(layer('upperArm' + side, 'spine', [14 * s, 34, 0]));
    arm('black', 11, 29, -5, 10, 9, 10);
    arm('iron', 14, 32, -5, 9, 8, 11);
    arm('steel', 15, 35, -6, 8, 6, 11);
    // Swept, fluted armour fins.
    for (let i = 0; i < 4; i++) {
      arm('iron', 13 + 2 * i, 34 + i, -5 - i, 4, 6 + 2 * i, 10);
      arm('steel', 14 + 2 * i, 35 + i, 4 - i, 3, 5 + 2 * i, 2);
      arm('rim', 15 + 2 * i, 39 + 3 * i, -5 - i, 2, 2, 10);
      arm('black', 14 + 2 * i, 32 + i, 6, 3, 2, 1);
      arm('steel', 14 + 2 * i, 34 + i, 6, 2, 1, 1);
    }
    arm('steel', 22, 38, -4, 3, 6, 6);
    arm('rim', 24, 42, -4, 2, 4, 4);
    arm('brass', 12, 30, 4, 2, 5, 1);
    arm('eye', 16, 27, 0, 2, 2, 2);
    arm('gold', 20, 27, -2, 1, 2, 2);
    const fist = mirror(layer('forearm' + side, 'upperArm' + side, [19 * s, 26, 0]));
    fist('void', 17, 13, -4, 11, 12, 10);
    fist('black', 16, 15, -5, 10, 10, 12);
    fist('iron', 19, 21, -5, 9, 5, 9);
    fist('black', 25, 19, -5, 5, 10, 10);
    fist('black', 28, 26, -4, 3, 6, 6);
    fist('steel', 30, 30, -3, 1, 4, 3);
    for (let i = 0; i < 5; i++) {
      const x = 17 + 2 * i,
        y = 23 - 2 * i;
      fist('brass', x, y, 7, 3, 1, 1);
      fist('gold', x + 1, y - 1, 7, 1, 2, 1);
      fist('brass', x, y, -6, 2, 2, 1);
      fist('gold', 27 - i, 23 + i, 4, 1, 2, 1);
    }
    fist('eye', 20, 20, 8, 2, 1, 1);
    fist('gold', 21, 16, 7, 1, 4, 1);
    fist('gold', 23, 18, 7, 1, 4, 1);
    fist('gold', 24, 21, 7, 2, 1, 1);
    fist('gold', 25, 22, 7, 1, 3, 1);
    fist('gold', 20, 15, 7, 1, 2, 1);
    fist('gold', 28, 16, 1, 1, 6, 1);
    fist('steel', 16, 11, -5, 14, 4, 13);
    fist('iron', 17, 10, -5, 12, 2, 13);
    fist('rim', 17, 14, -4, 12, 1, 12);
    fist('black', 20, 10, 8, 6, 6, 1);
    fist('brass', 21, 11, 9, 4, 4, 1);
    fist('iron', 22, 12, 10, 2, 2, 1);
    fist('steel', 28, 12, -3, 4, 7, 10);
    fist('rim', 31, 17, -2, 2, 4, 7);
    fist('black', 18, 6, -2, 10, 5, 9);
    for (let i = 0; i < 4; i++) {
      const x = 17 + i * 3,
        y = [4, 1, 0, 2][i];
      fist('void', x, y + 2, 3, 2, 7 - y, 5);
      fist('iron', x, y + 4, 7, 2, 3, 2);
      fist('gold', x, y + 3, 8, 1, 2, 1);
      fist('black', x, y, 6, 2, 3, 5);
      fist('steel', x, y, 11, 1, 1, 2);
    }
    fist('black', 15, 6, 2, 3, 4, 4);
    fist('iron', 14, 4, 4, 2, 4, 4);
    const chain = mirror(layer('chain' + side, 'forearm' + side, [29 * s, 12, 0]));
    for (let i = 0; i < 3; i++) {
      const y = 9 - 3 * i;
      chain('black', 29, y, 0, 3, 1, 1);
      chain('black', 29, y + 3, 0, 3, 1, 1);
      chain('iron', 29, y + 1, 0, 1, 2, 1);
      chain('black', 31, y + 1, 0, 1, 2, 1);
    }
  }
  return { parts, palette, sockets: [{ id: 'core', part: 'spine', position: [0, 24, 7] }] };
}
