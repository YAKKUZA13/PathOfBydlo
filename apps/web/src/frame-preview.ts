import { GameRenderer } from '@arpg/game-client';
import type { FrameSnapshot } from '@arpg/game-domain';
import type { Workshop, Candidate } from './frame-changes';

// Render both sides independently with the same tick and view. Reusing the live
// renderer here would change its animation state and instance pools.
export async function compareFrames(
  live: GameRenderer,
  original: Workshop,
  frame: FrameSnapshot,
  next: Candidate,
  signal: AbortSignal,
) {
  async function capture(world: Workshop | Candidate, snapshot: FrameSnapshot) {
    signal.throwIfAborted();
    const canvas = document.createElement('canvas');
    const source = live.options.canvas;
    const camera = live.camera;
    canvas.width = source.width;
    canvas.height = source.height;
    const ids = new Set(snapshot.entities.map((e) => live.characterIdFor(e)));
    const characterRecipes = Object.fromEntries(
      Object.entries(world.recipes).filter(([id]) => ids.has(id)),
    );
    const copy = GameRenderer.create({
      ...live.options,
      canvas,
      dungeon: world.dungeon,
      characterRecipes,
      assetPreparation: undefined,
      diagnostics: false,
      onEvent: undefined,
    });
    try {
      copy.engine.setSize(source.width, source.height);
      copy.pushSnapshot(snapshot);
      copy.setViewHeight((camera.orthoTop ?? 9) - (camera.orthoBottom ?? -9));
      copy.camera.target.copyFrom(camera.target);
      copy.camera.alpha = camera.alpha;
      copy.camera.beta = camera.beta;
      copy.camera.radius = camera.radius;
      copy.render(true);
      // Release the extra WebGL context even when shaders stall or the panel closes.
      await new Promise<void>((resolve, reject) => {
        const abort = () => finish(new Error('Preview interrupted'));
        const timeout = setTimeout(abort, 30000);
        function finish(error?: Error) {
          clearTimeout(timeout);
          signal.removeEventListener('abort', abort);
          if (error) reject(error);
          else resolve();
        }
        signal.addEventListener('abort', abort, { once: true });
        copy.scene.whenReadyAsync().then(() => finish(), finish);
      });
      signal.throwIfAborted();
      copy.render(true);
      if (
        copy.stats().rigs !==
        snapshot.entities.filter((e) => ['mob', 'boss', 'player', 'summon'].includes(e.kind)).length
      )
        throw new Error('Не удалось собрать все модели кадра.');
      const image = document.createElement('canvas');
      image.width = source.width;
      image.height = source.height;
      image.getContext('2d')!.drawImage(canvas, 0, 0);
      return image;
    } finally {
      copy.dispose();
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
  const before = await capture(original, frame);
  const after = await capture(next, next.frame);
  return { before, after };
}
