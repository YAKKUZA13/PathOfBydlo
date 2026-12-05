import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';

const box = (min, max, color) => ({ kind: 'box', min, max, color });
const ell = (center, radii, color) => ({ kind: 'ellipsoid', center, radii, color });
const part = (id, parent, pivot, shapes) => ({ id, parent, pivot, shapes });
const track = (part, keys) => ({
  part,
  interpolation: 'linear',
  keys: keys.map(([time, rotation, translation = [0, 0, 0]]) => ({ time, rotation, translation })),
});

const directions = ['front', 'side', 'back', 'three-quarter'];
const down = new Vector3(0, -1, 0);

function boneRotation(direction) {
  const rotation = new Quaternion();
  Quaternion.FromUnitVectorsToRef(down, direction, rotation);
  return rotation;
}

// Author wrist positions, then bake the two rigid bones into normal recipe keys.
function poseArm(side, wristPosition, elbowDirection) {
  const shoulder = new Vector3(side * 5, 24, 0);
  const goal = Vector3.FromArray(wristPosition).subtract(shoulder);
  const distance = Math.min(10.98, goal.length());
  const axis = goal.normalize();
  const pole = Vector3.FromArray(elbowDirection);
  const outward = pole.subtract(axis.scale(Vector3.Dot(pole, axis))).normalize();
  const along = (36 - 25 + distance ** 2) / (2 * distance);
  const elbow = axis.scale(along).add(outward.scale(Math.sqrt(36 - along ** 2)));
  const upper = boneRotation(elbow.normalizeToNew());
  const forearm = boneRotation(axis.scale(distance).subtract(elbow).normalize());
  return [
    upper.toEulerAngles().asArray(),
    upper.conjugate().multiply(forearm).toEulerAngles().asArray(),
  ];
}

const guard = [
  [-5, 13.4, 1.4],
  [5, 13.4, 1.4],
];
const bowAim = [
  [-3.4, 22.8, 10.5],
  [-2.9, 22.4, 4.1],
];
const crossbowAim = [
  [1.0, 20.8, 9.0],
  [1.0, 21.3, 5.7],
];

function gesture(id, poses, lean = [0, 0, 0]) {
  const motion = [[0, guard], ...poses, [1, guard]];
  const tracks = [
    track('spine', [
      [0, [0, 0, 0]],
      [0.39, lean],
      [0.64, lean],
      [1, [0, 0, 0]],
    ]),
  ];
  for (const [index, side, suffix] of [
    [0, -1, 'L'],
    [1, 1, 'R'],
  ]) {
    const poses = motion.map(([time, hands]) => [
      time,
      ...poseArm(side, hands[index], [side, -0.48, -0.85]),
    ]);
    tracks.push(
      track(
        `upperArm${suffix}`,
        poses.map(([time, upper]) => [time, upper]),
      ),
      track(
        `forearm${suffix}`,
        poses.map(([time, , lower]) => [time, lower]),
      ),
    );
  }
  return { id, duration: 1, loop: false, tracks };
}

