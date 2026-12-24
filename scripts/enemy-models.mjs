import { griefKing } from './grief-king.mjs';
import { eclipseLord } from './eclipse-lord.mjs';
import { heroParts } from './hero-parts.mjs';

const sides = [-1, 1];
const suffix = (s) => (s < 0 ? 'L' : 'R');
const metals = {
  ink: '151321',
  dark: '302538',
  bronze: '95502b',
  gold: 'edb863',
  bone: 'f4d99e',
  horn: 'b18a62',
};

function model(colors, glow) {
  const { parts, palette, layer } = heroParts({ ...metals, ...colors }, glow);
  const sockets = [];
  function socket(id, part, ...position) {
    sockets.push({ id, part, position });
  }
  function pair(id, parent, x, y, z, s, index = '') {
    const draw = layer(id + suffix(s) + index, parent, [x * s, y, z]);
    return (...args) => draw(...args, s);
  }
  return { parts, palette, layer, pair, socket, sockets };
}

function stalker() {
  const m = model(
    { hide: '49303c', mane: '872e31', fire: 'e35224', eye: 'ffac34' },
    [1, 0.18, 0.01],
  );
  const hips = m.layer('hips', undefined, [0, 8, -2]);
  hips('dark', -3, 6, -6, 6, 6, 7);
  const chest = m.layer('spine', 'hips', [0, 10, 0]);
  chest('hide', -4, 8, -3, 8, 7, 9);
  chest('mane', -3, 13, -4, 6, 3, 8);
  const head = m.layer('head', 'spine', [0, 12, 5]);
  head('ink', -3, 9, 5, 6, 6, 6);
  head('horn', -2, 10, 10, 4, 3, 4);
  head('ink', -2, 11, 13, 4, 2, 2);
  head('dark', -2, 8, 10, 4, 1, 4);
  head('fire', -1, 9, 10, 2, 1, 3);
  for (let i = 0; i < 4; i++) {
    chest('fire', -1, 15, -4 + 2 * i, 2, 2 + (i % 2), 2);
    chest('mane', -1, 17 + (i % 2), -5 + 2 * i, 2, 1, 2);
  }
  for (const s of sides) {
    head('bone', 0, 14, 6, 3, 2, 5, s);
    head('horn', 2, 15, 4, 2, 2, 4, s);
    head('bone', 3, 17, 3, 1, 2, 3, s);
    head('ink', 1, 12, 10, 3, 2, 2, s);
    head('eye', 2, 12, 11, 2, 1, 2, s);
    head('eye', 3, 12, 8, 1, 1, 4, s);
    head('bone', 2, 10, 9, 2, 2, 3, s);
    head('bone', 1, 8, 13, 1, 3, 1, s);
    for (let i = 0; i < 3; i++) chest(i === 1 ? 'fire' : 'mane', 4, 10 + i, -3 + i * 3, 1, 4, 2, s);
    const arm = m.pair('upperArm', 'spine', 5, 12, 3, s);
    arm('dark', 4, 6, 1, 3, 7, 5);
    arm('hide', 4, 10, 0, 4, 5, 5);
    arm('mane', 5, 14, 0, 3, 2, 4);
    arm('fire', 6, 15, 0, 1, 2, 2);
    const paw = m.pair('forearm', 'upperArm' + suffix(s), 6, 7, 4, s);
    paw('ink', 5, 2, 2, 4, 6, 5);
    paw('mane', 5, 5, 3, 4, 1, 5);
    paw('hide', 5, 1, 4, 5, 3, 5);
    for (let i = 0; i < 3; i++) paw('bone', 5 + 2 * i, 0, 8, 1, 2, 3 - (i % 2), s);
    const thigh = m.pair('thigh', 'hips', 3, 9, -3, s);
    thigh('hide', 2, 4, -6, 4, 6, 5);
    thigh('mane', 3, 7, -6, 3, 3, 4);
    const shin = m.pair('shin', 'thigh' + suffix(s), 4, 5, -5, s);
    shin('dark', 3, 1, -7, 3, 5, 4);
    shin('ink', 2, 0, -6, 4, 2, 6);
    for (let i = 0; i < 2; i++) shin('horn', 2 + 2 * i, 0, -1, 1, 1, 2, s);
  }
  const tail = m.layer('tail', 'hips', [0, 9, -5]);
  tail('dark', -1, 8, -11, 2, 3, 6);
  tail('mane', -1, 10, -14, 2, 3, 4);
  tail('fire', -1, 12, -15, 2, 2, 3);
  m.socket('jaw', 'head', 0, 10, 14);
  return m;
}

