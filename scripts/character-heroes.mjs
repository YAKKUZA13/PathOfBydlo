import { wildHero } from './character-wilds.mjs';
import { lich } from './character-lich.mjs';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';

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
            [7, 16, 4],
          ],
        ],
        [
          0.5,
          [
            [-4, 23, 10.3],
            [9, 15, 3],
          ],
        ],
        [
          0.65,
          [
            [-4.9, 21.4, 8.1],
            [9, 15, 3],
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
            [-13, 30, 2],
            [9, 16, 3],
          ],
        ],
        [
          0.5,
          [
            [-14, 29, 2],
            [9, 15, 3],
          ],
        ],
        [
          0.68,
          [
            [-14, 27, 3],
            [9, 15, 3],
          ],
        ],
      ],
      [0.09, -0.13, 0.04],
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

export function heroRecipe(id, finish, animate) {
  if (id === 'witch') {
    const { parts, palette, sockets } = lich();
    const clips = animate(parts);
    const idle = clips.find((c) => c.id === 'idle');
    idle.tracks = idle.tracks.filter((t) => !t.part.startsWith('upperArm'));
    for (const [part, pitch, roll] of [
      ['upperArmL', -0.16, -1.05],
      ['forearmL', -0.72, -1.16],
      ['upperArmR', -0.13, 0.47],
      ['forearmR', -0.82, 0.07],
      ['head', -0.29, 0],
      ['skirt', 0.07, 0],
    ]) {
      idle.tracks.push(
        track(part, [
          [0, [pitch, 0, roll]],
          [1.3, [pitch - 0.06, 0.04, roll]],
          [2.6, [pitch, 0, roll]],
        ]),
      );
    }
    const actions = heroActions();
    for (const action of actions) {
      action.tracks.push(
        track('head', [
          [0, [-0.29, 0, 0]],
          [0.4, [-0.42, -0.22, 0.05]],
          [0.64, [-0.26, -0.12, 0]],
          [1, [-0.29, 0, 0]],
        ]),
      );

      for (const t of action.tracks) {
        const rest = idle.tracks.find((i) => i.part === t.part);
        if (rest) t.keys[0].rotation = t.keys.at(-1).rotation = rest.keys[0].rotation;
      }
    }
    return finish(id, palette, parts, sockets, [...clips, ...actions], {
      criticalFeatures: [
        'Ivory raven skull',
        'Ruby eyes',
        'Split funeral robes',
        'Gilded bone pauldrons',
      ],
      requiredViews: directions,
    });
  }
  const elder = id === 'druid';
  const { parts, palette, sockets } = wildHero(id);
  const clips = animate(parts);
  const idle = clips.find((c) => c.id === 'idle');
  idle.tracks = idle.tracks.filter((t) => !t.part.startsWith('upperArm'));
  const poses = elder
    ? [
        ['upperArmL', 0.05, -0.27],
        ['forearmL', -0.42, 0],
        ['upperArmR', -0.17, 0.55],
        ['forearmR', -0.85, 0.08],
        ['head', -0.16, 0],
        ['beard', -0.13, 0],
        ['pelt', 0.09, 0],
      ]
    : [
        ['upperArmL', -0.21, -0.57],
        ['forearmL', -0.61, -0.1],
        ['upperArmR', 0.12, 0.19],
        ['forearmR', -0.46, 0],
        ['head', -0.19, 0],
        ['cloak', 0.09, 0],
        ['scarf', 0.21, -0.12],
        ['quiver', 0, -0.27],
      ];
  for (const [part, pitch, roll] of poses) {
    const sway = part === 'scarf' ? 0.18 : part === 'quiver' ? 0 : 0.05;
    idle.tracks.push(
      track(part, [
        [0, [pitch, 0, roll]],
        [1.3, [pitch - sway, sway, roll]],
        [2.6, [pitch, 0, roll]],
      ]),
    );
  }
  for (const [suffix, side] of [
    ['L', -1],
    ['R', 1],
  ]) {
    const spread = elder ? 0.14 : 0.11;
    const stride = elder ? 0.07 : 0.14;
    const stance = [stride * side, 0, spread * side];
    const foot = [-stride * side, 0.12 * side, -spread * side];
    idle.tracks.push(
      track('thigh' + suffix, [
        [0, stance],
        [2.6, stance],
      ]),
      track('foot' + suffix, [
        [0, foot],
        [2.6, foot],
      ]),
    );
  }
  const actions = heroActions();
  for (const action of actions) {
    for (const t of action.tracks) {
      const rest = idle.tracks.find((i) => i.part === t.part);
      if (rest) t.keys[0].rotation = t.keys.at(-1).rotation = rest.keys[0].rotation;
    }
    const nod = elder ? 0.11 : -0.09;
    action.tracks.push(
      track('head', [
        [0, [-0.17, 0, 0]],
        [0.37, [-0.29, 0.08, 0]],
        [0.5, [nod, 0, 0]],
        [1, [-0.17, 0, 0]],
      ]),
    );
    if (elder)
      action.tracks.push(
        track('beard', [
          [0, [-0.13, 0, 0]],
          [0.44, [0.13, 0, 0]],
          [0.64, [-0.4, 0, 0]],
          [1, [-0.13, 0, 0]],
        ]),
      );
  }
  return finish(id, palette, parts, sockets, [...clips, ...actions], {
    criticalFeatures: elder
      ? ['Branching antlers', 'Layered pelt', 'Braided beard', 'Jade talismans']
      : ['Olive cowl', 'Copper scarf', 'Split travel cloak', 'Fletched quiver'],
    requiredViews: directions,
  });
}
