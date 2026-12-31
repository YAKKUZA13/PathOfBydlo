// Pure operations shared by the dev client and the local source writer.
import type { CharacterRecipeV1, CharacterShape } from '@voxkera/engine-recipe';
import { compileCharacterAsset } from '@voxkera/voxel-core';
import type { Presentation } from '@arpg/game-client';

type V = [number, number, number];
export type RecipeEdit =
  | { kind: 'color'; character: string; material: string; rgb: V }
  | { kind: 'box'; character: string; part: string; material: string; min: V; max: V }
  | { kind: 'resize'; character: string; part: string; scale: V }
  | { kind: 'blade'; character: string; scale: V }
  | { kind: 'key'; character: string; clip: string; part: string; index: number; delta: V };
export type StyleEdit =
  | { kind: 'weapon'; weapon: string; scale: number }
  | { kind: 'wall'; wall: string; scale: number; merlon: number };
export type AssetEdit = RecipeEdit | StyleEdit;

export function check(condition: unknown, message = 'Недопустимая правка.'): asserts condition {
  if (!condition) throw new Error(message);
}
function fields(value: object, list: string) {
  check(Object.keys(value).sort().join(',') === list, 'Неверные поля правки.');
}
const within = (n: number, a: number, b: number) => Number.isFinite(n) && n >= a && n <= b;
function vector(value: V, a: number, b: number) {
  check(
    Array.isArray(value) && value.length === 3 && value.every((n) => within(n, a, b)),
    `Ожидаются три числа от ${a} до ${b}.`,
  );
}
const axes = [0, 1, 2] as const;
export function isStyle(patch: AssetEdit): patch is StyleEdit {
  return patch.kind === 'wall' || patch.kind === 'weapon';
}
export function sourcePath(patch: AssetEdit) {
  if (isStyle(patch)) return 'assets/presentation.json';
  check(typeof patch.character === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(patch.character));
  return 'assets/characters/' + patch.character + '.json';
}
export function editStyle(original: Presentation, p: StyleEdit) {
  const source = structuredClone(original);
  let diff: string;
  if (p.kind === 'weapon') {
    fields(p, 'kind,scale,weapon');
    check(
      typeof p.weapon === 'string' &&
        Object.hasOwn(source.weapons, p.weapon) &&
        within(p.scale, 0.65, 1.5),
    );
    diff = `${p.weapon} · масштаб ${source.weapons[p.weapon]} → ${p.scale}. Все носители оружия.`;
    source.weapons[p.weapon] = p.scale;
  } else {
    fields(p, 'kind,merlon,scale,wall');
    check(p.kind === 'wall' && typeof p.wall === 'string' && Object.hasOwn(source.walls, p.wall));
    check(
      within(p.scale, 0.6, 1.5) && within(p.merlon, 0, 0.8),
      'Высота стены от 0,6 до 1,5, зубцов от 0 до 0,8.',
    );
    diff = `${p.wall} · масштаб и высота зубцов [${source.walls[p.wall]}] → [${p.scale}, ${p.merlon}]. Коллизии сохраняются.`;
    source.walls[p.wall] = [p.scale, p.merlon];
  }
  check(JSON.stringify(source) !== JSON.stringify(original), 'Размеры уже заданы.');
  return { source, diff };
}

