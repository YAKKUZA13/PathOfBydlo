/**
 * Generates the ARPG character roster as strict CharacterRecipeV1 JSON.
 * Validated and compiled with the installed Voxkera checkout before writing.
 *
 *   node scripts/generate-characters.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCharacterRecipe } from '@voxkera/engine-recipe';
import { compileCharacterAsset } from '@voxkera/voxel-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'assets', 'characters');
mkdirSync(outDir, { recursive: true });

const int3 = (v) => v.map((n) => Math.round(n));
const box = (min, max, color) => ({ kind: 'box', min: int3(min), max: int3(max), color });
const ell = (center, radii, color) => ({ kind: 'ellipsoid', center, radii, color });
const part = (id, pivot, shapes, parent) =>
  parent ? { id, parent, pivot, shapes } : { id, pivot, shapes };

const key = (time, rotation = [0, 0, 0], translation = [0, 0, 0]) => ({
  time,
  rotation,
  translation,
});

function clip(id, duration, loop, tracks) {
  return { id, duration, loop, tracks };
}

function track(partId, keys) {
  return { part: partId, interpolation: 'linear', keys };
}

/** Standard 8-clip set; only tracks parts that exist on the model. */
function animate(parts, options = {}) {
  const names = new Set(parts.map((p) => p.id));
  const has = (id) => names.has(id);
  const armScale = options.armScale ?? 1;
  const legScale = options.legScale ?? 1;
  const bodyScale = options.bodyScale ?? 1;
  const tracks = [];
  const add = (id, keys) => {
    if (has(id)) tracks.push(track(id, keys));
  };

  const walk = [];
  add('thighL', [
    key(0, [0.55 * legScale, 0, 0]),
    key(0.4, [-0.55 * legScale, 0, 0]),
    key(0.8, [0.55 * legScale, 0, 0]),
  ]);
  add('thighR', [
    key(0, [-0.55 * legScale, 0, 0]),
    key(0.4, [0.55 * legScale, 0, 0]),
    key(0.8, [-0.55 * legScale, 0, 0]),
  ]);
  add('shinL', [key(0, [0.25, 0, 0]), key(0.4, [-0.1, 0, 0]), key(0.8, [0.25, 0, 0])]);
  add('shinR', [key(0, [-0.1, 0, 0]), key(0.4, [0.25, 0, 0]), key(0.8, [-0.1, 0, 0])]);
  add('upperArmL', [
    key(0, [-0.35 * armScale, 0, 0]),
    key(0.4, [0.35 * armScale, 0, 0]),
    key(0.8, [-0.35 * armScale, 0, 0]),
  ]);
  add('upperArmR', [
    key(0, [0.35 * armScale, 0, 0]),
    key(0.4, [-0.35 * armScale, 0, 0]),
    key(0.8, [0.35 * armScale, 0, 0]),
  ]);
  add('spine', [
    key(0, [0.04 * bodyScale, 0, 0]),
    key(0.4, [-0.04 * bodyScale, 0, 0]),
    key(0.8, [0.04 * bodyScale, 0, 0]),
  ]);

  walk.push(
    clip('idle', 2.6, true, [
      track('spine', [
        key(0, [0.03 * bodyScale, 0, 0]),
        key(1.3, [-0.03 * bodyScale, 0, 0]),
        key(2.6, [0.03 * bodyScale, 0, 0]),
      ]),
      ...(has('upperArmL')
        ? [
            track('upperArmL', [
              key(0, [0.06, 0, 0.05]),
              key(1.3, [-0.06, 0, 0.05]),
              key(2.6, [0.06, 0, 0.05]),
            ]),
          ]
        : []),
      ...(has('upperArmR')
        ? [
            track('upperArmR', [
              key(0, [-0.06, 0, -0.05]),
              key(1.3, [0.06, 0, -0.05]),
              key(2.6, [-0.06, 0, -0.05]),
            ]),
          ]
        : []),
    ]),
    clip('walk', 0.8, true, [
      ...(options.legParts ?? ['thighL', 'thighR'])
        .filter((id) => has(id))
        .map((id, index) =>
          track(id, [
            key(0, [(index % 2 === 0 ? 0.5 : -0.5) * legScale, 0, 0]),
            key(0.4, [(index % 2 === 0 ? -0.5 : 0.5) * legScale, 0, 0]),
            key(0.8, [(index % 2 === 0 ? 0.5 : -0.5) * legScale, 0, 0]),
          ]),
        ),
      ...(has('upperArmL')
        ? [
            track('upperArmL', [
              key(0, [-0.3, 0, 0]),
              key(0.4, [0.3, 0, 0]),
              key(0.8, [-0.3, 0, 0]),
            ]),
          ]
        : []),
      ...(has('upperArmR')
        ? [track('upperArmR', [key(0, [0.3, 0, 0]), key(0.4, [-0.3, 0, 0]), key(0.8, [0.3, 0, 0])])]
        : []),
    ]),
    clip('attack', 0.55, false, [
      ...(has('upperArmR')
        ? [
            track('upperArmR', [
              key(0, [0.2, 0, 0]),
              key(0.18, [-1.5, 0, 0.1]),
              key(0.34, [0.5, 0, 0]),
              key(0.55, [0.2, 0, 0]),
            ]),
          ]
        : []),
      track('spine', [
        key(0, [0, 0, 0]),
        key(0.2, [0.15, -0.15, 0]),
        key(0.4, [-0.1, 0.1, 0]),
        key(0.55, [0, 0, 0]),
      ]),
    ]),
    clip('heavy', 1.25, false, [
      track('spine', [
        key(0, [0, 0, 0]),
        key(0.45, [-0.35, 0, 0]),
        key(0.7, [0.4, 0, 0]),
        key(1.25, [0, 0, 0]),
      ]),
      ...(has('upperArmL')
        ? [
            track('upperArmL', [
              key(0, [0, 0, 0]),
              key(0.45, [-2.1, 0, 0.3]),
              key(0.75, [0.4, 0, 0]),
              key(1.25, [0, 0, 0]),
            ]),
          ]
        : []),
      ...(has('upperArmR')
        ? [
            track('upperArmR', [
              key(0, [0, 0, 0]),
              key(0.45, [-2.1, 0, -0.3]),
              key(0.75, [0.4, 0, 0]),
              key(1.25, [0, 0, 0]),
            ]),
          ]
        : []),
    ]),
    clip('cast', 0.7, false, [
      ...(has('upperArmL')
        ? [
            track('upperArmL', [
              key(0, [0, 0, 0]),
              key(0.2, [-1.3, 0, 0.2]),
              key(0.5, [-1.0, 0, 0.2]),
              key(0.7, [0, 0, 0]),
            ]),
          ]
        : []),
      ...(has('head')
        ? [track('head', [key(0, [0, 0, 0]), key(0.2, [-0.1, 0, 0]), key(0.7, [0, 0, 0])])]
        : []),
    ]),
    clip('hurt', 0.35, false, [
      track('spine', [key(0, [0, 0, 0]), key(0.08, [-0.35, 0, 0]), key(0.35, [0, 0, 0])]),
      ...(has('head')
        ? [track('head', [key(0, [0, 0, 0]), key(0.08, [-0.3, 0, 0]), key(0.35, [0, 0, 0])])]
        : []),
    ]),
    clip('die', 1.1, false, [
      track('hips', [key(0, [0, 0, 0]), key(0.5, [0.8, 0, 0.3]), key(1.1, [1.35, 0, 0.5])]),
      track('spine', [key(0, [0, 0, 0]), key(0.6, [0.4, 0, 0]), key(1.1, [0.7, 0, 0])]),
    ]),
    clip('dodge', 0.55, false, [
      track('hips', [key(0, [0, 0, 0]), key(0.2, [0.9, 0, 0.35]), key(0.55, [0, 0, 0])]),
      track('spine', [key(0, [0, 0, 0]), key(0.25, [0.5, 0, 0]), key(0.55, [0, 0, 0])]),
    ]),
  );
  return walk;
}

