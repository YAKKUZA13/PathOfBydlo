import {
  hashString,
  type CompiledDungeon,
  type ContentCatalog,
  type FrameSnapshot,
} from '@arpg/game-domain';
import type { GameRenderer } from '@arpg/game-client';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { compileCharacterAsset } from '@voxkera/voxel-core';

type PatchStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Recipes = Readonly<Record<string, unknown>>;
type World = { dungeon: CompiledDungeon; recipes: Recipes; catalog: ContentCatalog };
type Edit =
  | { kind: 'color'; character: string; material: string; rgb: [number, number, number] }
  | { kind: 'spawn'; encounter: string; slot: number; x: number; z: number };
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

function check(condition: unknown, message = 'Недопустимая правка.'): asserts condition {
  if (!condition) throw new Error(message);
}

function recipe(recipes: Recipes, id: string) {
  check(typeof id === 'string' && Object.hasOwn(recipes, id));
  return recipes[id] as CharacterRecipeV1;
}

function apply(world: World, patch: Edit) {
  const { dungeon, recipes, catalog } = world;
  check(patch && typeof patch === 'object');
  const fields = Object.keys(patch).sort().join(',');
  if (patch.kind === 'color') {
    const { character, material, rgb } = patch;
    check(
      fields === 'character,kind,material,rgb' &&
        Array.isArray(rgb) &&
        rgb.length === 3 &&
        rgb.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      'Нужны три канала RGB от 0 до 1.',
    );
    const original = recipe(recipes, character);
    const source = structuredClone(original);
    const item = source.palette.find((p) => p.id === material);
    check(item, 'Материал отсутствует в рецепте.');
    const previous = item.color;
    check(JSON.stringify(previous) !== JSON.stringify(rgb), 'Цвет уже задан.');
    item.color = [...rgb];
    const result = compileCharacterAsset(source);
    if (!result.ok) throw new Error(result.errors[0]?.message ?? 'Ошибка компиляции');
    const { voxels, parts } = result.asset.metrics;
    return {
      ...world,
      recipes: { ...recipes, [character]: source },
      entry: { patch, base: hashString(JSON.stringify(original)) },
      diff: `assets/characters/${character}.json · ${material} · [${previous}] → [${rgb}] · ${parts} частей, ${voxels} вокселей. Все экземпляры модели.`,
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
    let current = world;
    for (const entry of stack) {
      const next = apply(current, entry.patch);
      check(next.entry.base === entry.base);
      current = next;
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
) {
  const selected = frame.entities.filter((e) => ids.includes(e.id));
  const characters = new Set(
    selected
      .filter((e) => ['mob', 'player', 'boss', 'summon'].includes(e.kind))
      .map((e) => renderer.characterIdFor(e)),
  );
  const recipes = [...characters]
    .filter((id) => Object.hasOwn(session.recipes, id))
    .slice(0, 6)
    .map((character) => ({
      character,
      source: 'assets/characters/' + character + '.json',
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
  return { recipes, residents };
}

export function propose(
  session: Workshop,
  frame: FrameSnapshot,
  targets: ReturnType<typeof selectedTargets>,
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
      (patch.kind === 'color' && targets.recipes.some((r) => r.character === patch.character)),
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
