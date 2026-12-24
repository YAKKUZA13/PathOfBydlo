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
import { enemyModel } from './enemy-models.mjs';
import { knightRecipe } from './character-knight.mjs';
import { heroRecipe } from './character-heroes.mjs';
import { creatureActions } from './character-creatures.mjs';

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
  const walk = [];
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
              key(0, [-0.3 * armScale, 0, 0]),
              key(0.4, [0.3 * armScale, 0, 0]),
              key(0.8, [-0.3 * armScale, 0, 0]),
            ]),
          ]
        : []),
      ...(has('upperArmR')
        ? [
            track('upperArmR', [
              key(0, [0.3 * armScale, 0, 0]),
              key(0.4, [-0.3 * armScale, 0, 0]),
              key(0.8, [0.3 * armScale, 0, 0]),
            ]),
          ]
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
  if (!['witch', 'ranger', 'druid'].includes(id)) clips.push(...creatureActions(id, parts));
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

function enemy(id, criticalFeatures, options = {}) {
  const { parts, palette, sockets } = enemyModel(id);
  if (id === 'ember-widow' || id === 'cinder-spider') {
    options.legParts = ['L0', 'R0', 'R1', 'L1', 'L2', 'R2', 'R3', 'L3'].map((s) => 'legUpper' + s);
    options.legScale = 0.38;
  }
  const clips = animate(parts, options);
  if (id === 'eclipse-lord' || id === 'grief-king') {
    for (const c of clips.filter((c) => c.id === 'idle' || c.id === 'walk')) {
      c.duration = 2.8;
      const sway = (name, angle, lift = 0) =>
        track(name, [
          key(0, [0, 0, -angle]),
          key(1.4, [0, 0, angle], [0, lift, 0]),
          key(2.8, [0, 0, -angle]),
        ]);
      if (id === 'grief-king') {
        c.tracks = [
          sway('hips', 0, 1.7),
          sway('head', 0.05),
          sway('soul', 0.18, 0.9),
          track('crown', [
            key(0, [0, -0.23, 0]),
            key(1.4, [0, 0.23, 0], [0, -1, 0]),
            key(2.8, [0, -0.23, 0]),
          ]),
        ];
        for (const side of ['L', 'R']) {
          const sign = side === 'L' ? -1 : 1;
          c.tracks.push(
            sway('forearm' + side, sign * 0.12, -0.65),
            sway('pyre' + side, -sign * 0.2, 0.6),
            sway('mantle' + side, sign * 0.09),
          );
        }
        continue;
      }
      c.tracks = [sway('hips', 0, 1.6), sway('halo', 0.14), sway('head', 0.045)];
      for (const side of ['L', 'R']) {
        const sign = side === 'L' ? -1 : 1;
        c.tracks.push(
          sway('forearm' + side, sign * 0.07, -0.6),
          sway('chain' + side, -sign * 0.28),
          sway('tasset' + side, sign * 0.12),
        );
      }
    }
  }
  return finish(id, palette, parts, sockets, clips, {
    criticalFeatures,
    requiredViews: VIEWS,
  });
}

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
      [
        ell([0, 6, 0], [2.2, 2.2, 2.2], 'void'),
        ell([0, 6, 0], [1.4, 1.4, 1.4], 'abyss'),
        box([-3, 5, -1], [-2, 7, 1], 'void'),
        box([2, 5, -1], [3, 7, 1], 'void'),
        box([-1, 8, 0], [1, 9, 1], 'void'),
        box([-1, 6, 2], [1, 7, 3], 'spark'),
      ],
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
  knightRecipe(),
  heroRecipe('witch', finish, animate),
  enemy('ash-stalker', ['Skull mask', 'Ember mane', 'Long claws'], {
    armScale: 1.2,
    legScale: 1.1,
  }),
  enemy('crypt-channeler', ['Gold edged hood', 'Swinging censer'], { armScale: 0.6 }),
  enemy('chaos-construct', ['Four arms', 'Asymmetric fists', 'Chaos furnaces'], {
    armScale: 1.6,
    legScale: 0.7,
    bodyScale: 1.6,
  }),
  enemy('bone-tyrant', ['Bone crown', 'Ribcage', 'Blood heart', 'Split cape'], {
    armScale: 1.4,
    legScale: 0.8,
    bodyScale: 1.4,
  }),
  enemy('frost-warden', ['Ice crown', 'Crystal pauldrons'], {
    armScale: 1.2,
    legScale: 0.9,
    bodyScale: 1.2,
  }),
  enemy('ember-widow', ['Eight articulated legs', 'Ember hourglass', 'Twin spines']),
  heroRecipe('druid', finish, animate),
  heroRecipe('ranger', finish, animate),
  enemy('cinder-spider', ['Copper carapace', 'Eight articulated legs']),
  enemy('grove-guardian', ['Branch antlers', 'Moss shoulders']),
  enemy('rime-sentry', ['Frost visor', 'Ice shoulders']),
  enemy('eclipse-lord', ['Double eclipse halo', 'Floating armour', 'Gilded claws'], {
    armScale: 0.25,
    bodyScale: 0.7,
  }),
  enemy('grief-king', ['Clasped skull', 'Flaming iron crown', 'Chain-draped shroud']),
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