function channeler() {
  const m = model(
    { robe: '413260', fold: '654683', rim: '9863aa', silk: 'ad3159', eye: 'ef72ff' },
    [0.8, 0.08, 1],
  );
  const hips = m.layer('hips', undefined, [0, 14, 0]);
  hips('ink', -4, 11, -3, 8, 5, 6);
  hips('bronze', -5, 13, -4, 10, 2, 8);
  hips('gold', -2, 13, 4, 4, 2, 1);
  const skirt = m.layer('skirt', 'hips', [0, 13, 0]);
  const chest = m.layer('spine', 'hips', [0, 15, 0]);
  chest('robe', -4, 15, -3, 8, 8, 6);
  chest('silk', -5, 20, -4, 10, 3, 8);
  chest('gold', -1, 18, 4, 2, 3, 1);
  chest('eye', -1, 19, 5, 2, 1, 1);
  const head = m.layer('head', 'spine', [0, 22, 0]);
  head('robe', -4, 22, -4, 8, 8, 8);
  head('fold', -3, 30, -4, 6, 2, 7);
  head('rim', -2, 32, -5, 4, 1, 5);
  head('ink', -3, 22, 3, 6, 7, 2);
  head('gold', -1, 28, 5, 2, 3, 1);
  head('eye', -1, 29, 6, 2, 1, 1);
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      skirt(i === 0 ? 'ink' : 'robe', 0, 1 + i * 4, -5 + i, 6 - i, 5, 10 - i * 2, s);
      skirt('fold', 4 - i, i * 4, -5 + i, 2, 5, 11 - i * 2, s);
      skirt('bronze', 4 - i, i * 4, 5 - i, 2, 1, 2, s);
      skirt('silk', 0, 2 + 4 * i, 5 - i, 2, 4, 1, s);
      head('fold', 3 - i, 23 + 2 * i, 4, 2, 6 - i, 2, s);
      head('gold', 3 - i, 24 + 2 * i, 6, 1, 2, 1, s);
    }
    head('ink', 0, 23, 5, 3, 5, 1, s);
    head('eye', 1, 25, 6, 2, 2, 1, s);
    head('rim', 2, 25, -5, 1, 5, 1, s);
    head('bronze', 1, 30, -4, 1, 2, 7, s);
    head('bronze', 4, 22, -3, 1, 7, 3, s);
    head('gold', 4, 28, -3, 1, 3, 1, s);
    const arm = m.pair('upperArm', 'spine', 5, 21, 0, s);
    arm('robe', 4, 15, -2, 4, 7, 4);
    arm('bronze', 4, 20, -3, 5, 3, 6);
    arm('gold', 5, 22, -3, 4, 1, 6);
    arm('dark', 5, 19, -3, 4, 2, 6);
    const cuff = m.pair('forearm', 'upperArm' + suffix(s), 6, 16, 0, s);
    cuff('fold', 5, 11, -2, 4, 6, 5);
    cuff('robe', 5, 10, -3, 5, 4, 7);
    cuff('gold', 5, 10, -3, 5, 1, 7);
    cuff('horn', 6, 8, 1, 3, 2, 3);
    cuff('bone', 6, 8, 3, 3, 1, 1);
  }
  const lamp = m.layer('censer', 'forearmR', [8, 9, 3]);
  lamp('gold', 7, 5, 3, 1, 4, 1);
  lamp('bronze', 5, 2, 1, 5, 4, 5);
  lamp('eye', 5, 3, 1, 5, 2, 5);
  for (const x of [5, 9]) for (const z of [1, 5]) lamp('gold', x, 2, z, 1, 4, 1);
  lamp('gold', 6, 1, 2, 3, 1, 3);
  m.socket('censer', 'censer', 7.5, 4, 3.5);
  return m;
}