function scaleShape(s: CharacterShape, pivot: V, scale: V) {
  for (const i of axes) {
    const move = (n: number) => pivot[i] + Math.round((n - pivot[i]) * scale[i]);
    if (s.kind === 'box') {
      s.min[i] = move(s.min[i]);
      s.max[i] = move(s.max[i]);
    } else {
      s.center[i] = move(s.center[i]);
      s.radii[i] = Math.max(1, Math.round(s.radii[i] * scale[i]));
    }
  }
}
export function editRecipe(original: CharacterRecipeV1, p: RecipeEdit) {
  check(
    original.kind === 'character' && original.id === p.character,
    'Модель не соответствует исходнику.',
  );
  const source = structuredClone(original);
  const part = (id: string) => {
    const found = source.parts.find((v) => v.id === id);
    check(found, 'Часть отсутствует в рецепте.');
    return found;
  };
  let diff: string;
  switch (p.kind) {
    case 'color': {
      fields(p, 'character,kind,material,rgb');
      vector(p.rgb, 0, 1);
      const item = source.palette.find((v) => v.id === p.material);
      check(item, 'Материал отсутствует в рецепте.');
      diff = `${p.material} · [${item.color}] → [${p.rgb}]`;
      item.color = [...p.rgb];
      break;
    }
    case 'box': {
      fields(p, 'character,kind,material,max,min,part');
      vector(p.min, -512, 512);
      vector(p.max, -512, 512);
      check(
        axes.every(
          (i) =>
            Number.isInteger(p.min[i]) &&
            Number.isInteger(p.max[i]) &&
            p.max[i] >= p.min[i] &&
            p.max[i] - p.min[i] < 32,
        ),
      );
      const target = part(p.part);
      // One face must meet an existing box. Diagonal contact alone leaves a floating detail.
      check(
        target.shapes.some(
          (s) =>
            s.kind === 'box' &&
            axes.reduce<number>(
              (n, i) => n + Math.max(0, s.min[i] - p.max[i], p.min[i] - s.max[i]),
              0,
            ) <= 1,
        ),
        'Деталь должна касаться выбранной части.',
      );
      check(
        source.palette.some((v) => v.id === p.material),
        'Неизвестный материал.',
      );
      target.shapes.push({ kind: 'box', min: p.min, max: p.max, color: p.material });
      diff = `${p.part} · добавить ${p.material} [${p.min}]…[${p.max}]`;
      break;
    }
    case 'blade':
    case 'resize': {
      fields(p, p.kind === 'blade' ? 'character,kind,scale' : 'character,kind,part,scale');
      vector(p.scale, 0.65, 1.5);
      const root = part(p.kind === 'blade' ? 'greatsword' : p.part);
      const pieces =
        p.kind === 'blade' ? [root, ...source.parts.filter((v) => v.parent === root.id)] : [root];
      for (const piece of pieces)
        for (const shape of piece.shapes) scaleShape(shape, root.pivot, p.scale);
      diff = `${pieces.map((v) => v.id).join(', ')} · масштаб XYZ [${p.scale}] вокруг [${root.pivot}]`;
      break;
    }
    case 'key': {
      fields(p, 'character,clip,delta,index,kind,part');
      check(Number.isInteger(p.index));
      vector(p.delta, -0.8, 0.8);
      const clip = source.clips.find((c) => c.id === p.clip);
      const track = clip?.tracks.find((t) => t.part === p.part);
      const key = track?.keys[p.index];
      check(clip && track && key, 'Нет такой дорожки или ключа.');
      const first = track.keys[0]!,
        last = track.keys.at(-1)!;
      const changed =
        clip.loop &&
        first.time === 0 &&
        last.time === clip.duration &&
        (key === first || key === last)
          ? new Set([first, last])
          : [key];
      for (const k of changed) for (const i of axes) k.rotation[i] += p.delta[i];
      diff = `${p.clip} · ${p.part} · ${key.time} с · поворот XYZ + [${p.delta}] рад`;
      break;
    }
    default:
      throw new Error('Неизвестная операция.');
  }
  check(JSON.stringify(source) !== JSON.stringify(original), 'Правка не меняет рецепт.');
  const result = compileCharacterAsset(source);
  if (!result.ok) throw new Error(result.errors[0]?.message ?? 'Ошибка компиляции');
  const { voxels, parts } = result.asset.metrics;
  return { source, diff: `${diff} · ${parts} частей, ${voxels} вокселей. Все экземпляры модели.` };
}
