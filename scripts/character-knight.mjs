import { regalia } from './knight-regalia.mjs';
import { readFileSync } from 'node:fs';

// Final Voxkera example (examples/character/public/characters/black-gold-knight.json).
// The source is kept intact so rebuilding the roster does not need the sibling checkout.
export function knightRecipe() {
  const model = JSON.parse(
    readFileSync(new URL('./black-gold-knight.json', import.meta.url), 'utf8'),
  );
  model.id = 'knight';
  model.sockets.push(
    { id: 'hand_l', part: 'sword-hand', position: [-28, 71, 7] },
    { id: 'hand_r', part: 'left-gauntlet', position: [15, 33, 5] },
  );
  const torso = model.parts.find((p) => p.id === 'torso');
  const belt = torso.shapes.filter((s) => s.min[1] <= 40);
  torso.shapes = torso.shapes.filter((s) => s.min[1] > 40);
  torso.parent = 'hips';
  model.parts.unshift({ id: 'hips', pivot: [0, 39, 0], shapes: belt });
  for (const name of ['left', 'right']) {
    // The test pose displays the lining. Carry its embroidery over to the back
    // of both panels so it stays visible from the expedition camera.
    const cloak = model.parts.find((p) => p.id === name + '-cloak');
    const embroidery = cloak.shapes.filter(
      (shape) => shape.color === 'fold' || shape.color === 'gold',
    );
    for (const { min, max, color } of embroidery) {
      cloak.shapes.push({
        kind: 'box',
        color: color === 'fold' ? 'facet' : color,
        min: [min[0], min[1], -13 - max[2]],
        max: [max[0], max[1], -13 - min[2]],
      });
    }
    const sign = name === 'left' ? 1 : -1;
    for (let i = 0; i < 7; i++) {
      const x = sign * (5 + 2 * i);
      cloak.shapes.push({
        kind: 'box',
        color: i % 2 ? 'gold' : 'goldLight',
        min: [x - 1, 38 + i * 2, -11],
        max: [x + 1, 40 + i * 2, -9],
      });
    }
    const leg = model.parts.find((p) => p.id === name + '-leg');
    const boot = model.parts.find((p) => p.id === name + '-boot');
    const [shaft, ...plates] = leg.shapes;
    leg.parent = 'hips';
    leg.shapes = [{ ...shaft, min: [shaft.min[0], 21, -4] }];
    const shin = {
      id: name + '-shin',
      parent: leg.id,
      pivot: [leg.pivot[0], 21, 0],
      shapes: [{ ...shaft, max: [shaft.max[0], 20, 4] }, ...plates],
    };
    model.parts.splice(model.parts.indexOf(boot), 0, shin);
    boot.parent = shin.id;
  }
  regalia(model);
  // All authored times are normalized to the clip, including contact at 0.5.
  function clip(id, duration, loop, tracks) {
    model.clips.push({
      id,
      duration,
      loop,
      tracks: Object.entries(tracks).map(([part, keys]) => ({
        part,
        interpolation: 'linear',
        keys: keys.map(([t, x = 0, y = 0, z = 0, height = 0]) => ({
          time: t * duration,
          rotation: [x, y, z],
          translation: [0, height, 0],
        })),
      })),
    });
  }
  const breathe = (a, b) => [
    [0, a],
    [0.5, b],
    [1, a],
  ];
  clip('idle', 3, true, {
    torso: breathe(0.02, -0.025),
    helmet: [
      [0, -0.09, 0.06],
      [0.5, -0.06, -0.06],
      [1, -0.09, 0.06],
    ],
    'raised-arm': [
      [0, -0.18, 0, -0.19],
      [0.5, -0.21, 0, -0.19],
      [1, -0.18, 0, -0.19],
    ],
    'sword-hand': breathe(-0.23, -0.27),
    'left-leg': [
      [0, 0.07, 0, 0.115],
      [1, 0.07, 0, 0.115],
    ],
    'right-leg': [
      [0, -0.07, 0, -0.115],
      [1, -0.07, 0, -0.115],
    ],
    'left-boot': [
      [0, -0.07, 0.1, -0.115],
      [1, -0.07, 0.1, -0.115],
    ],
    'right-boot': [
      [0, 0.07, -0.1, 0.115],
      [1, 0.07, -0.1, 0.115],
    ],
    'left-arm': [
      [0, -0.14, 0, 0.2],
      [0.5, -0.2, 0, 0.2],
      [1, -0.14, 0, 0.2],
    ],
    'left-cloak': breathe(0.04, 0.1),
    'right-cloak': breathe(0.11, 0.05),
    greatsword: [
      [0, 2.95, 0, -1.09],
      [0.5, 2.99, 0, -1.04],
      [1, 2.95, 0, -1.09],
    ],
  });
  for (const fast of [false, true]) {
    const pitch = fast ? 0.23 : 0.05,
      swing = fast ? 0.67 : 0.46;
    const tracks = {
      hips: [
        [0, 0, 0.09, 0, -1],
        [0.25, 0, 0, 0, 0.5],
        [0.5, 0, -0.09, 0, -1],
        [0.75, 0, 0, 0, 0.5],
        [1, 0, 0.09, 0, -1],
      ],
      torso: [
        [0, pitch, -0.17],
        [0.5, pitch, 0.17],
        [1, pitch, -0.17],
      ],
      helmet: breathe(-pitch - 0.09, -pitch),
      'left-arm': breathe(-swing, swing * 0.7),
      'raised-arm': breathe(-0.8, -0.88),
      'sword-hand': breathe(-1.86, -1.89),
      greatsword: [
        [0, 1.42 - pitch, 0, -0.08],
        [0.5, 1.5 - pitch, 0, -0.08],
        [1, 1.42 - pitch, 0, -0.08],
      ],
      mail: breathe(-0.1, -0.21),
    };
    for (const [side, sign] of [
      ['left', 1],
      ['right', -1],
    ]) {
      tracks[side + '-leg'] = breathe(swing * sign, -swing * sign);
      tracks[side + '-shin'] =
        sign > 0
          ? [
              [0, 0.24],
              [0.2, swing],
              [0.5, 0.04],
              [0.8, 0.13],
              [1, 0.24],
            ]
          : [
              [0, 0.04],
              [0.3, 0.13],
              [0.5, 0.24],
              [0.7, swing],
              [1, 0.04],
            ];
      tracks[side + '-boot'] = breathe(-0.14 * sign, 0.14 * sign);
      const tail = fast ? 0.47 : 0.21;
      tracks[side + '-cloak'] = breathe(tail + 0.1 * sign, tail - 0.1 * sign);
    }
    clip(fast ? 'charge' : 'walk', fast ? 0.55 : 0.72, true, tracks);
  }
  clip('dodge', 0.55, false, {
    hips: [
      [0],
      [0.18, 0.18, 0, 0, -6],
      [0.51, Math.PI, 0, 0, -7],
      [0.86, 5.9, 0, 0, -3],
      [1, 2 * Math.PI],
    ],
    torso: [[0], [0.25, 0.64], [0.73, 0.64], [1]],
    helmet: breathe(0, 0.66),
    'left-leg': breathe(0, -1.3),
    'right-leg': breathe(0, -1.3),
    'left-shin': breathe(0, 1.55),
    'right-shin': breathe(0, 1.55),
    'left-arm': breathe(0, -1.38),
  });
  clip('hurt', 0.31, false, {
    torso: [[0], [0.22, -0.23, -0.12], [1]],
    helmet: [[0], [0.21, -0.37], [1]],
  });
  clip('die', 1.2, false, {
    hips: [[0], [0.43, -0.23, 0, 0, -9], [1, -1.55, 0, 0.12, -30]],
    'left-arm': breathe(0, -0.88),
    helmet: [[0], [1, 0.33]],
  });
  // Channel the blade from the lowered guard through the attack and back.
  // Local pitch compensates for both arm joints, so the tip follows the arc.
  const strike = (id, twist, arm, elbow, blade) => {
    const pose = (rest, wind, contact, follow) => [
      [0, ...rest],
      [0.32, ...wind],
      [0.5, ...contact],
      [0.68, ...follow],
      [1, ...rest],
    ];
    clip(id, 1, false, {
      torso: twist,
      helmet: pose([-0.08], [-0.18, 0.2], [-0.11, -0.16], [-0.08]),
      'raised-arm': pose([-0.18, 0, -0.19], ...arm),
      'sword-hand': pose([-0.23], ...elbow),
      greatsword: pose([2.95, 0, -1.09], ...blade),
      'left-arm': pose([-0.16], [-0.8], [0.31], [0.45]),
      'left-cloak': pose([0.06], [0.24], [0.39], [0.52]),
      'right-cloak': pose([0.1], [0.31], [0.56], [0.28]),
    });
  };
  for (const [id, wind, follow] of [
    ['knight-cut', 0.57, 0.51],
    ['knight-cleave', 0.98, 1.07],
  ]) {
    strike(
      id,
      [[0], [0.32, -0.14, -wind], [0.5, 0.14, 0.12], [0.67, 0.22, follow], [1]],
      [
        [-0.61, 0, -0.46],
        [-1.1, 0, -0.1],
        [-0.72, 0, 0.28],
      ],
      [[-0.78], [-0.42], [-0.33]],
      [
        [2.6, -0.65, 0.71],
        [3, 0.24, -0.27],
        [2.46, 0.53, -0.94],
      ],
    );
  }
  strike(
    'knight-verdict',
    [[0], [0.32, -0.31, -0.23], [0.5, 0.37, 0.31], [0.67, 0.42, 0.3], [1]],
    [[-2.25], [-0.95], [-0.64]],
    [[-0.94], [-0.37], [-0.3]],
    [
      [2.98, 0, -0.17],
      [2.99, 0, -0.14],
      [2.61, 0, -0.2],
    ],
  );
  strike(
    'knight-whirl',
    [
      [0],
      [0.22, 0, -0.68],
      [0.38, 0.05, 1.3],
      [0.5, 0.07, 3.2],
      [0.66, 0.08, 5.51],
      [0.81, 0.06, 6.53],
      [1, 0, 2 * Math.PI],
    ],
    [
      [-0.82, 0, -0.53],
      [-1.18, 0, -0.52],
      [-0.86, 0, -0.51],
    ],
    [[-0.53], [-0.37], [-0.42]],
    [
      [2.94, -0.44, 0.44],
      [3.02, -0.58, 0.43],
      [2.91, -0.5, 0.46],
    ],
  );
  clip('cast', 1, false, {
    'left-arm': breathe(-0.15, -1.63),
    'raised-arm': breathe(-0.18, -1.42),
    torso: breathe(0, 0.17),
  });
  return model;
}
