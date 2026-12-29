import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { sampleCharacterClip } from '@voxkera/voxel-core';
import { CharacterLibrary } from '../../../packages/game-client/src/presentation/characters';

// Offline comparison viewer. Each actor rotates around its own grounded root.
export function viewer(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.37, 0.395, 0.435, 1);
  const cam = new ArcRotateCamera(
    'gallery',
    Math.PI / 2,
    Math.PI / 2,
    40,
    new Vector3(0, 1.5, 0),
    scene,
  );
  cam.mode = Camera.ORTHOGRAPHIC_CAMERA;
  new DirectionalLight('key', new Vector3(-0.5, -1, -0.85), scene).intensity = 0.78;
  new HemisphericLight('fill', Vector3.Up(), scene).intensity = 0.65;
  const lib = new CharacterLibrary(scene);
  const add = (recipe: CharacterRecipeV1) => {
    const handle = lib.load('frost-warden', recipe);
    const actor = handle.instantiate();
    return { actor, recipe, handle };
  };
  let group: ReturnType<typeof add>[] = [];
  let turn = 0,
    tilt = 0,
    zoom = 1,
    run = true,
    phase = 0,
    clip = 'idle',
    visible = true;
  function frame() {
    const [span, h] = [group.length * 2.7, 2.7];
    cam.orthoTop = h / zoom;
    cam.orthoBottom = -h / zoom;
    cam.orthoLeft = -span / zoom;
    cam.orthoRight = span / zoom;
    cam.beta = Math.PI / 2 - tilt;
    group.forEach(({ actor, recipe }, i) => {
      actor.root.position.x = (((group.length - 1) / 2 - i) * 5.4) / zoom;
      actor.root.rotation.y = turn;
      const c = recipe.clips.find((c) => c.id === clip);
      actor.resetPose();
      if (c) actor.applyPose(sampleCharacterClip(c, c.duration * phase));
    });
    scene.render();
  }
  let last = performance.now();
  engine.runRenderLoop(() => {
    const now = performance.now(),
      dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!visible || document.hidden || !group.length) return;
    if (run) phase = (phase + dt / 1.8) % 1;
    frame();
  });
  let lastX = 0,
    lastY = 0;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    lastX = e.clientX;
    lastY = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    turn -= (e.clientX - lastX) * 0.015;
    tilt = Math.max(-1.2, Math.min(1.2, tilt + (e.clientY - lastY) * 0.009));
    lastX = e.clientX;
    lastY = e.clientY;
  };
  return {
    load(list: CharacterRecipeV1[]) {
      group.forEach(({ actor, handle }) => {
        actor.dispose();
        handle.dispose();
      });
      group = list.map(add);
      const w = Math.min(2048, Math.max(600, Math.floor(canvas.clientWidth * devicePixelRatio)));
      engine.setSize(w, Math.floor(w / list.length));
      phase = 0;
      frame();
    },
    setClip(id: string) {
      clip = id;
      phase = 0;
    },
    play(flag: boolean) {
      run = flag;
    },
    seek(value: number) {
      phase = value;
    },
    reset() {
      turn = tilt = 0;
      zoom = 1;
    },
    zoom(value: number) {
      zoom = value;
    },
    show(flag: boolean) {
      visible = flag;
    },
    dispose() {
      group.forEach(({ actor }) => actor.dispose());
      lib.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
