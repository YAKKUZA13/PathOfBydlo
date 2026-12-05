const box = (min, max, color) => ({ kind: 'box', min, max, color });

// Large features read in the orthographic game view; a second tone articulates
// their edges when a shoulder or piece of armor is turned away from the light.
export function detailCreature(id, parts) {
  const surfaces = {
    'ash-stalker': {
      spine: [
        box([-4, 10, 0], [-2, 13, 3], 'ashDark'),
        box([2, 10, 0], [4, 13, 3], 'ashDark'),
        box([-2, 12, -2], [2, 13, 0], 'ashDark'),
        box([-1, 13, -2], [1, 15, -1], 'bone'),
        box([-1, 13, 1], [1, 15, 2], 'bone'),
      ],
      head: [
        box([-2, 12, 4], [-1, 15, 6], 'bone'),
        box([1, 12, 4], [2, 15, 6], 'bone'),
        box([-2, 10, 7], [2, 11, 9], 'ashDark'),
      ],
      forearmL: [box([-7, 0, 3], [-6, 2, 5], 'bone'), box([-6, 0, 3], [-5, 1, 5], 'bone')],
      forearmR: [box([6, 0, 3], [7, 2, 5], 'bone'), box([5, 0, 3], [6, 1, 5], 'bone')],
    },
    'crypt-channeler': {
      head: [
        box([-3, 19, -2], [3, 22, -1], 'iron'),
        box([-2, 22, -2], [2, 25, 1], 'clothDark'),
        box([-1, 23, 1], [1, 24, 2], 'bone'),
      ],
      shoulders: [
        box([-6, 15, -2], [-3, 17, 1], 'iron'),
        box([3, 15, -2], [6, 17, 1], 'iron'),
        box([-5, 17, -2], [-3, 18, 1], 'bone'),
        box([3, 17, -2], [5, 18, 1], 'bone'),
      ],
      skirt: [
        box([-3, 2, 3], [-1, 7, 4], 'cloth'),
        box([1, 2, 3], [3, 8, 4], 'cloth'),
        box([-1, 3, 3], [1, 7, 4], 'chaos'),
      ],
      censer: [box([3, 2, -1], [5, 3, 1], 'iron'), box([3, 4, -1], [5, 5, 1], 'iron')],
    },
    'chaos-construct': {
      spine: [
        box([-7, 16, 4], [-3, 23, 6], 'stoneDark'),
        box([3, 16, 4], [7, 23, 6], 'stoneDark'),
        box([-6, 22, 6], [-3, 24, 7], 'brass'),
        box([3, 22, 6], [6, 24, 7], 'brass'),
        box([-2, 16, 5], [2, 17, 7], 'iron'),
      ],
      upperArmL: [
        box([-12, 21, -4], [-7, 26, 4], 'stone'),
        box([-11, 25, -3], [-8, 27, 3], 'iron'),
        box([-11, 22, 4], [-8, 23, 5], 'brass'),
      ],
      upperArmR: [
        box([7, 20, -4], [13, 24, 4], 'stoneDark'),
        box([9, 23, -3], [12, 26, 3], 'stone'),
        box([8, 20, 4], [12, 21, 5], 'core'),
      ],
      head: [box([-3, 26, 2], [3, 27, 4], 'brass'), box([-3, 29, 0], [-2, 32, 2], 'iron')],
    },
    'bone-tyrant': {
      head: [
        box([-3, 30, -2], [-2, 36, 1], 'crown'),
        box([2, 30, -2], [3, 36, 1], 'crown'),
        box([-2, 31, 2], [2, 33, 3], 'crown'),
      ],
      cape: [
        box([-6, 12, -5], [-4, 27, -3], 'shroud'),
        box([4, 9, -5], [6, 27, -3], 'shroud'),
        box([-1, 11, -5], [1, 24, -4], 'boneDark'),
      ],
      forearmR: [
        box([6, 6, 1], [7, 8, 11], 'boneDark'),
        box([4, 6, 2], [9, 8, 4], 'crown'),
        box([5, 6, 10], [8, 8, 17], 'bone'),
        box([6, 6, 17], [7, 8, 20], 'bone'),
      ],
    },
    'frost-warden': {
      spine: [
        box([-5, 15, 3], [-2, 23, 5], 'iceDark'),
        box([2, 15, 3], [5, 23, 5], 'iceDark'),
        box([-5, 17, 5], [-4, 22, 6], 'ice'),
        box([4, 16, 5], [5, 21, 6], 'silver'),
      ],
      spikeShoulderL: [
        box([-8, 25, -2], [-6, 32, 1], 'iceDark'),
        box([-8, 28, 1], [-7, 31, 2], 'silver'),
      ],
      spikeShoulderR: [box([6, 25, -2], [8, 33, 1], 'iceDark'), box([7, 28, 1], [8, 32, 2], 'ice')],
      head: [box([-2, 27, 2], [2, 30, 3], 'silver'), box([-1, 30, 2], [1, 32, 3], 'ice')],
    },
    'ember-widow': {
      hips: [
        box([-3, 12, -7], [3, 15, -2], 'ash'),
        box([-2, 15, -6], [2, 16, -3], 'ember'),
        box([-2, 13, -9], [2, 15, -7], 'chitinDark'),
        box([-3, 13, -3], [-2, 14, -2], 'ember'),
        box([2, 13, -4], [3, 14, -2], 'ember'),
      ],
      head: [
        box([-3, 9, 9], [-2, 11, 13], 'ash'),
        box([2, 9, 9], [3, 11, 13], 'ash'),
        box([-2, 8, 12], [-1, 10, 14], 'chitinDark'),
        box([1, 8, 12], [2, 10, 14], 'chitinDark'),
      ],
    },
    'abyss-wisp': {
      core: [
        box([-3, 5, -1], [-2, 7, 1], 'void'),
        box([2, 5, -1], [3, 7, 1], 'void'),
        box([-1, 8, 0], [1, 9, 1], 'void'),
        box([-1, 6, 2], [1, 7, 3], 'spark'),
      ],
    },
  };
  for (const [part, shapes] of Object.entries(surfaces[id] ?? {}))
    parts.find((entry) => entry.id === part).shapes.push(...shapes);
}