// Each court has a different armour profile. The smaller guards keep the
// same joints for combat clips, but lose the boss's crown and back pieces.
function sentinel(id) {
  const bone = id === 'bone-tyrant',
    chaos = id === 'chaos-construct',
    tree = id === 'grove-guardian',
    rime = id === 'rime-sentry';
  const ice = rime || id === 'frost-warden';
  const colors = bone
    ? { plate: '624048', edge: 'c6986c', light: 'ffe2ab', cloth: '891d37', eye: 'ff283d' }
    : tree
      ? { plate: '68422c', edge: 'a17342', light: 'bbcf59', cloth: '406535', eye: 'cfff51' }
      : chaos
        ? { plate: '443b60', edge: '806288', light: 'ffb86c', cloth: '76295c', eye: 'ff53cf' }
        : {
            plate: '215085',
            edge: '4599bf',
            light: 'a4ebff',
            cloth: '18365b',
            eye: 'ddffff',
            bronze: '476389',
            gold: 'aed4eb',
            dark: '101f3d',
          };
  const m = model(
    colors,
    bone ? [1, 0.01, 0.04] : tree ? [0.34, 1, 0.06] : chaos ? [1, 0.04, 0.55] : [0.12, 0.85, 1],
  );
  const hips = m.layer('hips', undefined, [0, 14, 0]);
  hips('dark', -5, 11, -3, 10, 6, 6);
  hips('bronze', -6, 14, -4, 12, 2, 8);
  hips('gold', -2, 13, 4, 4, 3, 1);
  hips('ink', -1, 14, 5, 2, 1, 1);
  const chest = m.layer('spine', 'hips', [0, 16, 0]);
  chest('ink', -5, 16, -4, 10, 11, 8);
  chest('plate', -7, 21, -4, 14, 6, 8);
  chest('dark', -6, 19, 4, 12, 7, 1);
  chest('cloth', -6, 25, -5, 12, 3, 10);
  chest('bronze', -3, 19, 5, 6, 6, 1);
  chest('gold', -2, 18, 5, 4, 8, 1);
  chest('ink', -2, 20, 6, 4, 4, 1);
  chest('eye', -1, 19, 7, 2, 6, 1);
  chest('eye', -2, 21, 7, 4, 2, 1);
  const head = m.layer('head', 'spine', [0, 27, 1]);
  head('dark', -4, 27, -3, 8, 6, 8);
  head('ink', -4, 28, 4, 8, 4, 2);
  head(bone ? 'bone' : 'plate', -4, 31, -3, 8, 3, 9);
  head(bone ? 'horn' : 'edge', -3, 34, -2, 6, 1, 7);
  if (bone) {
    head('bone', -2, 26, 5, 4, 2, 2);
    head('bone', -1, 30, 6, 2, 2, 1);
    for (let x = -2; x < 2; x += 2) head('ink', x, 27, 7, 1, 1, 1);
    head('gold', -1, 33, 6, 2, 6, 1);
    head('eye', -1, 34, 7, 2, 2, 1);
  } else if (chaos || tree) {
    head('gold', -3, 28, 6, 6, 3, 1);
    head('ink', -2, 28, 7, 4, 3, 1);
    head('eye', -1, 28, 8, 2, 3, 1);
  } else {
    head('edge', -1, 27, 6, 2, 8, 1);
    head('light', -1, 31, 7, 2, 2, 1);
  }
  const cape = bone ? m.layer('cape', 'spine', [0, 26, -4]) : null;
  for (const s of sides) {
    const leg = m.pair('thigh', 'hips', 4, 13, 0, s);
    leg('dark', 2, 6, -2, 4, 8, 5);
    leg('plate', 3, 9, -3, 4, 5, 7);
    leg('bronze', 3, 9, -3, 4, 1, 7);
    const boot = m.pair('shin', 'thigh' + suffix(s), 4, 7, 0, s);
    boot('ink', 2, 0, -3, 5, 3, 9);
    boot('plate', 2, 1, -3, 5, 6, 7);
    boot('edge', 2, 2, 4, 5, 1, 2);
    boot('bronze', 2, 5, -3, 5, 2, 8);
    boot(bone ? 'bone' : 'edge', 3, 5, 5, 3, 3, 1);
    boot('gold', 4, 3, 4, 1, 3, 1);
    hips('cloth', 0, 7, 4, 2, 6, 1, s);
    hips('gold', 1, 8, 5, 1, 5, 1, s);
    for (let i = 0; i < 3; i++) {
      chest(bone ? 'horn' : 'plate', 3, 17 + 3 * i, 4, 3 + i, 2, 2, s);
      chest(bone ? 'bone' : 'edge', 2, 17 + 3 * i, 6, 3 + i, 1, 1, s);
      chest(bone ? 'bone' : 'edge', 5 + i, 18 + 3 * i, -3, 1, 1, 9, s);
      chest('bronze', 2 + i, 18 + 3 * i, -5, 2, 3, 1, s);
    }
    if (bone) {
      head('ink', 1, 28, 6, 3, 3, 1, s);
      head('eye', 1, 29, 7, 2, 1, 1, s);
      head('bone', 2, 28, 6, 2, 1, 1, s);
      head('bone', 3, 29, 5, 1, 3, 2, s);
      head('light', 1, 31, 6, 3, 1, 1, s);
      head('bronze', 0, 33, -4, 5, 2, 10, s);
      head('gold', 0, 33, 5, 5, 1, 2, s);
      head('dark', 0, 35, -3, 3, 1, 7, s);
      head('gold', 3, 34, 4, 2, 4, 2, s);
      head('bone', 4, 37, 4, 1, 3, 1, s);
      head('gold', 4, 34, -3, 1, 4, 2, s);
      cape('cloth', 0, 6, -7, 7, 21, 3, s);
      cape('dark', 2, 4, -8, 2, 22, 1, s);
      cape('bronze', 6, 5, -8, 1, 21, 2, s);
      cape('cloth', 4, 2, -7, 2, 9, 2, s);
      cape('gold', 0, 22, -8, 2, 4, 1, s);
      cape('cloth', 6, 10, -7, 3, 16, 2, s);
      cape('bronze', 8, 9, -7, 1, 17, 2, s);
      for (let i = 0; i < 4; i++) cape('gold', i, 21 - i, -9, 1, 2, 1, s);
    } else if (ice) {
      head('eye', 1, 29, 6, 3, 1, 1, s);
      if (!rime) head('light', 0, 35, -2, 1, 5, 3, s);
      head('plate', 3, 26, 3, 2, 6, 3, s);
      head('edge', 2, 27, 6, 1, 2, 1, s);
      head('light', 1, 30, 6, 3, 1, 1, s);
      if (!rime) {
        crystal(head, s, 2, 33, 0, 9);
        crystal(m.layer('spikeBack' + suffix(s), 'spine', [4 * s, 23, -6]), s, 4, 23, -6, 14);
      } else head('cloth', 3, 29, -4, 2, 5, 7, s);
    } else {
      head('bronze', 3, 27, -3, 2, 6, 9, s);
      head('gold', 3, 31, 6, 2, 2, 1, s);
      if (tree) {
        head('plate', 4, 32, 0, 2, 5, 2, s);
        head('plate', 5, 35, 0, 3, 2, 2, s);
        head('cloth', 6, 36, -1, 3, 2, 4, s);
        head('plate', 4, 36, 0, 1, 4, 2, s);
        head('plate', 8, 37, 0, 3, 2, 2, s);
        head('light', 9, 39, 0, 2, 1, 2, s);
        head('cloth', 3, 39, -1, 3, 2, 3, s);
        head('light', 3, 40, 1, 2, 1, 2, s);
        chest('cloth', 2, 21, -6, 4, 6, 2, s);
        chest('light', 4, 20, -6, 1, 4, 1, s);
      } else {
        chest('dark', 5, 24, -8, 4, 9, 5, s);
        chest('bronze', 5, 30, -8, 4, 2, 5, s);
        chest('eye', 6, 32, -7, 2, 5, 3, s);
        chest('gold', 5, 36, -8, 4, 1, 5, s);
        chest('dark', 4, 37, -9, 6, 1, 7, s);
        chest('eye', 6, 38, -7, 2, 1, 3, s);
        chest('gold', 6, 25, -9, 2, 4, 1, s);
      }
    }
    const arm = m.pair('upperArm', 'spine', 8, 25, 0, s);
    arm(bone ? 'horn' : 'dark', 7, 16, -2, 4, 10, 5);
    arm('bronze', 7, 18, -3, 4, 2, 7);
    const width = chaos && s === 1 ? 11 : bone || rime ? 6 : 8;
    arm('dark', 6, 22, -4, width, 5, 9);
    arm('bronze', 6, 23, -4, width, 1, 10);
    arm(tree || bone ? 'cloth' : 'plate', 6, 25, -4, width, 4, 9);
    arm(tree ? 'light' : 'edge', 7, 29, -3, width - 2, 1, 7);
    arm('gold', 7, 26, 5, width - 2, 1, 1);
    arm('gold', 8, 25, 5, 1, 3, 1);
    if (bone) {
      for (let i = 0; i < 3; i++) {
        arm('horn', 7 + 2 * i, 28, -2, 2, 3 + 2 * i, 4);
        arm('bone', 8 + 2 * i, 30 + 2 * i, -1, 1, 3, 2);
      }
    } else if (ice) {
      crystal(arm, s, 8, 27, 0, rime ? 4 : 12);
      if (!rime) crystal(arm, s, 10, 26, -3, 6);
    } else
      for (let i = 0; i < 3; i++)
        arm(tree ? 'cloth' : 'bronze', 7 + 2 * i, 27, -3, 1, 4 + (i % 2), 7);
    const fist = m.pair('forearm', 'upperArm' + suffix(s), 9, 17, 0, s);
    const w = bone ? 4 : chaos && s === 1 ? 9 : 6;
    fist('dark', 7, 10, -3, w, 8, 7);
    fist('plate', 7, 11, -4, w, 5, 9);
    fist('bronze', 7, 10, -4, w, 2, 9);
    fist('gold', 7, 15, -4, w, 1, 9);
    fist('edge', 8, 12, 5, w - 2, 3, 1);
    if (bone) {
      fist('cloth', 7, 10, -4, 4, 5, 9);
      fist('gold', 8, 11, 6, 2, 3, 1);
      for (let i = 0; i < 3; i++) fist('bone', 7 + i, 3 - i, 5 + i, 1, 4 + i, 2);
    }
    fist('ink', 7, 7, -2, w, 3, 7);
    for (let i = 0; i < 3; i++) {
      const x = 7 + Math.round((i * (w - 1)) / 2);
      fist(bone ? 'bone' : 'edge', x, 5 + (i % 2), 3, 1, 5, 3);
      fist(bone ? 'horn' : 'plate', x, 5 + (i % 2), 5, 1, 1, 2);
    }
    if (chaos) {
      const rear = m.pair('upperArm', 'spine', 7, 21, -5, s, '2');
      // Secondary limbs attach behind the main shoulder.

      rear('dark', 6, 17, -9, 11, 5, 5);
      rear('bronze', 12, 16, -10, 3, 7, 7);
      const hand = m.pair('forearm', 'upperArm' + suffix(s) + '2', 16, 19, -7, s, '2');

      hand('plate', 15, 10, -10, 5, 11, 6);
      hand('gold', 15, 14, -10, 5, 1, 6);
      hand('eye', 16, 16, -4, 3, 2, 1);
      for (let i = 0; i < 3; i++) hand('bronze', 15 + i * 2, 8, -9, 1, 4, 6);
    }
  }
  m.socket(bone ? 'heart' : 'core', 'spine', 0, 22, 8);
  if (chaos) m.socket('fist_r', 'forearmR', 11, 8, 5);
  return m;
}

