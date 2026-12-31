import { useLayoutEffect, useRef, useState } from 'react';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { GameRenderer } from '@arpg/game-client';
import type { CompiledDungeon, FrameSnapshot } from '@arpg/game-domain';
import { regionReview, type Rect } from '../../../vendor/voxkera/studio-review/region-review';
import './frame-review.css';

type Props = {
  renderer: GameRenderer;
  dungeon: CompiledDungeon;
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
  const objects = dungeon.obstacles.filter((o) => intersects(o.x, o.z, o.width, o.depth, o.height));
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

export default function FrameReview({ renderer, dungeon, review }: Props) {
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
    setTick(frame.tick);
    canvas.focus();
    const selection = regionReview(canvas, {
      describe: (rect) => describe(renderer, dungeon, frame, rect),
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
  }, [renderer, dungeon, review]);
  return (
    <div className="frame-review">
      <canvas ref={image} tabIndex={-1} aria-label="Выделить область игрового кадра" />
      <div className="frame-instructions">
        <span>
          Тик {tick} · Выделите область мышью. Агент получит фрагмент и данные сцены после отправки.
        </span>
        <button onClick={() => review(false)}>К паузе</button>
      </div>
    </div>
  );
}
