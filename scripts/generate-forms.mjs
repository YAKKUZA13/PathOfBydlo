import { writeFileSync } from 'node:fs';
import { validateCharacterRecipe } from '@voxkera/engine-recipe';
import { compileCharacterAsset } from '@voxkera/voxel-core';
const box = (min, max, color) => ({ kind: 'box', min, max, color });
const ell = (center, radii, color) => ({ kind: 'ellipsoid', center, radii, color });
for (const kind of ['bear', 'wolf']) {
  const bear = kind === 'bear',
    fur = bear ? [0.32, 0.23, 0.17] : [0.48, 0.53, 0.57],
    width = bear ? 5 : 3;
  const parts = [
    {
      id: 'hips',
      pivot: [0, 7, -3],
      shapes: [
        ell([0, 8, -3], [width, bear ? 4.7 : 3.4, 6], 'fur'),
        ell([0, 10, -3], [width - 0.6, 2.8, 4], 'ridge'),
      ],
    },
    {
      id: 'spine',
      parent: 'hips',
      pivot: [0, 9, 3],
      shapes: [
        ell([0, 9.5, 4], [width + 0.4, bear ? 5.5 : 4.0, 5.6], 'fur'),
        ell([0, 8, 7.5], [width - 0.8, 3.7, 2.7], 'chest'),
        ell([0, 12, 3], [width - 0.3, bear ? 4.1 : 2.8, 4.6], 'ridge'),
      ],
    },
    {
      id: 'head',
      parent: 'spine',
      pivot: [0, 12, 7],
      shapes: [
        ell([0, 12.5, 10], [bear ? 3.5 : 2.8, 3.5, 4], 'fur'),
        ell([0, 11.6, bear ? 13 : 14], [bear ? 2.7 : 1.8, 2.2, bear ? 3 : 4], 'muzzle'),
        box([-1, 11, bear ? 15 : 17], [1, 13, bear ? 16 : 18], 'nose'),
        box([-3, 15, 8], [-1, bear ? 17 : 19, 10], 'ridge'),
        box([1, 15, 8], [3, bear ? 17 : 19, 10], 'ridge'),
        ...(bear ? [] : [box([-2, 18, 8], [-1, 20, 9], 'fur'), box([1, 18, 8], [2, 20, 9], 'fur')]),
        box([-3, 13, 11], [-2, 14, 12], 'eye'),
        box([2, 13, 11], [3, 14, 12], 'eye'),
      ],
    },
    ...[
      ['thighL', -width + 1, -5],
      ['thighR', width - 1, -5],
      ['upperArmL', -width + 1, 5],
      ['upperArmR', width - 1, 5],
    ].flatMap(([id, x, z]) => {
      const front = id.startsWith('upper');
      const lower = `${front ? 'forearm' : 'shin'}${id.at(-1)}`;
      const hock = z + (bear ? 0 : front ? 1 : -2);
      return [
        {
          id,
          parent: front ? 'spine' : 'hips',
          pivot: [x, 8, z],
          shapes: [
            ell([x, 6.5, z], [bear ? 1.7 : 1.1, 2.8, bear ? 2 : 1.5], 'fur'),
            box([x - 1, 3, hock - 1], [x + 1, 7, hock + 1], 'fur'),
          ],
        },
        {
          id: lower,
          parent: id,
          pivot: [x, 4, hock],
          shapes: [
            box([x - 1, 0, hock - 1], [x + 1, 4, hock + 1], 'ridge'),
            box([x - 1, 0, hock + 1], [x + 1, 1, hock + (bear ? 4 : 3)], 'claw'),
          ],
        },
      ];
    }),
    {
      id: 'tail',
      parent: 'hips',
      pivot: [0, 8, -8],
      shapes: [
        ell([0, 7, bear ? -8 : -12], [1.4, 1.65, bear ? 2.2 : 5], 'fur'),
        ...(bear ? [] : [ell([0, 6.7, -15], [1.2, 1.1, 2.4], 'ridge')]),
      ],
    },
  ];
  const key = (time, rotation = [0, 0, 0]) => ({ time, rotation, translation: [0, 0, 0] });
  const track = (part, keys) => ({ part, interpolation: 'linear', keys });
  const clip = (id, duration, loop, tracks) => ({ id, duration, loop, tracks });
  const clips = [
    clip('idle', 2, true, [track('spine', [key(0), key(1, [0.025, 0, 0]), key(2)])]),
    clip(
      'walk',
      0.65,
      true,
      ['thighL', 'thighR', 'upperArmR', 'upperArmL'].map((id, i) =>
        track(id, [
          key(0, [i % 2 ? 0.45 : -0.45, 0, 0]),
          key(0.325, [i % 2 ? -0.45 : 0.45, 0, 0]),
          key(0.65, [i % 2 ? 0.45 : -0.45, 0, 0]),
        ]),
      ),
    ),
    ...['attack', 'heavy', 'cast', 'hurt', 'dodge', 'death'].map((id, i) =>
      clip(id, 0.6, false, [
        track('spine', [
          key(0),
          key(0.25, [id === 'death' ? 1.3 : 0.3, 0, i === 0 ? 0.2 : 0]),
          key(0.6, id === 'death' ? [1.3, 0, 0] : [0, 0, 0]),
        ]),
      ]),
    ),
    clip(bear ? 'bear-maul' : 'wolf-pounce', 1, false, [
      track('hips', [key(0), key(0.39, [-0.08, 0, 0]), key(0.5, [0.09, 0, 0]), key(1)]),
      track('spine', [
        key(0),
        key(0.42, [bear ? -0.55 : -0.28, 0.1, 0]),
        key(0.5, [bear ? 0.43 : 0.21, -0.1, 0]),
        key(0.71, [0.19, 0, 0]),
        key(1),
      ]),
      track('head', [key(0), key(0.42, [0.14, 0.1, 0]), key(0.5, [-0.31, 0, 0]), key(1)]),
      track('upperArmR', [
        key(0),
        key(0.41, [-1.22, 0.27, 0.7]),
        key(0.5, [-0.68, -0.82, 0.2]),
        key(1),
      ]),
      track('upperArmL', [
        key(0),
        key(0.41, [-0.65, 0, -0.23]),
        key(0.5, [-0.87, 0.22, -0.15]),
        key(1),
      ]),
      track('forearmR', [key(0), key(0.42, [-0.7, 0, 0]), key(0.5, [0.24, 0, 0]), key(1)]),
    ]),
    clip('beast-cast', 1, false, [
      track('spine', [key(0), key(0.42, [-0.38, 0, 0]), key(0.5, [0.12, 0, 0]), key(1)]),
      track('head', [key(0), key(0.42, [-0.29, 0, 0]), key(0.5, [-0.13, 0, 0]), key(1)]),
    ]),
  ];
  const recipe = {
    formatVersion: 1,
    kind: 'character',
    id: `druid-${kind}`,
    palette: [
      { id: 'fur', color: fur },
      { id: 'ridge', color: bear ? [0.22, 0.16, 0.12] : [0.27, 0.35, 0.41] },
      { id: 'chest', color: [0.55, 0.48, 0.38] },
      { id: 'muzzle', color: [0.68, 0.61, 0.51] },
      { id: 'nose', color: [0.12, 0.13, 0.15] },
      { id: 'claw', color: [0.8, 0.78, 0.69] },
      {
        id: 'eye',
        color: [0.3, 0.9, 0.6],
        surface: { emissive: [0.2, 0.6, 0.4], emissiveStrength: 0.4 },
      },
    ],
    parts,
    clips,
    sockets: [{ id: 'maw', part: 'head', position: [0, 11.7, bear ? 15 : 18] }],
    budget: { maxCandidateCells: 120000, maxMeshingCells: 120000, maxVoxels: 60000 },
    quality: {
      criticalFeatures: ['Quadruped silhouette', 'Muzzle', 'Four legs'],
      requiredViews: ['front', 'side', 'back', 'three-quarter'],
    },
  };
  const valid = validateCharacterRecipe(recipe),
    compiled = compileCharacterAsset(recipe);
  if (!valid.ok || !compiled.ok)
    throw new Error(JSON.stringify(!valid.ok ? valid.errors : compiled));
  writeFileSync(`assets/characters/druid-${kind}.json`, JSON.stringify(recipe, null, 2));
  console.log(`Validated druid-${kind}`);
}
