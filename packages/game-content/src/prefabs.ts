import type { PrefabDefinitionV1 } from '@arpg/game-domain';

/** One authored prefab voxel equals 0.25 world units. */
export const PREFAB_VOXEL_WORLD = 0.25;

interface RecipePart {
  readonly type: 'Part';
  readonly id: string;
  readonly asset: 'box';
  readonly params: {
    readonly w: { Float: number };
    readonly h: { Float: number };
    readonly d: { Float: number };
  };
  readonly at: { readonly type: 'At'; readonly pos: [number, number, number] };
  readonly label: string;
}

interface RecipeV3Json {
  readonly format_version: 3;
  readonly name: string;
  readonly palette: 'crypt';
  readonly seed: number;
  readonly units: readonly RecipePart[];
}

const vox = (world: number): number => Math.max(1, Math.round(world / PREFAB_VOXEL_WORLD));

/** Builds a legal RecipeV3 from world-space boxes; compiled game-side by Voxkera. */
export function makeBuildingRecipe(
  name: string,
  boxes: readonly {
    readonly id: string;
    readonly w: number;
    readonly h: number;
    readonly d: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly label: string;
  }[],
): RecipeV3Json {
  return {
    format_version: 3,
    name,
    palette: 'crypt',
    seed: 7,
    units: boxes.map((box) => ({
      type: 'Part',
      id: box.id,
      asset: 'box',
      params: {
        w: { Float: vox(box.w) },
        h: { Float: vox(box.h) },
        d: { Float: vox(box.d) },
      },
      at: { type: 'At', pos: [box.x, box.y, box.z] },
      label: box.label,
    })),
  };
}