function finish(id, inputPalette, parts, sockets, clips, quality) {
  // Lift albedo slightly for readable silhouettes under the game's moody lighting.
  const palette = inputPalette.map((entry) => ({
    ...entry,
    color: entry.color.map((c) => Math.min(1, Math.round(c * 1.22 * 100) / 100)),
  }));
  return {
    formatVersion: 1,
    kind: 'character',
    id,
    palette,
    parts,
    sockets,
    clips,
    budget: { maxCandidateCells: 120000, maxMeshingCells: 120000, maxVoxels: 60000 },
    quality,
  };
}

const VIEWS = ['front', 'side', 'back', 'three-quarter'];

// ---------------------------------------------------------------------------
// Witch
// ---------------------------------------------------------------------------
function witch() {
  const palette = [
    { id: 'robe', color: [0.18, 0.13, 0.24] },
    { id: 'trim', color: [0.48, 0.36, 0.56] },
    { id: 'skin', color: [0.82, 0.68, 0.58] },
    { id: 'hair', color: [0.1, 0.08, 0.1] },
    {
      id: 'abyss',
      color: [0.36, 0.68, 0.72],
      surface: { emissive: [0.2, 0.55, 0.62], emissiveStrength: 0.8 },
    },
    { id: 'gold', color: [0.74, 0.58, 0.24] },
    { id: 'bone', color: [0.86, 0.82, 0.72] },
  ];
  const parts = [
    part('hips', [0, 9, 0], [box([-3, 7, -2], [3, 10, 2], 'robe')]),
    part(
      'skirt',
      [0, 8, 0],
      [box([-4, 2, -3], [4, 8, 3], 'robe'), box([-4.2, 1, -3.4], [4.2, 2, 3.4], 'trim')],
      'hips',
    ),
    part(
      'spine',
      [0, 10, 0],
      [box([-3, 10, -2], [3, 14, 2], 'robe'), box([-3.2, 12.6, -2.2], [3.2, 13.4, 2.2], 'gold')],
      'hips',
    ),
    part(
      'head',
      [0, 15, 0],
      [
        ell([0, 17.5, 0], [2.4, 2.6, 2.2], 'skin'),
        box([-3, 16, -2.6], [-2, 20, 2.2], 'robe'),
        box([2, 16, -2.6], [3, 20, 2.2], 'robe'),
        box([-3, 19.2, -2], [3, 21, 2.6], 'robe'),
        box([-0.9, 17.4, 2.1], [0.9, 18.2, 2.4], 'abyss'),
      ],
      'spine',
    ),
    part('upperArmL', [-3, 14, 0], [box([-4.3, 10, -1.1], [-3, 14, 1.1], 'robe')], 'spine'),
    part(
      'forearmL',
      [-3.5, 10, 0],
      [box([-4.3, 7, -1], [-3.2, 10, 1], 'trim'), ell([-3.7, 6.6, 0], [0.9, 0.9, 0.9], 'skin')],
      'upperArmL',
    ),
    part('upperArmR', [3, 14, 0], [box([3, 10, -1.1], [4.3, 14, 1.1], 'robe')], 'spine'),
    part(
      'forearmR',
      [3.5, 10, 0],
      [box([3.2, 7, -1], [4.3, 10, 1], 'trim'), ell([3.7, 6.6, 0], [0.9, 0.9, 0.9], 'skin')],
      'upperArmR',
    ),
    part(
      'staff',
      [4.1, 19, 0],
      [
        box([3.7, 1, -0.25], [4.3, 20, 0.25], 'gold'),
        ell([4.1, 21, 0], [1.3, 1.3, 1.3], 'abyss'),
        box([3.4, 22, -0.6], [4.8, 22.6, 0.6], 'trim'),
      ],
      'forearmR',
    ),
    part('footL', [-2, 3, 0], [box([-3.2, 0, -1.4], [-1.2, 1.4, 2.2], 'robe')], 'hips'),
    part('footR', [2, 3, 0], [box([1.2, 0, -1.4], [3.2, 1.4, 2.2], 'robe')], 'hips'),
  ];
  return finish(
    'witch',
    palette,
    parts,
    [
      { id: 'orb', part: 'staff', position: [4.1, 21, 0] },
      { id: 'hand_r', part: 'forearmR', position: [3.7, 6.6, 0] },
    ],
    animate(parts, { armScale: 0.7 }),
    {
      criticalFeatures: ['Hooded silhouette', 'Glowing staff orb', 'Readable robe trim'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Ash Stalker (melee chaser)
// ---------------------------------------------------------------------------
function stalker() {
  const palette = [
    { id: 'ash', color: [0.31, 0.28, 0.27] },
    { id: 'ashDark', color: [0.18, 0.16, 0.16] },
    {
      id: 'ember',
      color: [0.95, 0.44, 0.16],
      surface: { emissive: [0.95, 0.3, 0.1], emissiveStrength: 1 },
    },
    { id: 'bone', color: [0.78, 0.72, 0.62] },
  ];
  const parts = [
    part('hips', [0, 7, 0], [ell([0, 8.5, 0], [3.8, 2.8, 4.6], 'ash')]),
    part(
      'spine',
      [0, 8.5, 2],
      [
        ell([0, 10.5, 1.5], [3.4, 2.9, 3.6], 'ash'),
        box([-1.4, 11.6, 1.2], [1.4, 12.3, 2.2], 'bone'),
      ],
      'hips',
    ),
    part(
      'head',
      [0, 11.5, 3.4],
      [
        ell([0, 11.8, 5.6], [2, 1.8, 2.6], 'ashDark'),
        box([-1.5, 11.2, 7.4], [1.5, 12, 8.4], 'bone'),
        box([-1.3, 12, 6.4], [-0.6, 12.7, 7.1], 'ember'),
        box([0.6, 12, 6.4], [1.3, 12.7, 7.1], 'ember'),
      ],
      'spine',
    ),
    part('upperArmL', [-3, 11, 2], [box([-5.4, 5, 1.4], [-3, 11, 3.4], 'ash')], 'spine'),
    part(
      'forearmL',
      [-4.6, 5.5, 2.2],
      [box([-6.4, 2, 2], [-4.4, 5.5, 3.4], 'ashDark'), box([-7, 1, 2.4], [-6, 2.4, 3.6], 'bone')],
      'upperArmL',
    ),
    part('upperArmR', [3, 11, 2], [box([3, 5, 1.4], [5.4, 11, 3.4], 'ash')], 'spine'),
    part(
      'forearmR',
      [4.6, 5.5, 2.2],
      [box([4.4, 2, 2], [6.4, 5.5, 3.4], 'ashDark'), box([6, 1, 2.4], [7, 2.4, 3.6], 'bone')],
      'upperArmR',
    ),
    part('thighL', [-2.4, 7.5, 0], [box([-3.6, 3.5, -1.6], [-1.6, 7.5, 1.4], 'ash')], 'hips'),
    part(
      'shinL',
      [-2.8, 3.5, 0],
      [box([-3.8, 0, -2.2], [-2, 3.5, 1.2], 'ashDark'), box([-4.2, 0, 0.4], [-1.6, 1, 3], 'bone')],
      'thighL',
    ),
    part('thighR', [2.4, 7.5, 0], [box([1.6, 3.5, -1.6], [3.6, 7.5, 1.4], 'ash')], 'hips'),
    part(
      'shinR',
      [2.8, 3.5, 0],
      [box([2, 0, -2.2], [3.8, 3.5, 1.2], 'ashDark'), box([1.6, 0, 0.4], [4.2, 1, 3], 'bone')],
      'thighR',
    ),
    part(
      'tail',
      [0, 8, -3.4],
      [
        box([-1, 6.4, -6.4], [1, 7.6, -3.4], 'ash'),
        box([-0.8, 5.6, -10], [0.8, 6.8, -6], 'ashDark'),
        box([-0.6, 5, -12.6], [0.6, 6, -9.6], 'bone'),
      ],
      'hips',
    ),
  ];
  return finish(
    'ash-stalker',
    palette,
    parts,
    [{ id: 'jaw', part: 'head', position: [0, 11.6, 8] }],
    animate(parts, { armScale: 1.2, legScale: 1.1 }),
    {
      criticalFeatures: ['Hunched predator silhouette', 'Ember eyes', 'Long claws'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Crypt Channeler (ranged kiter)
// ---------------------------------------------------------------------------
function channeler() {
  const palette = [
    { id: 'cloth', color: [0.22, 0.24, 0.31] },
    { id: 'clothDark', color: [0.12, 0.13, 0.18] },
    { id: 'bone', color: [0.8, 0.78, 0.68] },
    {
      id: 'chaos',
      color: [0.55, 0.3, 0.72],
      surface: { emissive: [0.45, 0.2, 0.65], emissiveStrength: 0.9 },
    },
    { id: 'iron', color: [0.4, 0.42, 0.48] },
  ];
  const parts = [
    part('hips', [0, 10, 0], [box([-3, 6, -2.4], [3, 10, 2.4], 'cloth')]),
    part(
      'skirt',
      [0, 8, 0],
      [box([-4, 0, -3], [4, 8, 3], 'clothDark'), box([-4.2, 0, -3.2], [4.2, 1, 3.2], 'bone')],
      'hips',
    ),
    part('spine', [0, 10, 0], [box([-2.6, 10, -2], [2.6, 16, 2], 'cloth')], 'hips'),
    part(
      'shoulders',
      [0, 15, 0],
      [
        box([-4, 15, -2.2], [4, 16.4, 2.2], 'clothDark'),
        box([-4.4, 16.4, -1.4], [-3.2, 17.2, 1.4], 'iron'),
        box([3.2, 16.4, -1.4], [4.4, 17.2, 1.4], 'iron'),
      ],
      'spine',
    ),
    part(
      'head',
      [0, 16, 0],
      [
        box([-2.4, 16.6, -2], [2.4, 20, 2], 'clothDark'),
        box([-2.4, 20, -2.4], [2.4, 22.6, 2.4], 'cloth'),
        box([-1.8, 17.6, 2], [-0.4, 18.6, 2.4], 'chaos'),
        box([0.4, 17.6, 2], [1.8, 18.6, 2.4], 'chaos'),
        box([-0.2, 22.6, -0.2], [0.2, 24, 0.2], 'bone'),
      ],
      'spine',
    ),
    part('upperArmL', [-3, 15, 0], [box([-4.4, 10, -1], [-3, 15, 1], 'cloth')], 'shoulders'),
    part(
      'forearmL',
      [-3.6, 10, 0],
      [
        box([-4.4, 7, -0.9], [-3.2, 10, 0.9], 'clothDark'),
        ell([-3.8, 6.6, 0], [0.8, 0.8, 0.8], 'bone'),
      ],
      'upperArmL',
    ),
    part('upperArmR', [3, 15, 0], [box([3, 10, -1], [4.4, 15, 1], 'cloth')], 'shoulders'),
    part(
      'forearmR',
      [3.6, 10, 0],
      [
        box([3.2, 7, -0.9], [4.4, 10, 0.9], 'clothDark'),
        ell([3.8, 6.6, 0], [0.8, 0.8, 0.8], 'bone'),
      ],
      'upperArmR',
    ),
    part(
      'censer',
      [3.8, 6, 0],
      [
        box([3.6, 3.6, -0.15], [4, 6, 0.15], 'iron'),
        ell([3.8, 3, 0], [1, 1, 1], 'chaos'),
        box([3.4, 2, -0.4], [4.2, 2.6, 0.4], 'iron'),
      ],
      'forearmR',
    ),
  ];
  return finish(
    'crypt-channeler',
    palette,
    parts,
    [{ id: 'censer', part: 'censer', position: [3.8, 3, 0] }],
    animate(parts, { armScale: 0.6 }),
    {
      criticalFeatures: ['Tall hooded caster', 'Twin chaos eyes', 'Swinging censer'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Chaos Construct
// ---------------------------------------------------------------------------
function construct() {
  const palette = [
    { id: 'stone', color: [0.28, 0.24, 0.28] },
    { id: 'stoneDark', color: [0.16, 0.14, 0.18] },
    { id: 'iron', color: [0.42, 0.4, 0.44] },
    {
      id: 'core',
      color: [0.66, 0.3, 0.82],
      surface: { emissive: [0.6, 0.2, 0.8], emissiveStrength: 1 },
    },
    { id: 'brass', color: [0.66, 0.52, 0.28] },
  ];
  const parts = [
    part(
      'hips',
      [0, 16, 0],
      [box([-6, 8, -4], [6, 15, 4], 'stone'), box([-6.6, 13, -4.4], [6.6, 15, 4.4], 'brass')],
    ),
    part(
      'spine',
      [0, 15, 0],
      [
        box([-7, 15, -4.4], [7, 24, 4.4], 'stone'),
        ell([0, 20, 5], [2.6, 3.4, 1.6], 'core'),
        box([-3, 24, -3], [3, 26.4, 3], 'stoneDark'),
      ],
      'hips',
    ),
    part(
      'head',
      [0, 26, 0],
      [
        box([-2.6, 26, -2.6], [2.6, 30, 2.6], 'iron'),
        box([-1.6, 27.4, 2.6], [-0.5, 28.6, 3], 'core'),
        box([0.5, 27.4, 2.6], [1.6, 28.6, 3], 'core'),
        box([-0.6, 30, -0.6], [0.6, 33, 0.6], 'brass'),
      ],
      'spine',
    ),
    part('upperArmL', [-6.5, 23, 0], [box([-10, 14, -3], [-6.5, 23, 3], 'stone')], 'spine'),
    part(
      'forearmL',
      [-9, 14, 0],
      [
        box([-11.4, 5, -2.6], [-8.4, 14, 2.6], 'stoneDark'),
        box([-12.2, 3, -3], [-8, 6, 3], 'iron'),
      ],
      'upperArmL',
    ),
    part('upperArmR', [6.5, 23, 0], [box([6.5, 14, -3], [10, 23, 3], 'stone')], 'spine'),
    part(
      'forearmR',
      [9, 14, 0],
      [box([8.4, 5, -2.6], [11.4, 14, 2.6], 'stoneDark'), box([8, 3, -3], [12.2, 6, 3], 'iron')],
      'upperArmR',
    ),
    part(
      'upperArmL2',
      [-5.6, 19, -3.4],
      [box([-8.2, 12, -5.4], [-5.6, 19, -3.2], 'stone')],
      'spine',
    ),
    part('forearmL2', [-7.4, 12, -4.4], [box([-9, 7, -5], [-6.6, 12, -3.6], 'iron')], 'upperArmL2'),
    part('upperArmR2', [5.6, 19, -3.4], [box([5.6, 12, -5.4], [8.2, 19, -3.2], 'stone')], 'spine'),
    part('forearmR2', [7.4, 12, -4.4], [box([6.6, 7, -5], [9, 12, -3.6], 'iron')], 'upperArmR2'),
    part('thighL', [-4, 9, 0], [box([-6.4, 2, -3], [-3, 9, 3], 'stone')], 'hips'),
    part('shinL', [-4.6, 2, 0], [box([-6.6, 0, -2.4], [-2.8, 2.6, 2.4], 'stoneDark')], 'thighL'),
    part('thighR', [4, 9, 0], [box([3, 2, -3], [6.4, 9, 3], 'stone')], 'hips'),
    part('shinR', [4.6, 2, 0], [box([2.8, 0, -2.4], [6.6, 2.6, 2.4], 'stoneDark')], 'thighR'),
    part('spikeA', [0, 24, -4], [box([-3.4, 24, -8], [-2, 28, -4], 'brass')], 'spine'),
    part('spikeB', [0, 24, -4], [box([2, 24, -8], [3.4, 28, -4], 'brass')], 'spine'),
  ];
  return finish(
    'chaos-construct',
    palette,
    parts,
    [
      { id: 'core', part: 'spine', position: [0, 20, 5.6] },
      { id: 'fist_r', part: 'forearmR', position: [10, 4, 0] },
    ],
    animate(parts, { armScale: 1.6, legScale: 0.7, bodyScale: 1.6 }),
    {
      criticalFeatures: ['Massive asymmetric silhouette', 'Glowing chest core', 'Four arms'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Bone Tyrant
// ---------------------------------------------------------------------------
function tyrant() {
  const palette = [
    { id: 'bone', color: [0.82, 0.79, 0.68] },
    { id: 'boneDark', color: [0.52, 0.49, 0.42] },
    { id: 'shroud', color: [0.15, 0.14, 0.18] },
    {
      id: 'blood',
      color: [0.62, 0.12, 0.16],
      surface: { emissive: [0.55, 0.08, 0.1], emissiveStrength: 0.8 },
    },
    { id: 'crown', color: [0.72, 0.58, 0.28] },
  ];
  const rib = (y) => box([-4.4, y, -2.6], [4.4, y + 0.8, 2.6], 'bone');
  const parts = [
    part(
      'hips',
      [0, 16, 0],
      [
        box([-5, 12, -3], [5, 16, 3], 'boneDark'),
        box([-5.4, 15, -3.4], [5.4, 16.4, 3.4], 'shroud'),
      ],
    ),
    part(
      'spine',
      [0, 16, 0],
      [
        box([-1.2, 16, -1.2], [1.2, 27, 1.2], 'bone'),
        rib(18),
        rib(20.4),
        rib(22.8),
        rib(25.2),
        box([-4.6, 26.4, -2.6], [4.6, 28, 2.6], 'boneDark'),
        ell([0, 22, 4.4], [1.8, 2.2, 1.2], 'blood'),
      ],
      'hips',
    ),
    part(
      'head',
      [0, 28, 0],
      [
        ell([0, 30, 0], [2.6, 2.8, 2.6], 'bone'),
        box([-1.8, 28, 2], [1.8, 29.4, 3], 'boneDark'),
        box([-1.4, 30.4, 2.4], [-0.4, 31.2, 2.8], 'blood'),
        box([0.4, 30.4, 2.4], [1.4, 31.2, 2.8], 'blood'),
        box([-2.2, 32.4, -0.6], [-1.4, 34.6, 0.2], 'crown'),
        box([1.4, 32.4, -0.6], [2.2, 34.6, 0.2], 'crown'),
        box([-0.4, 32.8, -0.4], [0.4, 35.2, 0.4], 'crown'),
      ],
      'spine',
    ),
    part('upperArmL', [-5, 26, 0], [box([-6.6, 17, -1.6], [-4.4, 26, 1.6], 'bone')], 'spine'),
    part(
      'forearmL',
      [-5.6, 17, 0],
      [box([-7, 8, -1.4], [-5, 17, 1.4], 'boneDark'), box([-8, 6, -2], [-4.6, 8.4, 2], 'bone')],
      'upperArmL',
    ),
    part('upperArmR', [5, 26, 0], [box([4.4, 17, -1.6], [6.6, 26, 1.6], 'bone')], 'spine'),
    part(
      'forearmR',
      [5.6, 17, 0],
      [box([5, 8, -1.4], [7, 17, 1.4], 'boneDark'), box([4.6, 6, -2], [8, 8.4, 2], 'bone')],
      'upperArmR',
    ),
    part('thighL', [-3.4, 13, 0], [box([-5, 5, -2], [-2.4, 13, 2], 'bone')], 'hips'),
    part('shinL', [-3.8, 5, 0], [box([-5, 0, -2], [-2.4, 5, 2.4], 'boneDark')], 'thighL'),
    part('thighR', [3.4, 13, 0], [box([2.4, 5, -2], [5, 13, 2], 'bone')], 'hips'),
    part('shinR', [3.8, 5, 0], [box([2.4, 0, -2], [5, 5, 2.4], 'boneDark')], 'thighR'),
    part('cape', [0, 27, -2.6], [box([-5.4, 8, -4], [5.4, 27, -2.6], 'shroud')], 'spine'),
  ];
  return finish(
    'bone-tyrant',
    palette,
    parts,
    [{ id: 'heart', part: 'spine', position: [0, 22, 5.4] }],
    animate(parts, { armScale: 1.4, legScale: 0.8, bodyScale: 1.4 }),
    {
      criticalFeatures: ['Skeletal ribcage', 'Crown of bone', 'Blood heart glow'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Frost Warden
// ---------------------------------------------------------------------------
function warden() {
  const palette = [
    {
      id: 'ice',
      color: [0.55, 0.76, 0.86],
      surface: { emissive: [0.25, 0.55, 0.7], emissiveStrength: 0.35 },
    },
    { id: 'iceDark', color: [0.24, 0.38, 0.5] },
    { id: 'stone', color: [0.38, 0.42, 0.5] },
    { id: 'eye', color: [0.7, 0.95, 1], surface: { emissive: [0.5, 0.9, 1], emissiveStrength: 1 } },
    { id: 'silver', color: [0.72, 0.76, 0.82] },
  ];
  const parts = [
    part('hips', [0, 14, 0], [box([-5, 9, -3], [5, 14, 3], 'iceDark')]),
    part(
      'spine',
      [0, 14, 0],
      [
        box([-5.4, 14, -3.2], [5.4, 23, 3.2], 'stone'),
        box([-5.6, 22, -3.4], [5.6, 23.6, 3.4], 'silver'),
        ell([0, 19, 3.4], [1.6, 2, 1], 'ice'),
      ],
      'hips',
    ),
    part(
      'head',
      [0, 23, 0],
      [
        box([-2.8, 23, -2.8], [2.8, 28, 2.8], 'ice'),
        box([-2, 25, 2.8], [-0.5, 26.4, 3.2], 'eye'),
        box([0.5, 25, 2.8], [2, 26.4, 3.2], 'eye'),
        box([-0.4, 28, -0.4], [0.4, 30, 0.4], 'silver'),
      ],
      'spine',
    ),
    part('upperArmL', [-5.6, 22, 0], [box([-8.2, 13, -2.2], [-5.4, 22, 2.2], 'iceDark')], 'spine'),
    part('forearmL', [-7, 13, 0], [box([-8.8, 6, -2], [-6, 13, 2], 'ice')], 'upperArmL'),
    part('upperArmR', [5.6, 22, 0], [box([5.4, 13, -2.2], [8.2, 22, 2.2], 'iceDark')], 'spine'),
    part('forearmR', [7, 13, 0], [box([6, 6, -2], [8.8, 13, 2], 'ice')], 'upperArmR'),
    part('thighL', [-3.2, 10, 0], [box([-5, 3, -2.4], [-2, 10, 2.4], 'stone')], 'hips'),
    part('shinL', [-3.6, 3, 0], [box([-5, 0, -2.4], [-2, 3.4, 2.4], 'iceDark')], 'thighL'),
    part('thighR', [3.2, 10, 0], [box([2, 3, -2.4], [5, 10, 2.4], 'stone')], 'hips'),
    part('shinR', [3.6, 3, 0], [box([2, 0, -2.4], [5, 3.4, 2.4], 'iceDark')], 'thighR'),
    part('spikeShoulderL', [-5, 22, 0], [box([-7.6, 23, -1.2], [-6, 29, 1.2], 'ice')], 'spine'),
    part('spikeShoulderR', [5, 22, 0], [box([6, 23, -1.2], [7.6, 29, 1.2], 'ice')], 'spine'),
    part('spikeBackA', [0, 22, -3], [box([-2.6, 22, -6], [-1.4, 28, -3], 'ice')], 'spine'),
    part('spikeBackB', [0, 22, -3], [box([1.4, 22, -6], [2.6, 28, -3], 'ice')], 'spine'),
  ];
  return finish(
    'frost-warden',
    palette,
    parts,
    [{ id: 'core', part: 'spine', position: [0, 19, 4.4] }],
    animate(parts, { armScale: 1.2, legScale: 0.9, bodyScale: 1.2 }),
    {
      criticalFeatures: ['Ice crystal crown', 'Frozen shoulder spikes', 'Cold glowing eyes'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Ember Widow (spider)
// ---------------------------------------------------------------------------
function widow() {
  const palette = [
    { id: 'chitin', color: [0.22, 0.14, 0.15] },
    { id: 'chitinDark', color: [0.12, 0.08, 0.09] },
    {
      id: 'ember',
      color: [0.95, 0.42, 0.12],
      surface: { emissive: [0.9, 0.3, 0.05], emissiveStrength: 1 },
    },
    { id: 'ash', color: [0.4, 0.34, 0.3] },
  ];
  const leg = (side, index) => {
    const x = side * (3.4 + index * 0.6);
    const z = -3 + index * 2.4;
    return [
      part(
        `legUpper${side > 0 ? 'R' : 'L'}${index}`,
        [x, 9, z],
        [box([x - 0.8, 4, z - 0.7], [x + 0.8, 9, z + 0.7], 'chitin')],
        'hips',
      ),
      part(
        `legLower${side > 0 ? 'R' : 'L'}${index}`,
        [x + side * 1.2, 4, z],
        [box([x + side * 1.2 - 0.6, 0, z - 0.6], [x + side * 1.2 + 0.6, 4, z + 0.6], 'chitinDark')],
        `legUpper${side > 0 ? 'R' : 'L'}${index}`,
      ),
    ];
  };
  const legs = [-1, 1].flatMap((side) => [0, 1, 2].flatMap((i) => leg(side, i)));
  const parts = [
    part('hips', [0, 10, -2], [ell([0, 11, -3], [4.6, 3.4, 5.4], 'chitin')]),
    part(
      'spine',
      [0, 11, 1],
      [ell([0, 12, 2], [3.6, 3, 4], 'chitinDark'), ell([0, 12.4, 5.4], [1.6, 1.6, 1.6], 'ember')],
      'hips',
    ),
    part(
      'head',
      [0, 12, 6],
      [
        ell([0, 12.4, 8.4], [2.2, 2, 2.4], 'chitin'),
        box([-1.6, 13, 10], [-0.5, 14, 10.6], 'ember'),
        box([0.5, 13, 10], [1.6, 14, 10.6], 'ember'),
      ],
      'spine',
    ),
    ...legs,
  ];
  return finish(
    'ember-widow',
    palette,
    parts,
    [{ id: 'core', part: 'spine', position: [0, 12.4, 6.4] }],
    animate(parts, {
      armScale: 0.8,
      legScale: 1.4,
      legParts: [
        'legUpperL0',
        'legUpperR0',
        'legUpperL1',
        'legUpperR1',
        'legUpperL2',
        'legUpperR2',
      ],
    }),
    {
      criticalFeatures: ['Spider silhouette with six legs', 'Ember core', 'Low aggressive stance'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Druid
// ---------------------------------------------------------------------------
function druid() {
  const palette = [
    { id: 'hide', color: [0.32, 0.26, 0.18] },
    { id: 'moss', color: [0.28, 0.42, 0.24] },
    { id: 'antler', color: [0.72, 0.64, 0.48] },
    { id: 'skin', color: [0.7, 0.55, 0.4] },
    {
      id: 'nature',
      color: [0.45, 0.8, 0.4],
      surface: { emissive: [0.25, 0.6, 0.2], emissiveStrength: 0.6 },
    },
  ];
  const parts = [
    part('hips', [0, 9, 0], [box([-3.2, 6, -2], [3.2, 10, 2], 'hide')]),
    part(
      'spine',
      [0, 10, 0],
      [
        box([-4, 10, -2.4], [4, 16, 2.4], 'moss'),
        box([-4.2, 11.4, -2.6], [4.2, 12.2, 2.6], 'hide'),
      ],
      'hips',
    ),
    part(
      'head',
      [0, 16, 0],
      [
        ell([0, 18.6, 0], [2.6, 2.8, 2.4], 'skin'),
        box([-3.4, 19, -1], [-2.2, 21, 1], 'antler'),
        box([2.2, 19, -1], [3.4, 21, 1], 'antler'),
        box([-3.8, 21, -0.6], [-2.6, 23, 0.6], 'antler'),
        box([2.6, 21, -0.6], [3.8, 23, 0.6], 'antler'),
        box([-1, 19.6, 2.2], [1, 20.4, 2.6], 'nature'),
      ],
      'spine',
    ),
    part('upperArmL', [-3.6, 15, 0], [box([-5.2, 10, -1.2], [-3.4, 15, 1.2], 'moss')], 'spine'),
    part('forearmL', [-4.2, 10, 0], [box([-5.4, 6, -1], [-3.6, 10, 1], 'skin')], 'upperArmL'),
    part('upperArmR', [3.6, 15, 0], [box([3.4, 10, -1.2], [5.2, 15, 1.2], 'moss')], 'spine'),
    part('forearmR', [4.2, 10, 0], [box([3.6, 6, -1], [5.4, 10, 1], 'skin')], 'upperArmR'),
    part('thighL', [-1.6, 9, 0], [box([-2.8, 3, -1.6], [-0.6, 9, 1.6], 'hide')], 'hips'),
    part('shinL', [-1.8, 3, 0], [box([-3, 0, -1.8], [-0.6, 3, 2], 'hide')], 'thighL'),
    part('thighR', [1.6, 9, 0], [box([0.6, 3, -1.6], [2.8, 9, 1.6], 'hide')], 'hips'),
    part('shinR', [1.8, 3, 0], [box([0.6, 0, -1.8], [3, 3, 2], 'hide')], 'thighR'),
    part(
      'staff',
      [4.4, 16, 0],
      [box([4, 0, -0.2], [4.8, 20, 0.2], 'antler'), ell([4.4, 21, 0], [1.2, 1.2, 1.2], 'nature')],
      'forearmR',
    ),
  ];
  return finish(
    'druid',
    palette,
    parts,
    [{ id: 'orb', part: 'staff', position: [4.4, 21, 0] }],
    animate(parts, { armScale: 0.8 }),
    {
      criticalFeatures: ['Antler crown', 'Moss cloak', 'Nature staff'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Ranger
// ---------------------------------------------------------------------------
function ranger() {
  const palette = [
    { id: 'leather', color: [0.35, 0.26, 0.16] },
    { id: 'leatherDark', color: [0.2, 0.15, 0.1] },
    { id: 'hood', color: [0.22, 0.28, 0.22] },
    { id: 'skin', color: [0.78, 0.62, 0.48] },
    { id: 'steel', color: [0.7, 0.72, 0.75] },
    { id: 'bow', color: [0.5, 0.34, 0.18] },
  ];
  const parts = [
    part('hips', [0, 9, 0], [box([-3, 6, -2], [3, 10, 2], 'leather')]),
    part(
      'spine',
      [0, 10, 0],
      [
        box([-3.4, 10, -2.2], [3.4, 16, 2.2], 'leather'),
        box([-3.6, 13.4, -2.4], [3.6, 14.2, 2.4], 'leatherDark'),
      ],
      'hips',
    ),
    part(
      'head',
      [0, 16, 0],
      [
        ell([0, 18.4, 0], [2.4, 2.6, 2.4], 'skin'),
        box([-2.8, 17.4, -2.4], [2.8, 20.6, 2.2], 'hood'),
        box([-2.8, 20.4, -2.2], [2.8, 22, 2.6], 'hood'),
        box([-2.8, 17.4, 2.2], [-2.2, 20.6, 2.6], 'hood'),
        box([2.2, 17.4, 2.2], [2.8, 20.6, 2.6], 'hood'),
      ],
      'spine',
    ),
    part('upperArmL', [-3.2, 15, 0], [box([-4.6, 10, -1], [-3.2, 15, 1], 'leather')], 'spine'),
    part(
      'forearmL',
      [-3.8, 10, 0],
      [
        box([-4.8, 6, -0.9], [-3.2, 10, 0.9], 'leatherDark'),
        ell([-4.1, 5.6, 0], [0.8, 0.8, 0.8], 'skin'),
      ],
      'upperArmL',
    ),
    part('upperArmR', [3.2, 15, 0], [box([3.2, 10, -1], [4.6, 15, 1], 'leather')], 'spine'),
    part(
      'forearmR',
      [3.8, 10, 0],
      [
        box([3.2, 6, -0.9], [4.8, 10, 0.9], 'leatherDark'),
        ell([4.1, 5.6, 0], [0.8, 0.8, 0.8], 'skin'),
      ],
      'upperArmR',
    ),
    part(
      'bow',
      [4.6, 9, 0],
      [
        box([4.2, 3, -0.2], [4.8, 16, 0.2], 'bow'),
        box([4.5, 15, -1.4], [4.9, 16, 0.2], 'bow'),
        box([4.5, 3, -0.2], [4.9, 3.8, 1.4], 'bow'),
        box([4.6, 3.6, 0], [4.62, 15.2, 0.04], 'steel'),
      ],
      'forearmL',
    ),
    part('thighL', [-1.6, 9, 0], [box([-2.8, 3, -1.6], [-0.6, 9, 1.6], 'leatherDark')], 'hips'),
    part('shinL', [-1.8, 3, 0], [box([-3, 0, -2], [-0.6, 3, 2.2], 'leather')], 'thighL'),
    part('thighR', [1.6, 9, 0], [box([0.6, 3, -1.6], [2.8, 9, 1.6], 'leatherDark')], 'hips'),
    part('shinR', [1.8, 3, 0], [box([0.6, 0, -2], [3, 3, 2.2], 'leather')], 'thighR'),
    part(
      'quiver',
      [0, 15, -2.4],
      [
        box([-1.2, 12, -3.6], [1.2, 16, -2.4], 'leatherDark'),
        box([-0.8, 16, -3.2], [-0.4, 18, -2.8], 'steel'),
        box([0.4, 16, -3.2], [0.8, 18, -2.8], 'steel'),
      ],
      'spine',
    ),
  ];
  return finish(
    'ranger',
    palette,
    parts,
    [{ id: 'bow', part: 'bow', position: [4.6, 9, 0] }],
    animate(parts, { armScale: 0.9 }),
    {
      criticalFeatures: ['Hooded ranger silhouette', 'Recurve bow', 'Quiver with arrows'],
      requiredViews: VIEWS,
    },
  );
}

// ---------------------------------------------------------------------------
// Abyss Wisp (summon)
// ---------------------------------------------------------------------------
function wisp() {
  const palette = [
    {
      id: 'abyss',
      color: [0.4, 0.7, 0.75],
      surface: { emissive: [0.3, 0.7, 0.8], emissiveStrength: 1 },
    },
    { id: 'void', color: [0.16, 0.22, 0.3] },
    {
      id: 'spark',
      color: [0.85, 0.95, 1],
      surface: { emissive: [0.7, 0.9, 1], emissiveStrength: 1 },
    },
  ];
  const parts = [
    part(
      'core',
      [0, 6, 0],
      [ell([0, 6, 0], [2.2, 2.2, 2.2], 'void'), ell([0, 6, 0], [1.4, 1.4, 1.4], 'abyss')],
    ),
    part('shardA', [0, 5, 0], [box([-0.5, 2, -0.5], [0.5, 3, 0.5], 'abyss')], 'core'),
    part('shardB', [0, 7, 0], [box([2.6, 6, -0.4], [3.6, 7, 0.4], 'spark')], 'core'),
    part('shardC', [0, 7, 0], [box([-3.6, 7, -0.4], [-2.6, 8, 0.4], 'spark')], 'core'),
  ];
  return finish(
    'abyss-wisp',
    palette,
    parts,
    [{ id: 'anchor', part: 'core', position: [0, 6, 0] }],
    [
      clip('idle', 2.0, true, [
        track('core', [
          key(0, [0, 0, 0], [0, 0, 0]),
          key(1, [0, 0.4, 0], [0, 0.4, 0]),
          key(2, [0, 0, 0], [0, 0, 0]),
        ]),
      ]),
      clip('cast', 0.6, false, [
        track('core', [key(0, [0, 0, 0]), key(0.3, [0, 1.4, 0]), key(0.6, [0, 0, 0])]),
      ]),
    ],
    {
      criticalFeatures: ['Floating abyss core', 'Orbiting sparks'],
      requiredViews: VIEWS,
    },
  );
}

const recipes = [
  witch(),
  stalker(),
  channeler(),
  construct(),
  tyrant(),
  warden(),
  widow(),
  druid(),
  ranger(),
  wisp(),
];
let failed = 0;
for (const recipe of recipes) {
  const validated = validateCharacterRecipe(recipe);
  if (!validated.ok) {
    failed += 1;
    console.error(`[generate-characters] ${recipe.id} INVALID`);
    for (const error of validated.errors)
      console.error(`  ${error.path} [${error.code}] ${error.message}`);
    continue;
  }
  const compiled = compileCharacterAsset(recipe);
  if (!compiled.ok) {
    failed += 1;
    console.error(`[generate-characters] ${recipe.id} COMPILE FAILED`);
    for (const error of compiled.errors) console.error(`  ${error.path}: ${error.message}`);
    continue;
  }
  writeFileSync(resolve(outDir, `${recipe.id}.json`), JSON.stringify(recipe, null, 2), 'utf8');
  console.log(
    `[generate-characters] ${recipe.id}: ok (${recipe.parts.length} parts, ${recipe.clips.length} clips)`,
  );
}
if (failed > 0) {
  process.exitCode = 1;
  console.error(`[generate-characters] ${failed} model(s) failed`);
} else {
  console.log(`[generate-characters] wrote ${recipes.length} models to ${outDir}`);
}
