import { useLayoutEffect, useRef, useState } from 'react';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { GameRenderer } from '@arpg/game-client';
import type { CompiledDungeon, FrameSnapshot } from '@arpg/game-domain';
import { regionReview, type Rect } from '../../../vendor/voxkera/studio-review/region-review';
import {
  commitWorkshop,
  propose,
  selectedTargets,
  type Candidate,
  type Workshop,
} from './frame-changes';
import { SourceControls } from './frame-source-controls';
import { isStyle } from './asset-edits';
import { compareFrames } from './frame-preview';
import './frame-review.css';

type Props = {
  renderer: GameRenderer;
  session: Workshop;
  restart: () => void;
  review: (active: boolean) => void;
};

const round = (n: number) => Math.round(n * 1000) / 1000;

function describe(
  renderer: GameRenderer,
  dungeon: CompiledDungeon,
  frame: FrameSnapshot,
  rect: Rect,
) {
  const b = renderer.engine.getRenderingCanvas()!.getBoundingClientRect();
  const { x, y, width, height } = rect;
  const camera = renderer.camera;
  const viewport = camera.viewport.toGlobal(b.width, b.height);
  const transform = renderer.scene.getTransformMatrix();
  const footprintXZ = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([i, j]) => {
    const point = renderer.projectToGround(b.left + x + i! * width, b.top + y + j! * height);
    return point && [round(point.x), round(point.z)];
  });
  // Orthographic projection turns a box into the sum of three screen vectors.
  // Test all separating axes so the empty corners of its bounding rectangle
  // cannot select a long wall behind the actual target.
  const project = (a: number, b: number, c: number) =>
    Vector3.Project(new Vector3(a, b, c), Matrix.IdentityReadOnly, transform, viewport);
  const origin = project(0, 0, 0);
  const axes = [project(1, 0, 0), project(0, 0, 1), project(0, 1, 0)].map((v) =>
    v.subtract(origin),
  );
  const normals = [[1, 0], [0, 1], ...axes.map((v) => [-v.y, v.x])] as [number, number][];
  function intersects(cx: number, cz: number, w: number, d: number, h: number) {
    const center = project(cx, renderer.ground(cx, cz) + h / 2, cz);
    const sizes = [w, d, h];
    return normals.every(([nx, ny]) => {
      const distance = Math.abs((center.x - x - width / 2) * nx + (center.y - y - height / 2) * ny);
      const span = axes.reduce((sum, v, i) => sum + Math.abs(v.x * nx + v.y * ny) * sizes[i]!, 0);
      return 2 * distance <= span + Math.abs(nx) * width + Math.abs(ny) * height;
    });
  }
  const objects = dungeon.obstacles.filter((o) => {
    const dims = o.id.startsWith('fixed:')
      ? renderer.options.presentation?.walls[dungeon.templateId + '/' + o.id.slice(6)]
      : undefined;
    return intersects(o.x, o.z, o.width, o.depth, o.height * (dims?.[0] ?? 1) + (dims?.[1] ?? 0));
  });
  const destructibles = new Set(objects.map((o) => 'destructible_' + o.placementId));
  const actors = frame.entities.filter((e) => {
    if (e.kind === 'destructible') return destructibles.has(e.id);
    const { x, z } = e.pose.position;
    const size = 2 * Math.max(e.zone?.radius ?? e.projectile?.radius ?? e.radius, 0.15);
    return intersects(x, z, size, size, e.zone ? 0.1 : e.kind === 'boss' ? 4 : 2.35);
  });
  const entities = actors.slice(0, 48).map((e) => ({
    id: e.id,
    kind: e.kind,
    archetypeId: e.archetypeId,
    x: round(e.pose.position.x),
    z: round(e.pose.position.z),
    hp: e.hp,
    maxHp: e.maxHp,
    locomotion: e.locomotion,
    action: e.action?.actionId,
    danger: e.zone?.danger,
  }));
  const obstacles = objects
    .slice(0, 40)
    .map(
      ({
        id,
        prefabId,
        shape,
        x,
        z,
        width,
        depth,
        height,
        blocksNav,
        blocksProjectiles,
        blocksLineOfSight,
      }) => ({
        id,
        prefabId,
        shape,
        x,
        z,
        width,
        depth,
        height,
        blocksNav,
        blocksProjectiles,
        blocksLineOfSight,
      }),
    );
  return {
    label: `Тик ${frame.tick} · Объекты в области · ${actors.length + objects.length}`,
    context: {
      game: 'PathOfBydlo',
      dungeonId: dungeon.id,
      dungeonRevisionHash: frame.dungeonRevisionHash,
      floor: renderer.floorName,
      tick: frame.tick,
      footprintXZ,
      camera: {
        position: camera.position.asArray().map(round),
        target: camera.target.asArray().map(round),
      },
      selection:
        'Projected approximate bounds, possibly occluded. Obstacles are static map definitions.',
      entities,
      obstacles,
      omitted: {
        entities: actors.length - entities.length,
        obstacles: objects.length - obstacles.length,
      },
    },
  };
}

