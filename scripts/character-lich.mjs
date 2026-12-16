import { heroParts } from './hero-parts.mjs';
// Twice the resolution of the humanoid rig. +Z faces the viewer.
export function lich() {
  const colors = {
    ink: '100e19',
    shade: '211b2b',
    wool: '34293c',
    fold: '51394a',
    rim: '785161',
    wine: '671f39',
    garnet: 'a7384d',
    leather: '573023',
    bronze: '996032',
    gold: 'e4ad55',
    tooth: 'b77e49',
    ivory: 'c69a62',
    bone: 'e0bc81',
    eye: 'ff4053',
    void: '07040c',
  };
  const { parts, palette, layer, sockets } = heroParts(colors, [1, 0.03, 0.09]);
  const hips = layer('hips', undefined, [0, 28, 0]);
  hips('ink', -5, 24, -3, 10, 10, 6);
  hips('leather', -6, 29, -4, 12, 3, 8);
  for (const y of [29, 31]) hips('bronze', -6, y, -4, 12, 1, 9);
  hips('gold', -2, 29, 5, 4, 3, 1);
  hips('garnet', -1, 30, 6, 2, 1, 1);
  hips('leather', 4, 24, 2, 3, 6, 4);
  hips('bronze', 4, 27, 6, 3, 1, 1);
  hips('gold', 5, 26, 6, 1, 2, 1);
  const chest = layer('spine', 'hips', [0, 32, 0]);
  chest('shade', -5, 32, -3, 10, 16, 6);
  chest('wool', -6, 37, -4, 12, 12, 8);
  chest('shade', -8, 43, -4, 16, 6, 8);
  chest('wine', -6, 47, -5, 12, 5, 10);
  chest('garnet', -5, 49, 5, 10, 1, 1);
  for (const back of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) {
        chest('fold', i + 1, 36 + i * 2, back * 4, 1, 5, 1, s);
        chest(i % 2 ? 'gold' : 'bronze', i + 1, 41 + i, back * 5, 1, 1, 1, s);
      }
    }
    chest('gold', -1, 39, back * 5, 2, 4, 1);
    chest('garnet', -1, 40, back * 6, 2, 2, 1);
  }
  const head = layer('head', 'spine', [0, 50, 0]);
  head('ink', -6, 50, -6, 12, 12, 11);
  head('wool', -7, 53, -7, 14, 9, 10);
  head('fold', -6, 62, -6, 12, 2, 10);
  head('wine', -5, 62, 3, 10, 1, 2);
  head('bronze', -1, 61, 6, 2, 1, 2);
  head('wool', -4, 64, -5, 8, 1, 8);
  head('shade', -5, 49, -8, 10, 12, 2);
  head('wine', -2, 50, -9, 4, 10, 1);
  head('gold', -1, 55, -10, 2, 2, 1);
  head('ivory', -5, 54, 4, 10, 7, 4);
  head('bone', -4, 60, 4, 8, 2, 4);
  for (let i = 0; i < 6; i++) {
    const half = 3 - Math.floor(i / 2);
    head('ivory', -half, 53 - i, 7 + i * 2, half * 2, 6 - (i % 2), 2);
    head('bone', -1, 58 - i, 7 + i * 2, 2, 1, 2);
    if (i < 5) head('tooth', -half, 52 - i, 7 + i * 2, half * 2, 1, 1);
  }
  head('void', -1, 52, 16, 2, 1, 1);
  const train = layer('skirt', 'hips', [0, 29, -5]);
  for (const [side, suffix] of [
    [-1, 'L'],
    [1, 'R'],
  ]) {
    const band =
      (fn) =>
      (...args) =>
        fn(...args, side);
    const mask = band(head);
    mask('fold', 5, 50, -3, 2, 11, 7);
    mask('rim', 5, 57, 3, 1, 5, 2);
    mask('bronze', 6, 53, 3, 1, 3, 1);
    mask('void', 2, 54, 7, 4, 5, 3);
    mask('eye', 4, 56, 10, 1, 1, 1);
    mask('ivory', 2, 59, 7, 3, 1, 3);
    mask('ivory', 4, 53, 5, 2, 2, 3);
    mask('void', 2, 53, 12, 1, 2, 2);
    for (let i = 0; i < 3; i++) mask('bone', 4 - i, 51 - i, 7 + i * 2, 1, 2, 1);
    const arm = band(layer('upperArm' + suffix, 'spine', [side * 10, 48, 0]));
    arm('shade', 8, 36, -2, 4, 12, 4);
    arm('wool', 7, 43, -4, 6, 6, 8);
    arm('fold', 7, 49, -3, 6, 2, 6);
    arm('bronze', 8, 44, -4, 5, 1, 9);
    for (let i = 0; i < 3; i++) {
      arm('ink', 10 + i, 39 + i, -4 + i * 3, 2, 6, 2);
      arm('tooth', 9 + i * 2, 49, -3, 2, 3 + i, 2);
      arm('ivory', 10 + i * 2, 51 + i, -3, 1, 3, 2);
    }
    const cuff = band(layer('forearm' + suffix, 'upperArm' + suffix, [side * 10, 36, 0]));
    cuff('wool', 8, 29, -2, 4, 8, 4);
    cuff('fold', 7, 28, -3, 6, 3, 6);
    cuff('bronze', 7, 28, -3, 6, 1, 6);
    cuff('shade', 10, 24, -4, 3, 4, 2);
    cuff('tooth', 8, 24, -2, 4, 4, 4);
    for (let i = 0; i < 3; i++) cuff('bone', 8, 24 + i, 2, 4, 1, 1 + (i % 2));
    cuff('ivory', 7, 26, 0, 2, 2, 3);
    const thigh = band(layer('thigh' + suffix, 'hips', [side * 3.5, 28, 0]));
    thigh('ink', 0, 15, -3, 5, 14, 6);
    const shin = band(layer('shin' + suffix, 'thigh' + suffix, [side * 3, 16, 0]));
    shin('leather', 1, 4, -2, 4, 13, 4);
    shin('bronze', 1, 7, -2, 4, 1, 5);
    const boot = band(layer('foot' + suffix, 'shin' + suffix, [side * 3, 4, 0]));
    boot('ink', 2, 0, -3, 4, 5, 9);
    boot('leather', 2, 2, 4, 4, 3, 4);
    boot('bronze', 2, 2, 7, 4, 1, 1);
    const front = band(layer('panel' + suffix, 'hips', [side * 3, 29, 4]));
    const tail = band(train);
    // Fold the cloth out in steps below the knee, leaving the boots visible.
    for (let i = 0; i < 3; i++) {
      const y = 2 + ((i * 3 + (side < 0 ? 2 : 0)) % 6);
      tail(['wine', 'fold', 'shade'][i], 2 * i, y, -5 - (i % 2), 2, 29 - y, 3);
      front(['wine', 'shade', 'wool'][i], i * 2, y + 2, 3 + (i % 2), 2, 27 - y, 2);
      if (i === 0) front('bronze', 1, 12, 5, 1, 17, 1);
      if (i === 1) front('gold', 2, 22, 6, 1, 2, 1);
    }
    for (let i = 0; i < 4; i++) {
      const y = 2 + ((i * 3 + (side < 0 ? 3 : 0)) % 5);
      tail(i % 2 ? 'wool' : 'shade', 5, y, -5 + i * 2, 2, 28 - y, 2);
      tail(i % 2 ? 'shade' : 'fold', 6, y, -5 + i * 2, 2, 18 - i * 2, 1);
      tail('bronze', i, 19 + i, -6, 1, 1, 1);
    }
    tail('wool', 7, 2, -6, 2, 10, 3);
    tail('shade', 8, 2, -7, 2, 6, 3);
    front('shade', 5, 4, 2, 2, 22, 3);
    front('fold', 6, 5, 4, 1, 14, 2);
    front('wool', 7, 3, 2, 1, 9, 3);
    front('ink', 3, 4, 5, 1, 14, 1);
    front('bronze', 4, 16, 6, 1, 2, 1);
    tail('wine', 1, 3, -7, 2, 14, 3);
    tail('gold', 1, 14, -8, 1, 2, 1);
  }
  return { parts, palette, sockets };
}