function svgThumb(
  draw: string,
  bg = '#17141a',
  accent = '#8f3b3b',
): { readonly kind: 'svg'; readonly dataUri: string } {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity=".55"/><stop offset="1" stop-color="${bg}" stop-opacity="0"/></linearGradient></defs>
<rect width="96" height="96" rx="10" fill="${bg}"/>
<rect width="96" height="96" rx="10" fill="url(#g)" opacity=".5"/>
${draw}
</svg>`;
  return { kind: 'svg', dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
}

const STONE = '#6d6572';
const STONE_DARK = '#463f4c';
const TRIM = '#a8865a';
const EMBER = '#d9772f';
const WOOD = '#5b4430';

export const PREFABS: Record<string, PrefabDefinitionV1> = {
  'crypt-wall-01': {
    schemaVersion: 1,
    id: 'crypt-wall-01',
    title: 'Crypt Wall',
    kind: 'obstacle',
    collider: { shape: 'box', width: 4, depth: 0.8, radius: 0, height: 2.6 },
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    budgetCost: 2,
    allowedInUGC: true,
    themeIds: ['crypt'],
    buildingRecipe: makeBuildingRecipe('crypt-wall-01', [
      { id: 'body', w: 4, h: 2.4, d: 0.8, x: 0, y: 0, z: 0, label: 'crypt-stone' },
      { id: 'cap', w: 4.2, h: 0.2, d: 1, x: 0, y: 2.4, z: 0, label: 'crypt-trim' },
    ]),
    thumbnail: svgThumb(
      `<rect x="16" y="34" width="64" height="28" fill="${STONE}"/><rect x="16" y="34" width="64" height="6" fill="${STONE_DARK}"/><rect x="14" y="28" width="68" height="7" fill="${TRIM}"/>`,
    ),
  },

  'crypt-pillar-01': {
    schemaVersion: 1,
    id: 'crypt-pillar-01',
    title: 'Crypt Pillar',
    kind: 'obstacle',
    collider: { shape: 'box', width: 0.9, depth: 0.9, radius: 0, height: 3 },
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    budgetCost: 1,
    allowedInUGC: true,
    themeIds: ['crypt'],
    buildingRecipe: makeBuildingRecipe('crypt-pillar-01', [
      { id: 'base', w: 1, h: 0.3, d: 1, x: 0, y: 0, z: 0, label: 'crypt-trim' },
      { id: 'shaft', w: 0.75, h: 2.4, d: 0.75, x: 0, y: 0.3, z: 0, label: 'crypt-stone' },
      { id: 'capital', w: 1, h: 0.3, d: 1, x: 0, y: 2.7, z: 0, label: 'crypt-trim' },
    ]),
    thumbnail: svgThumb(
      `<rect x="42" y="20" width="12" height="52" fill="${STONE}"/><rect x="38" y="16" width="20" height="6" fill="${TRIM}"/><rect x="38" y="70" width="20" height="6" fill="${TRIM}"/>`,
    ),
  },

  'crypt-pillar-cracked': {
    schemaVersion: 1,
    id: 'crypt-pillar-cracked',
    title: 'Cracked Pillar',
    kind: 'destructible',
    collider: { shape: 'box', width: 0.9, depth: 0.9, radius: 0, height: 2.8 },
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    destructible: {
      maxHealth: 60,
      debrisPresetId: 'debris-stone',
      navOccupancyPolicy: 'passableWhenBroken',
    },
    budgetCost: 2,
    allowedInUGC: true,
    themeIds: ['crypt'],
    buildingRecipe: makeBuildingRecipe('crypt-pillar-cracked', [
      { id: 'base', w: 1, h: 0.3, d: 1, x: 0, y: 0, z: 0, label: 'crypt-trim' },
      { id: 'shaft-lower', w: 0.8, h: 1.2, d: 0.8, x: -0.06, y: 0.3, z: 0, label: 'crypt-stone' },
      {
        id: 'shaft-upper',
        w: 0.7,
        h: 1.05,
        d: 0.7,
        x: 0.08,
        y: 1.5,
        z: 0.03,
        label: 'crypt-stone',
      },
      { id: 'fracture', w: 0.5, h: 0.1, d: 0.5, x: 0.02, y: 1.42, z: 0, label: 'crypt-trim' },
    ]),
    thumbnail: svgThumb(
      `<rect x="42" y="22" width="12" height="24" fill="${STONE}"/><rect x="44" y="46" width="12" height="26" fill="${STONE_DARK}"/><path d="M46 44 l6 -2 l-2 4 l-4 2 z" fill="${TRIM}" opacity=".8"/>`,
    ),
  },

  'stone-barricade': {
    schemaVersion: 1,
    id: 'stone-barricade',
    title: 'Stone Barricade',
    kind: 'cover',
    collider: { shape: 'box', width: 2.4, depth: 0.8, radius: 0, height: 1.4 },
    blocksNav: true,
    blocksProjectiles: true,
    blocksLineOfSight: true,
    budgetCost: 2,
    allowedInUGC: true,
    themeIds: ['crypt'],
    buildingRecipe: makeBuildingRecipe('stone-barricade', [
      { id: 'plinth', w: 2.4, h: 0.4, d: 0.8, x: 0, y: 0, z: 0, label: 'crypt-stone' },
      { id: 'plank-a', w: 2.3, h: 0.35, d: 0.5, x: 0, y: 0.45, z: 0, label: 'crypt-wood' },
      { id: 'plank-b', w: 2.2, h: 0.35, d: 0.45, x: 0, y: 0.9, z: 0, label: 'crypt-wood' },
      { id: 'brace', w: 0.25, h: 1.2, d: 0.3, x: -0.9, y: 0.2, z: 0.3, label: 'crypt-trim' },
    ]),
    thumbnail: svgThumb(
      `<rect x="20" y="52" width="56" height="10" fill="${STONE_DARK}"/><rect x="22" y="42" width="52" height="9" fill="${WOOD}"/><rect x="24" y="32" width="48" height="9" fill="${WOOD}"/>`,
    ),
  },

  'crypt-brazier': {
    schemaVersion: 1,
    id: 'crypt-brazier',
    title: 'Crypt Brazier',
    kind: 'decor',
    collider: { shape: 'circle', width: 0.7, depth: 0.7, radius: 0.35, height: 1.4 },
    blocksNav: false,
    blocksProjectiles: false,
    blocksLineOfSight: false,
    budgetCost: 1,
    allowedInUGC: true,
    themeIds: ['crypt'],
    buildingRecipe: makeBuildingRecipe('crypt-brazier', [
      { id: 'stem', w: 0.35, h: 1, d: 0.35, x: 0, y: 0, z: 0, label: 'crypt-trim' },
      { id: 'bowl', w: 0.8, h: 0.25, d: 0.8, x: 0, y: 1, z: 0, label: 'crypt-stone' },
      { id: 'ember', w: 0.35, h: 0.25, d: 0.35, x: 0, y: 1.25, z: 0, label: 'crypt-ember' },
    ]),
    thumbnail: svgThumb(
      `<rect x="45" y="52" width="6" height="22" fill="${TRIM}"/><ellipse cx="48" cy="52" rx="12" ry="5" fill="${STONE}"/><circle cx="48" cy="44" r="7" fill="${EMBER}" opacity=".85"/>`,
    ),
  },

  'crypt-rubble': {
    schemaVersion: 1,
    id: 'crypt-rubble',
    title: 'Crypt Rubble',
    kind: 'decor',
    collider: { shape: 'circle', width: 1, depth: 1, radius: 0.5, height: 0.4 },
    blocksNav: false,
    blocksProjectiles: false,
    blocksLineOfSight: false,
    budgetCost: 1,
    allowedInUGC: true,
    themeIds: ['crypt'],
    buildingRecipe: makeBuildingRecipe('crypt-rubble', [
      { id: 'chunk-a', w: 0.6, h: 0.25, d: 0.5, x: -0.2, y: 0, z: 0, label: 'crypt-stone' },
      { id: 'chunk-b', w: 0.4, h: 0.2, d: 0.6, x: 0.3, y: 0, z: 0.2, label: 'crypt-stone' },
      { id: 'chunk-c', w: 0.3, h: 0.15, d: 0.3, x: 0.1, y: 0.2, z: -0.2, label: 'crypt-trim' },
    ]),
    thumbnail: svgThumb(
      `<path d="M28 68 l10 -12 l14 4 l-4 12 z" fill="${STONE}"/><path d="M52 70 l8 -8 l12 3 l-3 9 z" fill="${STONE_DARK}"/>`,
    ),
  },
};