function heroActions() {
  return [
    gesture('bow-draw', [
      [
        0.21,
        [
          [-4.8, 19.5, 7.3],
          [-2.7, 19.1, 7.1],
        ],
      ],
      [0.47, bowAim],
      [0.5, bowAim],
      [
        0.61,
        [
          [-3.4, 22.8, 10.4],
          [-0.8, 23, 0.8],
        ],
      ],
      [
        0.76,
        [
          [-4.8, 20, 7.3],
          [3.2, 18, 1.3],
        ],
      ],
    ]),
    gesture(
      'crossbow-fire',
      [
        [
          0.25,
          [
            [3.5, 16, 5],
            [2.4, 18.2, 3.6],
          ],
        ],
        [0.46, crossbowAim],
        [0.5, crossbowAim],
        [
          0.6,
          [
            [1.0, 22.4, 7.3],
            [1.0, 22.6, 4.2],
          ],
        ],
        [
          0.77,
          [
            [3.5, 17, 7],
            [2.7, 18.3, 4],
          ],
        ],
      ],
      [-0.05, 0, -0.035],
    ),
    gesture(
      'spear-thrust',
      [
        [
          0.39,
          [
            [-1.6, 20.2, 5.3],
            [4.1, 18.4, -2.4],
          ],
        ],
        [
          0.5,
          [
            [-1.3, 20.2, 7.3],
            [1.5, 21.0, 10.0],
          ],
        ],
        [
          0.64,
          [
            [-1.5, 20.3, 8],
            [2.3, 21.3, 9.3],
          ],
        ],
      ],
      [0.13, -0.12, 0],
    ),
    gesture(
      'spear-sweep',
      [
        [
          0.4,
          [
            [-6, 20, 3],
            [4.4, 21, -2.2],
          ],
        ],
        [
          0.5,
          [
            [-6, 20, 5],
            [3.1, 20, 9.1],
          ],
        ],
        [
          0.67,
          [
            [-7, 19.5, 4],
            [-2.8, 20.2, 5.3],
          ],
        ],
      ],
      [0.14, 0.19, -0.08],
    ),
    gesture(
      'witch-release',
      [
        [
          0.33,
          [
            [-6, 22.5, 4],
            [7, 22, -4],
          ],
        ],
        [
          0.5,
          [
            [-4, 23, 10.3],
            [5, 20, 3],
          ],
        ],
        [
          0.65,
          [
            [-4.9, 21.4, 8.1],
            [6.5, 19, 3],
          ],
        ],
      ],
      [0.08, -0.12, 0.04],
    ),
    gesture(
      'witch-ritual',
      [
        [
          0.39,
          [
            [-6.5, 30, 2.8],
            [6.7, 28.5, 0.2],
          ],
        ],
        [
          0.5,
          [
            [-6, 20.5, 9.3],
            [5.8, 19.2, 8.4],
          ],
        ],
        [
          0.68,
          [
            [-6, 18, 7.3],
            [6.5, 18.6, 7.4],
          ],
        ],
      ],
      [0.21, 0, 0],
    ),
    gesture(
      'druid-strike',
      [
        [
          0.4,
          [
            [-6.8, 24, 4],
            [7, 26, -4],
          ],
        ],
        [
          0.5,
          [
            [-7, 21, 4],
            [3, 18.5, 9.2],
          ],
        ],
        [
          0.65,
          [
            [-7, 19, 3],
            [0.3, 18, 7.8],
          ],
        ],
      ],
      [0.24, 0.17, 0],
    ),
    gesture(
      'druid-roots',
      [
        [
          0.42,
          [
            [-3, 25, 7],
            [5.4, 30.5, 3],
          ],
        ],
        [
          0.5,
          [
            [-5.8, 17.5, 5],
            [5.1, 14.5, 4],
          ],
        ],
        [
          0.68,
          [
            [-6, 19.8, 6],
            [5, 16.9, 4],
          ],
        ],
      ],
      [0.23, -0.16, 0.06],
    ),
  ];
}

const outfits = {
  ranger: {
    base: [0.25, 0.29, 0.2],
    shadow: [0.12, 0.17, 0.12],
    light: [0.47, 0.49, 0.26],
    accent: [0.66, 0.32, 0.16],
    metal: [0.58, 0.58, 0.48],
    features: ['Pointed olive cowl', 'Copper scarf', 'Leather vambraces', 'Back quiver'],
  },
  witch: {
    base: [0.27, 0.22, 0.35],
    shadow: [0.14, 0.1, 0.2],
    light: [0.53, 0.39, 0.54],
    accent: [0.28, 0.58, 0.53],
    metal: [0.68, 0.53, 0.3],
    features: [
      'Split violet coat',
      'Pale face framed by swept hair',
      'Silver amulets',
      'Teal ward',
    ],
  },
  druid: {
    base: [0.44, 0.3, 0.19],
    shadow: [0.23, 0.17, 0.12],
    light: [0.57, 0.46, 0.31],
    accent: [0.32, 0.46, 0.31],
    metal: [0.74, 0.66, 0.45],
    features: ['Wide pelt mantle', 'Branching antlers', 'Braided beard', 'Ivory talismans'],
  },
};