export default function FrameReview({ renderer, session, review, restart }: Props) {
  const { dungeon } = session;
  const [candidate, setCandidate] = useState<Candidate>();
  const [pair, setPair] = useState<Awaited<ReturnType<typeof compareFrames>>>();
  const [poseIndex, setPoseIndex] = useState(0);
  const [after, setAfter] = useState(true);
  const [error, setError] = useState('');
  const original = useRef<HTMLCanvasElement | null>(null);
  const image = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);
  useLayoutEffect(() => {
    const canvas = image.current!;
    const source = renderer.engine.getRenderingCanvas();
    const frame = renderer.displayedSnapshot;
    if (!source || !frame) {
      review(false);
      return;
    }
    // Freeze the presented pose at alpha=1, even when the previous frame was interpolated.
    renderer.render(true);
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d')!.drawImage(source, 0, 0);
    const frozen = document.createElement('canvas');
    frozen.width = canvas.width;
    frozen.height = canvas.height;
    frozen.getContext('2d')!.drawImage(canvas, 0, 0);
    original.current = frozen;
    setTick(frame.tick);
    canvas.focus();
    const selection = regionReview(canvas, {
      describe: (rect) => {
        const info = describe(renderer, dungeon, frame, rect);
        const targets = selectedTargets(
          session,
          renderer,
          frame,
          info.context.entities.map((e) => e.id),
          info.context.obstacles.map((o) => o.id),
        );
        if (
          session.invalid ||
          !(
            targets.recipes.length ||
            targets.residents.length ||
            targets.walls.length ||
            targets.weapons.length
          )
        )
          return info;
        return {
          ...info,
          proposal: {
            targets,
            preview: (answer: string) => {
              setCandidate(propose(session, frame, targets, answer));
              setError('');
              setAfter(true);
            },
          },
        };
      },
    });
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        review(false);
      }
    };
    document.addEventListener('keydown', escape, true);
    const { width, height } = source.getBoundingClientRect();
    const resize = new ResizeObserver(() => {
      const b = source.getBoundingClientRect();
      if (b.width !== width || b.height !== height) review(false);
    });
    resize.observe(source);
    return () => {
      document.removeEventListener('keydown', escape, true);
      resize.disconnect();
      selection.dispose();
      canvas.width = canvas.height = 0;
    };
  }, [renderer, dungeon, review, session]);
  useLayoutEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setCandidate(undefined);
      }
    };
    window.addEventListener('keydown', escape, true);
    compareFrames(renderer, session, renderer.displayedSnapshot!, candidate, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setPoseIndex(result.before.findIndex((item) => item.focus));
          setPair(result);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError('Не удалось пересобрать кадр. Изменения не применены.');
      });
    return () => {
      controller.abort();
      window.removeEventListener('keydown', escape, true);
      setPair(undefined);
      setError('');
    };
  }, [candidate, session, renderer]);
  useLayoutEffect(() => {
    const canvas = image.current!;
    const src = pair ? (after ? pair.after : pair.before)[poseIndex]?.image : original.current;
    if (src) canvas.getContext('2d')!.drawImage(src, 0, 0, canvas.width, canvas.height);
  }, [pair, after, poseIndex]);
  function save(edit?: Candidate) {
    try {
      commitWorkshop(session, localStorage, edit?.entry);
      review(false);
      restart();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить правку.');
    }
  }
  function download(edit: Candidate) {
    const patch = edit.entry.patch;
    const link = document.createElement('a');
    const color = patch.kind !== 'spawn' && !isStyle(patch);
    const data = color
      ? edit.recipes[patch.character]
      : { dungeonId: dungeon.id, revision: dungeon.dungeonRevisionHash, ...edit.entry };
    link.download = color ? patch.character + '.json' : patch.kind + '-patch.json';
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }),
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <div className="frame-review" data-comparing={candidate ? true : undefined}>
      <canvas ref={image} tabIndex={-1} aria-label="Выделить область игрового кадра" />
      {candidate ? (
        <div className="frame-comparison">
          <section>
            <strong>
              {pair ? (after ? 'После' : 'До') : 'Пересборка кадра…'} · тик {tick}
            </strong>
            {pair && candidate.entry.patch.kind === 'key' && (
              <label>
                Поза клипа {candidate.entry.patch.clip}{' '}
                <select
                  aria-label="Поза клипа"
                  value={poseIndex}
                  onChange={(event) => setPoseIndex(Number(event.target.value))}
                >
                  {pair.before.map(({ time, focus }, index) => (
                    <option key={index} value={index}>
                      {time?.toFixed(3)} с{focus ? ' · ключ' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span>{candidate.reason}</span>
            <small>{candidate.diff}</small>
            <small>«Применить» меняет только песочницу в этом браузере.</small>
            {error && <span role="alert">{error}</span>}
          </section>
          <div>
            <button disabled={!pair} onClick={() => setAfter(!after)}>
              {after ? 'Показать до' : 'Показать после'}
            </button>
            <button disabled={!pair} onClick={() => download(candidate)}>
              {candidate.entry.patch.kind !== 'spawn' && !isStyle(candidate.entry.patch)
                ? 'Скачать V1'
                : 'Скачать патч'}
            </button>
            <button disabled={!pair} onClick={() => save(candidate)}>
              Применить и перезапустить
            </button>
            {pair && <SourceControls edit={candidate} report={setError} />}
            <button onClick={() => setCandidate(undefined)}>Отклонить</button>
          </div>
        </div>
      ) : (
        <div className="frame-instructions">
          <span>
            Тик {tick} · Выделите область мышью. Агент получит фрагмент и данные сцены после
            отправки. {session.stack.length > 0 && `Локальных правок · ${session.stack.length}`}
          </span>
          {error && <span role="alert">{error}</span>}
          {session.invalid && <span>Сохранённые правки устарели и не применены.</span>}
          {(session.stack.length > 0 || session.invalid) && (
            <button onClick={() => save()}>
              {session.invalid ? 'Сбросить правки' : 'Откатить и перезапустить'}
            </button>
          )}
          <SourceControls report={setError} />
          <button onClick={() => review(false)}>К паузе</button>
        </div>
      )}
    </div>
  );
}
