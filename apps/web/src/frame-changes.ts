import {
  hashString,
  type CompiledDungeon,
  type ContentCatalog,
  type FrameSnapshot,
} from '@arpg/game-domain';
import { DEFAULT_PRESENTATION, type Presentation, type GameRenderer } from '@arpg/game-client';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { check, editStyle, editRecipe, isStyle, sourcePath, type AssetEdit } from './asset-edits';

type PatchStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Recipes = Readonly<Record<string, unknown>>;
type World = {
  presentation?: Presentation;
  dungeon: CompiledDungeon;
  recipes: Recipes;
  catalog: ContentCatalog;
};
type Edit = AssetEdit | { kind: 'spawn'; encounter: string; slot: number; x: number; z: number };
type Entry = { patch: Edit; base: string };
export type Workshop = World & {
  key: string;
  raw: string | null;
  stack: Entry[];
  invalid: boolean;
};
export type Candidate = World & {
  entry: Entry;
  reason: string;
  diff: string;
  frame: FrameSnapshot;
};

function recipe(recipes: Recipes, id: string) {
  check(typeof id === 'string' && Object.hasOwn(recipes, id));
  return recipes[id] as CharacterRecipeV1;
}

function apply(world: World, patch: Edit) {
  const { dungeon, recipes, catalog } = world;
  check(patch && typeof patch === 'object');
  const fields = Object.keys(patch).sort().join(',');
  if (patch.kind !== 'spawn') {
    const path = sourcePath(patch);
    if (isStyle(patch)) {
      const original = world.presentation ?? DEFAULT_PRESENTATION;
      const { source, diff } = editStyle(original, patch);
      return {
        ...world,
        presentation: source,
        entry: { patch, base: hashString(JSON.stringify(original)) },
        diff: path + ' · ' + diff,
      };
    }
    const original = recipe(recipes, patch.character);
    const { source, diff } = editRecipe(original, patch);
    return {
      ...world,
      recipes: { ...recipes, [patch.character]: source },
      entry: { patch, base: hashString(JSON.stringify(original)) },
      diff: path + ' · ' + diff,
    };
  }
  check(patch.kind === 'spawn' && fields === 'encounter,kind,slot,x,z');
  const { encounter, slot, x, z } = patch;
  check(Number.isInteger(slot) && slot >= 0 && Number.isFinite(x) && Number.isFinite(z));
  const group = dungeon.encounters.find((e) => e.encounterId === encounter);
  const from = group?.initialPositions?.[slot];
  check(group && !group.batches && from, 'Точка появления не найдена.');
  const radius = catalog.mobs[group.mobId]!.radius;
  const zone = group.spawnZone;
  check(Math.hypot(x - from.x, z - from.z) > 0.01, 'Позиция уже задана.');
  check(
    Math.hypot(x - zone.x, z - zone.z) + radius <= zone.radius + 1e-8,
    'Моб выходит за границу зоны появления.',
  );
  const b = dungeon.bounds;
  check(
    x >= b.minX + radius && x <= b.maxX - radius && z >= b.minZ + radius && z <= b.maxZ - radius,
    'Точка за пределами карты.',
  );
  for (const o of dungeon.obstacles) {
    if (!o.blocksNav) continue;
    const dx = Math.abs(x - o.x),
      dz = Math.abs(z - o.z);
    const gap =
      o.shape === 'circle'
        ? Math.hypot(dx, dz) - o.radius
        : Math.hypot(Math.max(0, dx - o.width / 2), Math.max(0, dz - o.depth / 2));
    check(gap >= radius + 0.1, 'Занято препятствием ' + o.id);
  }
  check(
    Math.hypot(x - dungeon.spawn.x, z - dungeon.spawn.z) >= radius + 1,
    'Слишком близко к герою.',
  );
  for (const other of dungeon.encounters) {
    const r = Math.max(...(other.batches ?? [other]).map((b) => catalog.mobs[b.mobId]!.radius));
    other.initialPositions?.forEach((p, i) => {
      if (group !== other || i !== slot)
        check(
          Math.hypot(x - p.x, z - p.z) >= radius + r + 0.1,
          'Пересечение с другой точкой появления.',
        );
    });
  }
  const encounters = dungeon.encounters.map((e) =>
    e !== group
      ? e
      : { ...e, initialPositions: e.initialPositions!.map((p, i) => (i === slot ? { x, z } : p)) },
  );
  return {
    ...world,
    dungeon: { ...dungeon, encounters },
    entry: { patch, base: hashString(JSON.stringify(group.initialPositions)) },
    diff: `${dungeon.id} · ${encounter} · место ${slot + 1} · XZ (${from.x}, ${from.z}) → (${x}, ${z}). Только эта ревизия песочницы.`,
  };
}

// Store typed deltas only. A changed recipe or spawn table invalidates the entire replay.
export function openWorkshop(world: World, storage: PatchStorage): Workshop {
  const key = 'pob.frame.v1.' + world.dungeon.id + '.' + world.dungeon.dungeonRevisionHash;
  let raw = null;
  try {
    raw = storage.getItem(key);
    const stack: Entry[] = JSON.parse(raw ?? '[]');
    check(Array.isArray(stack) && stack.length <= 16);
    let current = { ...world, presentation: world.presentation ?? DEFAULT_PRESENTATION };
    for (const entry of stack) {
      const next = apply(current, entry.patch);
      check(next.entry.base === entry.base);
      current = { ...next, presentation: next.presentation ?? DEFAULT_PRESENTATION };
    }
    return { ...current, key, raw, stack, invalid: false };
  } catch {
    return { ...world, key, raw, stack: [], invalid: true };
  }
}