function action(parts, id, poses) {
  return {
    id,
    duration: 1,
    loop: false,
    tracks: Object.entries(poses).flatMap(([part, keys]) =>
      parts.some((entry) => entry.id === part)
        ? [
            {
              part,
              interpolation: 'linear',
              keys: [[0, [0, 0, 0]], ...keys, [1, [0, 0, 0]]].map(
                ([time, rotation, translation = [0, 0, 0]]) => ({ time, rotation, translation }),
              ),
            },
          ]
        : [],
    ),
  };
}

export function creatureActions(id, parts) {
  if (id === 'ash-stalker')
    return [
      action(parts, 'claw-rake', {
        spine: [
          [0.38, [-0.28, 0.37, 0.13]],
          [0.5, [0.43, -0.5, -0.14], [0, -0.3, 2]],
          [0.7, [0.2, -0.34, 0]],
        ],
        upperArmR: [
          [0.36, [-0.72, 0.35, 1.0]],
          [0.5, [-1.52, -0.84, 0.13]],
          [0.67, [-0.65, -1.05, 0.04]],
        ],
        forearmR: [
          [0.37, [-0.65, 0, 0.1]],
          [0.5, [0.06, 0.14, 0]],
          [0.76, [0.18, 0, 0]],
        ],
        upperArmL: [
          [0.38, [-0.14, 0, -0.18]],
          [0.5, [-0.8, 0.14, -0.25]],
        ],
        head: [
          [0.4, [-0.17, 0, 0]],
          [0.5, [-0.25, 0, 0]],
        ],
      }),
    ];
  if (id === 'crypt-channeler')
    return [
      action(parts, 'censer-cast', {
        spine: [
          [0.38, [-0.16, -0.31, 0]],
          [0.5, [0.2, 0.18, 0]],
          [0.7, [0.08, 0.15, 0]],
        ],
        upperArmR: [
          [0.38, [-0.86, 0.2, 0.75]],
          [0.5, [-1.48, -0.16, 0.22]],
          [0.69, [-1.1, -0.14, 0.3]],
        ],
        forearmR: [
          [0.4, [-0.65, 0, 0]],
          [0.5, [0.21, 0, 0]],
          [0.72, [0.17, 0, 0]],
        ],
        upperArmL: [
          [0.41, [-0.52, -0.28, -0.44]],
          [0.54, [-0.86, 0.18, -0.22]],
        ],
        censer: [
          [0.4, [0.7, 0, 0]],
          [0.51, [-0.75, 0, 0]],
          [0.7, [0.37, 0, 0]],
        ],
      }),
    ];
  if (id === 'abyss-wisp')
    return [
      action(parts, 'wisp-pulse', {
        core: [
          [0.38, [0, 0.55, 0], [0, 1.2, -0.6]],
          [0.5, [0.25, 0.58, 0], [0, 1.0, 1.0]],
        ],
        shardA: [
          [0.43, [1.15, 0, 0]],
          [0.61, [-0.8, 0, 0]],
        ],
        shardB: [
          [0.43, [0, 1.1, 0]],
          [0.61, [0, -0.7, 0]],
        ],
        shardC: [
          [0.43, [0, -1.1, 0]],
          [0.61, [0, 0.7, 0]],
        ],
      }),
    ];
  const widow = id === 'ember-widow';
  return [
    action(parts, 'boss-slam', {
      spine: [
        [0.43, [-0.38, 0, 0], [0, 1.2, -0.5]],
        [0.5, [0.47, 0, 0], [0, -1.3, 1.1]],
        [0.67, [0.35, 0, 0]],
      ],
      head: [
        [0.41, [-0.18, 0, 0]],
        [0.5, [-0.28, 0, 0]],
      ],
      ...Object.fromEntries(
        ['upperArmL', 'upperArmR', 'upperArmL2', 'upperArmR2', 'legUpperL2', 'legUpperR2'].map(
          (name) => [
            name,
            [
              [0.44, [widow ? -0.95 : -2.35, 0, name.includes('L') ? -0.28 : 0.28]],
              [0.5, [0.29, 0, 0]],
              [0.71, [0.19, 0, 0]],
            ],
          ],
        ),
      ),
    }),
    action(parts, 'boss-sweep', {
      spine: [
        [0.42, [-0.08, 0.64, -0.1]],
        [0.5, [0.23, -0.45, 0.08]],
        [0.66, [0.14, -0.7, 0]],
      ],
      upperArmR: [
        [0.42, [-0.77, 0.81, 0.75]],
        [0.5, [-1.15, -0.95, 0.35]],
        [0.67, [-0.55, -0.7, 0.12]],
      ],
      legUpperL2: [
        [0.43, [-0.42, -0.3, -0.64]],
        [0.5, [-0.63, 0.68, 0.06]],
      ],
      legUpperR2: [
        [0.43, [-0.67, 0.4, 0.33]],
        [0.5, [-0.34, -0.65, 0.23]],
      ],
    }),
    action(parts, 'boss-ring', {
      spine: [
        [0.38, [0.2, 0, 0], [0, -0.5, 0]],
        [0.5, [-0.29, 0, 0], [0, 1.8, 0]],
        [0.69, [-0.17, 0, 0]],
      ],
      head: [
        [0.4, [0.22, 0, 0]],
        [0.5, [-0.38, 0, 0]],
      ],
      upperArmL: [
        [0.4, [-0.57, 0.53, -0.26]],
        [0.5, [-0.64, -0.46, 1.11]],
        [0.69, [-0.38, -0.4, 0.9]],
      ],
      upperArmR: [
        [0.4, [-0.57, -0.53, 0.26]],
        [0.5, [-0.64, 0.46, -1.11]],
        [0.69, [-0.38, 0.4, -0.9]],
      ],
      legUpperL2: [
        [0.41, [-0.1, 0, 0.17]],
        [0.5, [-0.66, 0, -0.48]],
      ],
      legUpperR2: [
        [0.41, [-0.1, 0, -0.17]],
        [0.5, [-0.66, 0, 0.48]],
      ],
    }),
    action(parts, 'boss-channel', {
      spine: [
        [0.44, [-0.31, 0, 0], [0, 0.8, -0.7]],
        [0.5, [0.24, 0, 0], [0, 0.5, 0.9]],
        [0.69, [0.12, 0, 0]],
      ],
      upperArmL: [
        [0.42, [-0.54, -0.32, -0.82]],
        [0.5, [-0.9, 0.43, -0.25]],
        [0.63, [-0.73, 0.23, -0.3]],
      ],
      upperArmR: [
        [0.42, [-0.54, 0.32, 0.82]],
        [0.5, [-0.9, -0.43, 0.25]],
        [0.63, [-0.73, -0.23, 0.3]],
      ],
      legUpperL1: [
        [0.41, [0.3, 0, -0.38]],
        [0.5, [-0.24, 0, -0.54]],
      ],
      legUpperR1: [
        [0.41, [0.3, 0, 0.38]],
        [0.5, [-0.24, 0, 0.54]],
      ],
    }),
  ];
}
