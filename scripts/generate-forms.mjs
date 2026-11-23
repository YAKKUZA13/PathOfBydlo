import { writeFileSync } from 'node:fs';
import { validateCharacterRecipe } from '@voxkera/engine-recipe';
import { compileCharacterAsset } from '@voxkera/voxel-core';
const box = (min, max, color) => ({ kind: 'box', min, max, color });
for (const kind of ['bear', 'wolf']) {
  const bear = kind === 'bear',
    fur = bear ? [0.32, 0.23, 0.17] : [0.48, 0.53, 0.57],
    width = bear ? 5 : 3;
  const parts = [
    { id: 'hips', pivot: [0, 7, -3], shapes: [box([-width, 5, -8], [width, 12, 6], 'fur')] },
    {
      id: 'spine',
      parent: 'hips',
      pivot: [0, 9, 3],
      shapes: [
        box([-width, 7, 0], [width, 14, 8], 'fur'),
        box([-width + 1, 5, 5], [width - 1, 9, 9], 'chest'),
      ],
    },
    {
      id: 'head',
      parent: 'spine',
      pivot: [0, 12, 7],
      shapes: [
        box([-3, 10, 6], [3, 16, 12], 'fur'),
        box([-2, 10, 11], [2, 13, bear ? 14 : 17], 'muzzle'),
        box([-2, 11, bear ? 14 : 17], [2, 13, bear ? 15 : 18], 'nose'),
        box([-3, 15, 7], [-1, 18, 10], 'fur'),
        box([1, 15, 7], [3, 18, 10], 'fur'),
        box([-3, 13, 11], [-2, 14, 12], 'eye'),
        box([2, 13, 11], [3, 14, 12], 'eye'),
      ],
    },
    ...[
      ['thighL', -width + 1, -5],
      ['thighR', width - 1, -5],
      ['upperArmL', -width + 1, 5],
      ['upperArmR', width - 1, 5],
    ].map(([id, x, z]) => ({
      id,
      parent: 'hips',
      pivot: [x, 8, z],
      shapes: [
        box([x - 1, 0, z - 1], [x + 2, 9, z + 2], 'fur'),
        box([x - 1, 0, z + 1], [x + 2, 2, z + 4], 'claw'),
      ],
    })),
    {
      id: 'tail',
      parent: 'hips',
      pivot: [0, 8, -8],
      shapes: [box([-1, 6, bear ? -10 : -15], [1, 9, -7], 'fur')],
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
      ['thighL', 'thighR', 'upperArmL', 'upperArmR'].map((id, i) =>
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
  ];
  const recipe = {
    formatVersion: 1,
    kind: 'character',
    id: `druid-${kind}`,
    palette: [
      { id: 'fur', color: fur },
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
    sockets: [],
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