export function commitWorkshop(session: Workshop, storage: PatchStorage, entry?: Entry) {
  check(
    storage.getItem(session.key) === session.raw,
    'Правки изменились в другой вкладке. Перезапустите забег.',
  );
  const stack = entry ? [...session.stack, entry] : session.stack.slice(0, -1);
  check(!entry || (!session.invalid && stack.length <= 16), 'Сначала отмените предыдущую правку.');
  if (stack.length) storage.setItem(session.key, JSON.stringify(stack));
  else storage.removeItem(session.key);
}

export function selectedTargets(
  session: Workshop,
  renderer: GameRenderer,
  frame: FrameSnapshot,
  ids: string[],
  obstacles: string[] = [],
) {
  const selected = frame.entities.filter((e) => ids.includes(e.id));
  const characters = new Set(
    selected
      .filter((e) => ['mob', 'player', 'boss', 'summon'].includes(e.kind))
      .map((e) => renderer.characterIdFor(e)),
  );
  const style = session.presentation ?? DEFAULT_PRESENTATION;
  const weapons = selected.flatMap((e) => {
    const weapon = renderer.heldWeapon(e);
    return weapon ? [{ weapon, scale: style.weapons[weapon] ?? 1 }] : [];
  });
  const walls = obstacles
    .filter((id) => id.startsWith('fixed:'))
    .flatMap((id) => {
      const wall = session.dungeon.templateId + '/' + id.slice(6);
      const value = style.walls[wall];
      return value ? [{ wall, scale: value[0], merlon: value[1] }] : [];
    });
  const recipes = [...characters]
    .filter((id) => Object.hasOwn(session.recipes, id))
    .slice(0, 6)
    .map((character) => ({
      character,
      source: 'assets/characters/' + character + '.json',
      parts: recipe(session.recipes, character).parts.map((p) => {
        const boxes = p.shapes.filter((s) => s.kind === 'box');
        const limits = boxes.length
          ? [0, 1, 2].flatMap((i) => [
              Math.min(...boxes.map((s) => s.min[i]!)),
              Math.max(...boxes.map((s) => s.max[i]!)),
            ])
          : [];
        return [p.id, ...limits];
      }),
      clips: recipe(session.recipes, character).clips.map((c) => [
        c.id,
        c.duration,
        c.tracks.map((t) => t.part + ':' + t.keys.length).join(','),
      ]),
      palette: Object.fromEntries(
        recipe(session.recipes, character).palette.map((p) => [p.id, p.color]),
      ),
    }));
  const residents = selected
    .flatMap((e) => {
      if (e.kind !== 'mob' || e.hp <= 0 || e.locomotion !== 'idle') return [];
      const group = session.dungeon.encounters.find(
        (g) => g.encounterId === e.encounterId && g.mobId === e.archetypeId && !g.batches,
      );
      const slot = group?.initialPositions?.findIndex(
        (p) => Math.hypot(e.pose.position.x - p.x, e.pose.position.z - p.z) < 0.001,
      );
      if (!group || slot === undefined || slot < 0) return [];
      return [
        {
          id: e.id,
          encounter: group.encounterId,
          slot,
          zone: group.spawnZone,
          radius: e.radius,
          position: group.initialPositions![slot],
        },
      ];
    })
    .slice(0, 16);
  // Keep the target set identical to the metadata sent to the model.
  while (recipes.length > 1 && JSON.stringify(recipes).length > 11500) recipes.pop();
  return { recipes, residents, weapons, walls };
}

export function propose(
  session: Workshop,
  frame: FrameSnapshot,
  targets: {
    residents: ReturnType<typeof selectedTargets>['residents'];
    recipes: { character: string }[];
    weapons?: { weapon: string }[];
    walls?: { wall: string }[];
  },
  answer: string,
): Candidate {
  let data;
  try {
    data = JSON.parse(answer.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ''));
  } catch {
    throw new Error('Агент не вернул JSON. Уточните запрос.');
  }
  check(
    data && typeof data.reason === 'string' && data.reason.trim() && data.reason.length <= 1000,
  );
  const patch: Edit = data.patch;
  check(patch && typeof patch === 'object', data.reason);
  const resident =
    patch.kind === 'spawn'
      ? targets.residents.find((r) => r.encounter === patch.encounter && r.slot === patch.slot)
      : undefined;
  check(
    resident ||
      (patch.kind === 'wall' && targets.walls?.some((w) => w.wall === patch.wall)) ||
      (patch.kind === 'weapon' && targets.weapons?.some((w) => w.weapon === patch.weapon)) ||
      (patch.kind !== 'spawn' &&
        !isStyle(patch) &&
        targets.recipes.some((r) => r.character === patch.character) &&
        (patch.kind !== 'blade' || targets.weapons?.some((w) => w.weapon === 'greatsword'))),
    'Правка вне выделенной области.',
  );
  const next = apply(session, patch);
  const entities =
    resident && patch.kind === 'spawn'
      ? frame.entities.map((e) =>
          e.id === resident.id
            ? {
                ...e,
                pose: { ...e.pose, position: { ...e.pose.position, x: patch.x, z: patch.z } },
              }
            : e,
        )
      : frame.entities;
  return { ...next, reason: data.reason, frame: { ...frame, entities } };
}
