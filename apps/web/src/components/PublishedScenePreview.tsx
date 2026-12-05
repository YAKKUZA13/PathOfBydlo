import { useEffect, useRef, useState } from 'react';
import { GameRenderer } from '@arpg/game-client';
import { compileDungeon } from '@arpg/game-dungeon';
import { api } from '../api';
import { CATALOG } from '../content';

/** One rendered frame of the published scene. Release WebGL as soon as the image exists. */
export function PublishedScenePreview({
  id,
  revision,
  title,
}: {
  id: string;
  revision: number;
  title: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!attempt) return;
    let active = true;
    let renderer: GameRenderer | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const release = () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      renderer?.dispose();
      renderer = undefined;
    };
    const fail = () => {
      release();
      if (active) setFailed(true);
    };
    void (async () => {
      const { definition, catalogHash } = await api.dungeon(id, revision);
      const catalog =
        catalogHash && catalogHash !== CATALOG.catalogHash
          ? await api.catalog(catalogHash)
          : CATALOG;
      if (!active || !canvas.current) return;
      const target = canvas.current;
      const dungeon = compileDungeon(definition, catalog);
      const instance = GameRenderer.create({
        canvas: target,
        dungeon,
        catalog,
        characterRecipes: {},
        quality: 'low',
      });
      renderer = instance;
      instance.camera.target.x =
        dungeon.spawn.x + Math.min(7, (dungeon.bounds.maxX - dungeon.spawn.x) * 0.4);
      instance.setViewHeight(17);
      timeout = setTimeout(fail, 7000);
      // The first pass creates shader effects. Wait until they are all ready, then keep the real frame.
      const draw = () => {
        try {
          instance.render(true);
          if (!instance.scene.isReady()) {
            frame = requestAnimationFrame(draw);
            return;
          }
          instance.render(true);
          const image = target.toDataURL('image/webp', 0.88);
          if (image === 'data:,') {
            fail();
            return;
          }
          release();
          if (active) setPreview(image);
        } catch {
          fail();
        }
      };
      frame = requestAnimationFrame(draw);
    })().catch(fail);
    return () => {
      active = false;
      release();
    };
  }, [attempt, id, revision]);

  if (preview) return <img src={preview} alt={`Игровая сцена · ${title}`} />;
  if (attempt > 0 && !failed)
    return (
      <>
        <canvas ref={canvas} aria-hidden="true" />
        <span className="location-preview-status" role="status">
          Готовим сцену…
        </span>
      </>
    );
  return (
    <div className="location-preview-status">
      {failed && <span role="alert">Сцена недоступна</span>}
      <button
        onClick={() => {
          setFailed(false);
          setAttempt((value) => value + 1);
        }}
      >
        {failed ? 'Повторить просмотр' : 'Показать игровую сцену'}
      </button>
    </div>
  );
}