export function heroRecipe(id, finish, animate) {
  const outfit = outfits[id];
  const palette = [
    ...['base', 'shadow', 'light', 'accent', 'metal'].map((key) => ({
      id: key,
      color: outfit[key],
    })),
    { id: 'skin', color: [0.7, 0.53, 0.39] },
    { id: 'hair', color: id === 'witch' ? [0.13, 0.14, 0.19] : [0.34, 0.28, 0.22] },
    { id: 'bone', color: [0.75, 0.7, 0.55] },
  ];
  const parts = [
    part(
      'hips',
      undefined,
      [0, 14, 0],
      [
        box([-4, 13, -2], [4, 17, 2], 'shadow'),
        box([-5, 15, -3], [5, 17, 3], 'shadow'),
        box([-1, 15, 3], [1, 17, 4], 'metal'),
        box([-4, 13, 2], [-2, 16, 4], 'light'),
      ],
    ),
    part(
      'spine',
      'hips',
      [0, 16, 0],
      [
        box([-3, 16, -2], [3, 20, 2], 'base'),
        box([-4, 19, -2], [4, 24, 2], 'base'),
        box([-3, 21, 2], [3, 24, 3], 'light'),
        box([-2, 24, -2], [2, 26, 2], 'accent'),
        box([-4, 20, 3], [-3, 24, 4], 'shadow'),
        box([1, 21, 3], [2, 24, 4], 'accent'),
        box([0, 20, 3], [1, 22, 4], 'metal'),
      ],
    ),
    part(
      'head',
      'spine',
      [0, 25, 0],
      [
        ell([0, 28, 0], [2.6, 3, 2.6], 'skin'),
        box([-2, 26, 1], [2, 28, 3], 'skin'),
        box([0, 28, 2], [1, 29, 4], 'skin'),
        box([-2, 29, 2], [-1, 30, 3], 'hair'),
        box([1, 29, 2], [2, 30, 3], 'hair'),
      ],
    ),
  ];
  const find = (name) => parts.find((p) => p.id === name).shapes;
  for (const [side, suffix] of [
    [-1, 'L'],
    [1, 'R'],
  ]) {
    const interval = (inner, outer) => (side < 0 ? [-outer, -inner] : [inner, outer]);
    const band = (inner, outer, bottom, top, back, front, color) => {
      const [a, b] = interval(inner, outer);
      return box([a, bottom, back], [b, top, front], color);
    };
    parts.push(
      part(
        `upperArm${suffix}`,
        'spine',
        [side * 5, 24, 0],
        [
          band(4, 6, 18, 24, -1, 1, 'base'),
          band(4, id === 'druid' ? 8 : 7, 22, 25, -2, 2, 'light'),
          band(5, 6, 21, 24, 1, 2, 'accent'),
        ],
      ),
      part(
        `forearm${suffix}`,
        `upperArm${suffix}`,
        [side * 5, 18, 0],
        [
          band(4, 6, 14, 18, -1, 1, 'shadow'),
          band(4, 6, 15, 17, 1, 2, 'light'),
          band(4, 6, 14, 15, -1, 2, 'metal'),
          band(4, 6, 12, 14, -1, 1, 'skin'),
        ],
      ),
      part(
        `thigh${suffix}`,
        'hips',
        [side * 2.25, 14, 0],
        [band(1, 4, 8, 15, -2, 2, 'base'), band(1, 3, 8, 9, 1, 3, 'light')],
      ),
      part(
        `shin${suffix}`,
        `thigh${suffix}`,
        [side * 2.25, 8, 0],
        [band(1, 3, 2, 8, -1, 1, 'shadow'), band(1, 3, 5, 7, 1, 2, 'light')],
      ),
      part(
        `foot${suffix}`,
        `shin${suffix}`,
        [side * 2.25, 2, 0],
        [band(1, 4, 0, 3, -2, 3, 'shadow'), band(1, 4, 0, 1, -2, 4, 'light')],
      ),
    );
  }
  if (id === 'ranger') {
    find('head').push(
      box([-3, 29, -3], [3, 32, 2], 'base'),
      box([-2, 32, -2], [2, 33, 1], 'light'),
      box([-3, 27, -2], [-2, 30, 2], 'shadow'),
      box([2, 27, -2], [3, 30, 2], 'shadow'),
      box([-3, 26, 2], [3, 28, 4], 'accent'),
    );
    parts.push(
      part(
        'quiver',
        'spine',
        [2, 21, -3],
        [
          box([1, 15, -5], [4, 25, -3], 'shadow'),
          box([1, 23, -6], [4, 25, -4], 'light'),
          box([1, 25, -5], [2, 29, -4], 'bone'),
          box([3, 25, -5], [4, 28, -4], 'accent'),
        ],
      ),
    );
  } else if (id === 'witch') {
    find('head').push(
      box([-3, 29, -3], [2, 32, 1], 'hair'),
      box([-3, 26, -3], [-2, 31, 2], 'hair'),
      box([2, 25, -3], [3, 31, 0], 'hair'),
      box([-2, 25, -4], [2, 31, -2], 'hair'),
      box([-3, 27, 1], [-2, 29, 2], 'metal'),
    );
    parts.push(
      part(
        'skirt',
        'hips',
        [0, 15, -1],
        [
          box([-4, 7, -4], [-2, 16, -1], 'base'),
          box([2, 5, -4], [4, 16, -1], 'base'),
          box([-4, 8, -5], [-3, 14, -4], 'light'),
          box([3, 6, -5], [4, 14, -4], 'light'),
          box([-2, 10, -4], [2, 16, -2], 'shadow'),
        ],
      ),
    );
    find('spine').push(
      box([-1, 21, 3], [0, 23, 4], 'metal'),
      box([0, 22, 3], [1, 23, 4], 'accent'),
    );
  } else {
    find('head').push(
      box([-3, 29, -2], [3, 32, 0], 'hair'),
      box([-2, 24, 2], [2, 28, 3], 'hair'),
      box([-1, 23, 2], [1, 25, 4], 'light'),
      ...[-1, 1].flatMap((side) => {
        const x = side * 3;
        const outer = side * 5;
        const a = Math.min(x, outer);
        const b = Math.max(x, outer);
        return [
          box([a, 30, -2], [b, 32, 0], 'bone'),
          box([outer - 1, 31, -3], [outer + 1, 35, -1], 'bone'),
          box([outer - 1, 34, -1], [outer + 1, 36, 1], 'bone'),
          box([outer - 1, 33, -5], [outer + 1, 34, -2], 'metal'),
        ];
      }),
    );
    find('spine').push(
      box([-5, 22, -4], [5, 25, -1], 'accent'),
      box([-4, 18, -4], [4, 23, -3], 'light'),
      box([-3, 19, 3], [-1, 20, 4], 'bone'),
      box([1, 18, 3], [3, 19, 4], 'bone'),
    );
  }
  return finish(
    id,
    palette,
    parts,
    [
      { id: 'hand_l', part: 'forearmL', position: [-5, 13, 0] },
      { id: 'hand_r', part: 'forearmR', position: [5, 13, 0] },
    ],
    [...animate(parts), ...heroActions()],
    {
      criticalFeatures: outfit.features,
      requiredViews: directions,
    },
  );
}
