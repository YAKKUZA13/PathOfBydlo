import { heroParts } from './hero-parts.mjs';

const common = {
  ink: '161420',
  hide: '46291f',
  strap: '83432b',
  stitch: 'ba7040',
  gold: 'e5af55',
  steel: '87939a',
  bone: 'e0c895',
  skin: 'ad6744',
  light: 'd99868',
};
const ranger = {
  ...common,
  shade: '132829',
  cloth: '234739',
  fold: '417157',
  edge: '8b9952',
  scarf: 'ae3721',
  silk: 'ee6b2e',
  eye: 'ffca60',
};
const druid = {
  ...common,
  shade: '192936',
  cloth: '15534d',
  fold: '238176',
  edge: '59ab85',
  fur: '503125',
  mane: '865239',
  tip: 'bf8651',
  ash: 'b5a48b',
  eye: '27b58b',
};

// Both use the same wrist and knee anchors as the lich. Width changes around each joint.
export function wildHero(id) {
  const elder = id === 'druid';
  const { parts, palette, sockets, layer } = heroParts(
    elder ? druid : ranger,
    elder ? [0.03, 0.54, 0.32] : [1, 0.49, 0.09],
  );
  const hips = layer('hips', undefined, [0, 28, 0]);
  const chest = layer('spine', 'hips', [0, 32, 0]);
  const head = layer('head', 'spine', [0, 50, 0]);
  const waist = elder ? 8 : 6;
  hips('ink', -waist, 25, -4, 2 * waist, 9, 8);
  hips('hide', -waist - 1, 29, -5, 2 * waist + 2, 4, 10);
  hips('stitch', -waist - 1, 32, -5, 2 * waist + 2, 1, 11);
  hips('gold', -2, 29, 5, 4, 4, 2);
  hips('ink', -1, 30, 7, 2, 2, 1);
  hips('strap', waist - 1, 25, 2, 4, 6, 5);
  hips('stitch', waist - 1, 28, 7, 4, 2, 1);
  hips('gold', waist, 27, 8, 1, 2, 1);
  chest('shade', -waist, 32, -4, waist * 2, 15, 8);
  chest('cloth', -waist - 1, 37, -5, waist * 2 + 2, 11, 10);
  chest('hide', -8, 43, -5, 16, 6, 10);
  head('skin', -5, 51, -4, 10, 10, 9);
  head('ink', -5, 55, 5, 10, 3, 1);
  for (const [side, suffix] of [
    [-1, 'L'],
    [1, 'R'],
  ]) {
    const mirror =
      (fn) =>
      (...args) =>
        fn(...args, side);
    const arm = mirror(layer('upperArm' + suffix, 'spine', [10 * side, 48, 0]));
    const hand = mirror(layer('forearm' + suffix, 'upperArm' + suffix, [10 * side, 36, 0]));
    const thigh = mirror(layer('thigh' + suffix, 'hips', [side * 4, 28, 0]));
    const shin = mirror(layer('shin' + suffix, 'thigh' + suffix, [side * 4, 16, 0]));
    const foot = mirror(layer('foot' + suffix, 'shin' + suffix, [side * 4, 4, 0]));
    const face = mirror(head);
    const w = elder ? 6 : 5;
    thigh('ink', 1, 15, -3, w, 14, 7);
    thigh('hide', 1, 21, -4, w, 6, 8);
    thigh('strap', 1, 22, -4, w, 2, 9);
    shin('hide', 1, 4, -3, w, 13, 6);
    shin('strap', 1, 13, -4, w, 3, 8);
    shin('stitch', 1, 7, -3, w, 1, 7);
    shin(elder ? 'mane' : 'steel', 2, 12, 4, w - 2, 4, 1);
    foot('ink', 1, 0, -3, w + 1, 4, 10);
    foot('hide', 1, 2, -3, w + 1, 4, 9);
    foot('strap', 1, 2, 5, w + 1, 2, 3);
    foot('gold', w, 3, 4, 1, 1, 2);
    arm(elder ? 'skin' : 'shade', 8, 36, -3, w, 13, 6);
    arm('strap', 8, 37, -3, w, 2, 7);
    hand('hide', 8, 28, -3, w, 9, 6);
    hand(elder ? 'skin' : 'strap', 8, 24, -2, 5, 5, 5);
    for (const y of [29, 35]) hand('stitch', 8, y, -3, w, 1, 7);
    for (let i = 0; i < 3; i++) hand(elder ? 'light' : 'hide', 8, 24 + i, 3, 4, 1, 1 + (i % 2));
    hand('gold', 9, 32, 3, 2, 2, 1);
    face('eye', 2, 56, 6, 2, 1, 1);
    if (elder) {
      // Three layers of uneven locks, with light tips breaking up the silhouette.
      arm('fur', 7, 42, -6, 9, 8, 12);
      arm('mane', 7, 48, -5, 8, 4, 10);
      for (let i = 0; i < 5; i++) {
        const y = 39 + ((i * 3) % 5);
        arm(i % 2 ? 'mane' : 'fur', 12 + (i % 3), y, -6 + i * 2, 3, 8, 2);
        arm('tip', 13 + (i % 3), y - 1, -6 + i * 2, 2, 2, 2);
        arm(i % 2 ? 'tip' : 'mane', 7 + i, 48 + (i % 3), -5 + i * 2, 3, 4, 3);
        mirror(chest)('mane', 3 + i, 41 + (i % 3), 5, 2, 10, 2);
      }
      arm('bone', 10, 40, 6, 2, 6, 2);
      arm('gold', 10, 44, 7, 2, 2, 2);
      arm('bone', 10, 39, 7, 1, 2, 1);
      hand('cloth', 8, 30, -3, 7, 5, 7);
      hand('bone', 11, 30, 4, 2, 5, 1);
      face('mane', 4, 51, -4, 3, 10, 9);
      face('ash', 3, 53, 4, 2, 7, 2);
      face('bone', 1, 58, 5, 4, 1, 2);
      // The tines fork in depth as well as across the head.
      face('hide', 4, 60, -2, 5, 3, 4);
      face('gold', 7, 61, -2, 2, 3, 4);
      face('tip', 8, 62, -2, 4, 3, 3);
      face('ash', 10, 64, -3, 4, 3, 3);
      face('bone', 13, 66, -4, 2, 5, 3);
      face('bone', 14, 70, -3, 1, 3, 2);
      face('ash', 14, 67, -5, 4, 2, 2);
      face('bone', 17, 68, -6, 2, 4, 2);
      face('bone', 18, 71, -7, 1, 2, 2);
      face('ash', 8, 64, 0, 2, 5, 2);
      face('bone', 8, 68, 1, 1, 3, 2);
      face('bone', 11, 65, -6, 2, 2, 4);
      face('bone', 11, 67, -7, 1, 3, 2);
      face('gold', 13, 67, -4, 2, 1, 3);
      const kilt = mirror(layer('kilt' + suffix, 'hips', [side * 4, 29, 4]));
      for (let i = 0; i < 4; i++) {
        const y = 12 + 2 * i + Number(side > 0);
        kilt(i % 2 ? 'shade' : 'cloth', 2 * i, y, 4, 2, 29 - y, 2);
        kilt('fold', 2 * i, y, 6, 2, 2, 1);
      }
      kilt('gold', 1, 17, 6, 1, 11, 1);
      kilt('bone', 3, 21, 6, 1, 5, 1);
    } else {
      arm('hide', 7, 43, -4, 6, 6, 8);
      arm(side < 0 ? 'steel' : 'fold', 7, 47, -4, 6, 3, 8);
      arm('gold', 9, 46, 4, 2, 2, 1);
      arm('cloth', 8, 41, -3, 5, 2, 6);
      hand('steel', 10, 30, 3, 2, 5, 1);
      face('cloth', 5, 51, -5, 2, 10, 10);
      face('fold', 5, 54, 4, 2, 7, 2);
      face('edge', 5, 58, 6, 1, 3, 1);
      face('ink', 4, 54, 5, 1, 5, 1);
      face('scarf', 3, 50, 5, 3, 5, 2);
      mirror(hips)('cloth', 3, 22, -4, 4, 7, 8);
      mirror(hips)('fold', 4, 23, 4, 3, 2, 1);
    }
  }
  if (elder) {
    head('fur', -6, 52, -6, 12, 10, 6);
    head('mane', -5, 61, -5, 10, 2, 9);
    for (let i = -2; i <= 2; i++) {
      head(i % 2 ? 'fur' : 'mane', i * 2 - 1, 62, -6, 2, 3 - Math.abs(i), 8);
      head('tip', i * 2 - 1, 55 + (i % 2), -7, 2, 7, 2);
    }
    head('gold', -2, 56, -8, 4, 2, 2);
    head('cloth', -6, 59, 3, 12, 2, 3);
    head('gold', -2, 58, 6, 4, 4, 1);
    head('eye', -1, 59, 7, 2, 2, 1);
    head('light', -1, 54, 6, 2, 4, 2);
    const beard = layer('beard', 'head', [0, 54, 5]);
    beard('hide', -5, 48, 4, 10, 6, 4);
    for (let i = -2; i <= 2; i++) {
      const y = 43 + Math.abs(i) * 2;
      beard(i % 2 ? 'mane' : 'tip', i * 2 - 1, y, 7, 2, 11 - Math.abs(i) * 2, 2);
    }
    beard('ash', -1, 42, 9, 2, 10, 1);
    beard('gold', -2, 44, 8, 4, 2, 3);
    chest('gold', -2, 37, 5, 4, 4, 2);
    chest('eye', -1, 38, 7, 2, 2, 1);
    const pelt = layer('pelt', 'spine', [0, 47, -5]);
    pelt('fur', -10, 32, -8, 20, 17, 4);
    for (let i = -5; i <= 5; i++) {
      const y = 18 + Math.abs(i) * 2 + (i % 2) * 2;
      pelt(i % 2 ? 'mane' : 'fur', 2 * i - 1, y, -9 + (i % 2), 2, 48 - y, 4);
      pelt('tip', 2 * i - 1, y, -9 + (i % 2), 2, 3, 4);
      pelt('bone', 2 * i, 35 + Math.abs(i), -11, 1, 2, 2);
    }
    pelt('gold', -2, 33, -12, 4, 4, 2);
    pelt('eye', -1, 34, -13, 2, 2, 1);
  } else {
    head('cloth', -6, 58, -6, 12, 5, 12);
    head('fold', -5, 63, -5, 10, 1, 9);
    head('cloth', -4, 64, -6, 8, 1, 8);
    head('fold', -3, 65, -7, 6, 1, 6);
    head('shade', -2, 64, -9, 4, 2, 3);
    head('edge', -1, 65, -10, 2, 1, 3);
    for (let i = 0; i < 5; i++) {
      head(i % 2 ? 'silk' : 'scarf', 5 + i, 60 + i, -3 - i, 2, 3, 2);
    }
    head('gold', 6, 59, -2, 2, 3, 2);
    head('shade', -5, 53, -7, 10, 9, 3);
    head('fold', -4, 60, -8, 8, 4, 4);
    head('edge', -4, 59, 6, 8, 1, 1);
    head('shade', -3, 58, 6, 6, 1, 2);
    head('gold', -1, 59, 7, 2, 2, 1);
    head('ink', -5, 54, 5, 10, 2, 1);
    head('scarf', -5, 51, 5, 10, 4, 3);
    head('silk', -3, 53, 8, 6, 1, 1);
    chest('scarf', -7, 47, -6, 14, 5, 13);
    chest('silk', -6, 49, 7, 12, 2, 1);
    for (let i = 0; i < 7; i++) {
      chest('strap', i * 2 - 7, 34 + i * 2, 5, 3, 4, 1);
      chest('stitch', i * 2 - 7, 34 + i * 2, 6, 1, 1, 1);
    }
    chest('gold', 0, 41, 6, 3, 3, 1);
    chest('shade', 1, 42, 7, 1, 1, 1);
    const cloak = layer('cloak', 'spine', [0, 47, -6]);
    for (let i = -5; i < 4; i++) {
      const y = 15 + (i + 5) + Math.abs(i % 3);
      cloak(i % 2 ? 'shade' : 'cloth', 2 * i, y, -8 + (i % 2), 2, 49 - y, 4);
      cloak('edge', 2 * i, y, -9 + (i % 2), 2, 1, 3);
      cloak('fold', 2 * i + 1, y + 1, -9 + (i % 2), 1, 45 - y, 1);
    }
    const scarf = layer('scarf', 'spine', [-6, 50, -6]);
    scarf('scarf', -8, 36, -11, 4, 15, 3);
    scarf('silk', -8, 37, -12, 4, 2, 1);
    scarf('scarf', -10, 32, -12, 3, 12, 2);
    const quiver = layer('quiver', 'spine', [3, 40, -9]);
    quiver('hide', 1, 28, -14, 7, 21, 6);
    quiver('strap', 2, 30, -15, 2, 16, 1);
    quiver('gold', 3, 37, -16, 3, 3, 1);
    for (const y of [28, 42, 47]) quiver('stitch', 1, y, -14, 7, 2, 6);
    for (let i = 0; i < 3; i++) {
      const x = 2 + i * 2,
        y = 57 + (i % 2) * 3;
      quiver('gold', x, 48, -12, 1, y - 48, 1);
      quiver(i % 2 ? 'silk' : 'bone', x, y - 4, -13, 1, 5, 3);
    }
  }
  return { parts, palette, sockets };
}