function crystal(draw, s, x, y, z, height) {
  for (let i = 0; i < height; i++) {
    const w = i < height - 2 ? 3 : height - i;
    draw('edge', x + Math.floor(i / 2), y + i, z, w, 1, w, s);
    draw('light', x + Math.floor(i / 2), y + i, z + w - 1, 1, 1, 1, s);
  }
}

function spider(small) {
  const m = model(
    {
      shell: small ? '692831' : '382037',
      rim: small ? 'ab4934' : '743149',
      lava: 'ed451b',
      eye: 'ffb934',
    },
    [1, 0.21, 0.01],
  );
  const belly = m.layer('hips', undefined, [0, 10, -3]);
  belly('ink', -6, 7, -12, 12, 9, 12);
  belly('shell', -7, 9, -11, 14, 6, 10);
  belly('rim', -5, 15, -11, 10, 2, 10);
  belly('shell', -4, 17, -10, 8, 1, 8);
  const chest = m.layer('spine', 'hips', [0, 11, 0]);
  chest('shell', -5, 7, -1, 10, 7, 8);
  chest('rim', -4, 14, 0, 8, 1, 6);
  const head = m.layer('head', 'spine', [0, 11, 6]);
  head('ink', -5, 7, 6, 10, 6, 6);
  head('shell', -4, 13, 6, 8, 2, 5);
  for (const s of sides) {
    for (let i = 0; i < 4; i++) {
      const w = i === 0 || i === 3 ? 4 : 2;
      belly('lava', 0, 18, -10 + 2 * i, w, 1, 2, s);
      belly('eye', 0, 19, -10 + 2 * i, w - 1, 1, 2, s);
      belly('rim', 0, 8 + i * 2, -13, 5 - i, 2, 1, s);
      belly('lava', 0, 9 + i * 2, -14, 1 + (i % 2), 1, 1, s);
      belly('lava', 6, 10, -11 + 3 * i, 1, 4, 1, s);
      chest('lava', i, 14, 2 + i, 1, 2, 2, s);
    }
    if (!small) {
      for (let i = 0; i < 3; i++) {
        belly('rim', 4 + i, 15 + i, -10, 2, 3, 3, s);
        belly('horn', 5 + i, 17 + i, -10, 1, 3, 2, s);
        belly('bone', 6 + i, 19 + i, -10, 1, 2, 1, s);
      }
    }
    head('lava', 1, 9, 12, 3, 3, 1, s);
    head('eye', 1, 10, 13, 2, 2, 1, s);
    head('eye', 3, 12, 11, 1, 1, 2, s);
    head('eye', 5, 10, 9, 1, 2, 2, s);
    head('rim', 1, 7, 12, 3, 2, 2, s);
    head('horn', 2, 5, 13, 2, 3, 2, s);
    head('bone', 1, 4, 14, 2, 2, 1, s);
    head('rim', 1, 13, 10, 3, 1, 2, s);
    for (let i = 0; i < 4; i++) {
      const id = suffix(s) + i;
      const z = -6 + 4 * i,
        dir = i < 2 ? -1 : 1,
        spread = i === 0 || i === 3 ? 2 : 1;
      const upper = m.layer('legUpper' + id, 'spine', [4 * s, 10, z]);
      const knee = spread === 2 ? 11 : 14;
      for (let j = 0; j < 4; j++) {
        const x = 4 + Math.floor(((knee - 4) * j) / 4);
        upper(j === 2 ? 'rim' : 'shell', x, 9 + j, z + dir * j * spread - 1, 3, 4, 3, s);
      }
      const end = z + dir * 3 * spread;
      const lower = m.layer('legLower' + id, 'legUpper' + id, [knee * s, 14, end]);
      lower('rim', knee - 1, 12, end - 2, 4, 4, 4, s);
      lower('lava', knee, 15, end - 1, 2, 2, 2, s);
      for (let j = 0; j < 5; j++) {
        const w = j < 3 ? 3 : 2;
        lower(
          j === 1 ? 'lava' : j === 4 ? 'ink' : 'shell',
          knee + j,
          12 - 3 * j,
          end + dir * j - 1,
          w,
          3,
          w,
          s,
        );
      }
    }
  }
  m.socket('core', 'spine', 0, 14, 5);
  return m;
}

export function enemyModel(id) {
  switch (id) {
    case 'grief-king':
      return griefKing();
    case 'eclipse-lord':
      return eclipseLord();
    case 'ash-stalker':
      return stalker();
    case 'crypt-channeler':
      return channeler();
    case 'cinder-spider':
    case 'ember-widow':
      return spider(id === 'cinder-spider');
    case 'grove-guardian':
    case 'chaos-construct':
    case 'bone-tyrant':
    case 'rime-sentry':
    case 'frost-warden':
      return sentinel(id);
    default:
      throw new Error('Unknown enemy ' + id);
  }
}
