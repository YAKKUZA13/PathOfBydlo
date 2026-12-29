import { Engine } from '@babylonjs/core/Engines/engine.js';
import { EngineStore } from '@babylonjs/core/Engines/engineStore.js';
import { Scene } from '@babylonjs/core/scene.js';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { sampleCharacterClip } from '@voxkera/voxel-core';
import { CharacterLibrary, GameRenderer } from '@arpg/game-client';
import { CHARACTER_RECIPES, CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, SIM_HZ } from '@arpg/game-domain';
import { generateDungeon } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';
import { combatClip } from '../../../packages/game-client/src/presentation/combat-visuals';

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const canvas = document.querySelector('canvas')!;
const png = () => canvas.toDataURL('image/png').split(',')[1]!;
const role = 'frost-warden';

// Sample actual transformed mesh vertices, not axis-aligned box corners.
// A minimum below zero measures floor penetration, not a missing contact test.
async function studio(recipe: CharacterRecipeV1, images: Record<string, string>) {
  canvas.width = 640;
  canvas.height = 640;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.37, 0.395, 0.435, 1);
  const camera = new ArcRotateCamera(
    'review',
    Math.PI / 2,
    Math.PI / 2,
    12,
    new Vector3(0, 1.5, 0),
    scene,
  );
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  const key = new DirectionalLight('key', new Vector3(-0.5, -1, -0.85), scene);
  key.intensity = 0.78;
  const fill = new HemisphericLight('fill', Vector3.Up(), scene);
  fill.intensity = 0.65;
  const library = new CharacterLibrary(scene);
  const handle = library.load(role, recipe);
  const rig = handle.instantiate();
  try {
    const [width, height, depth] = handle.template.metadata.size;
    const half = Math.max(Math.hypot(width!, depth!), height!) * 0.555;
    camera.orthoLeft = camera.orthoBottom = -half;
    camera.orthoRight = camera.orthoTop = half;
    const meshes = rig.root
      .getChildMeshes()
      .map((mesh) => ({ mesh, v: mesh.getVerticesData('position')! }));
    check(meshes.length, 'Empty boss');
    function floor() {
      let low = Infinity;
      for (const { mesh, v } of meshes) {
        const m = mesh.computeWorldMatrix(true).m;
        for (let i = 0; i < v.length; i += 3)
          low = Math.min(low, v[i]! * m[1]! + v[i + 1]! * m[5]! + v[i + 2]! * m[9]! + m[13]!);
      }
      check(Number.isFinite(low), 'Invalid mesh position');
      return Number(((low / height!) * 100).toFixed(3));
    }
    const restFloor = floor();
    scene.render();
    await scene.whenReadyAsync();
    for (const [name, alpha, beta] of [
      ['front', Math.PI / 2, Math.PI / 2],
      ['quarter', Math.PI * 0.32, 1.29],
      ['side', 0, Math.PI / 2],
      ['back', -Math.PI / 2, Math.PI / 2],
    ] as const) {
      camera.alpha = alpha;
      camera.beta = beta;
      scene.render();
      images[name] = png();
    }
    camera.alpha = Math.PI * 0.38;
    camera.beta = 1.36;
    const motion: Record<
      string,
      { minFloorPct: number; maxFloorPct: number; changedParts: number }
    > = {};
    for (const clip of recipe.clips) {
      const lows: number[] = [];
      const moving = new Set<string>();
      const start = sampleCharacterClip(clip, 0);
      for (let i = 0; i <= 12; i++) {
        const pose = sampleCharacterClip(clip, (clip.duration * i) / 12);
        for (const [j, p] of pose.entries()) {
          if (
            p.rotation.some((v, k) => Math.abs(v - start[j]!.rotation[k]!) > 0.005) ||
            p.translation.some((v, k) => Math.abs(v - start[j]!.translation[k]!) > 0.05)
          )
            moving.add(p.part);
        }
        rig.resetPose();
        rig.applyPose(pose);
        lows.push(floor());
        if (i === 6 || (i === 3 && clip.id === 'walk')) {
          scene.render();
          images['clip-' + clip.id + (i === 3 ? '-step' : '')] = png();
        }
      }
      motion[clip.id] = {
        minFloorPct: Math.min(...lows),
        maxFloorPct: Math.max(...lows),
        changedParts: moving.size,
      };
    }
    return { size: handle.template.metadata.size, restFloor, motion };
  } finally {
    rig.dispose();
    library.dispose();
    scene.dispose();
    engine.dispose();
  }
}

async function arena(recipe: CharacterRecipeV1, images: Record<string, string>) {
  canvas.width = 960;
  canvas.height = 720;
  const result = generateDungeon(
    {
      seed: 42,
      theme: 'glacier',
      title: 'Ледяной дозор',
      packSize: 3,
      encounterCount: 3,
      maxBudget: 80,
    },
    catalog,
  );
  check(result.ok, 'Dungeon rejected');
  const dungeon = result.compiled;
  check(dungeon.boss.archetypeId === role, 'Unexpected boss slot');
  const sim = new Simulation({
    runId: 'boss-review',
    seed: 42,
    catalog,
    dungeon,
    build: resolveBuild(catalog, defaultBuildFor(catalog, 'knight')),
    rulesetVersion: catalog.combatRulesetVersion,
  });
  sim.debug.spawnBossNow();
  const boss = sim.debug.entity('boss')!;
  sim.debug.teleportPlayer(boss.x + 0.4, boss.z - 2);
  const renderer = GameRenderer.create({
    canvas,
    catalog,
    dungeon,
    quality: 'low',
    characterRecipes: { ...CHARACTER_RECIPES, [role]: recipe },
  });
  const { scene, engine } = renderer;
  const damage = [];
  const poses: Record<string, number[]> = {};
  let clip: string | undefined;
  try {
    engine.getDeltaTime = () => 1000 / SIM_HZ;
    renderer.setViewHeight(10);
    renderer.camera.target.set(boss.x + 0.4, dungeon.floorY, boss.z - 2);
    renderer.pushSnapshot(sim.getSnapshot());
    renderer.render();
    await scene.whenReadyAsync();
    const root = scene.getTransformNodeByName(recipe.id + ':instance');
    check(root, 'Missing candidate in combat scene');
    const bones = root.getChildTransformNodes();
    const shots = new Map([
      [4, 'arena'],
      [20, 'hit'],
      [83, 'windup'],
      [96, 'impact'],
      [118, 'recovery'],
    ]);
    for (let tick = 0; tick <= 118; tick++) {
      if (tick === 6) {
        sim.enqueue({
          kind: 'aim',
          tick,
          actorId: 'player',
          target: { kind: 'direction', value: { x: -1 / Math.sqrt(26), z: 5 / Math.sqrt(26) } },
        });
        sim.enqueue({ kind: 'action-start', tick, actorId: 'player', actionId: 'basic' });
      }
      const { snapshot, events } = sim.step();
      // Pin both interpolation endpoints to this tick for reproducible captures.
      renderer.pushSnapshot(snapshot);
      renderer.pushSnapshot(snapshot);
      renderer.applyEvents(events);
      for (const e of events) if (e.kind === 'DamageDealt') damage.push(e);
      const name = shots.get(tick);
      if (tick % 4 === 0 || name) renderer.render();
      if (!name) continue;
      await scene.whenReadyAsync();
      renderer.render(true);
      check(
        root.getChildMeshes().some((mesh) => scene.getActiveMeshes().contains(mesh)),
        'Invisible candidate',
      );
      images[name] = png();
      poses[name] = bones.flatMap((b) => [...b.rotation.asArray(), ...b.position.asArray()]);
      const entity = snapshot.entities.find((e) => e.kind === 'boss')!;
      if (name === 'impact' && entity.action) {
        const id = entity.action.actionId;
        clip = combatClip(entity, role, catalog.skills[id], id);
      }
    }
  } finally {
    sim.dispose();
    renderer.dispose();
  }
  const remaining = {
    instances: renderer.stats().characterLiveInstances,
    meshes: scene.meshes.length,
    materials: scene.materials.length,
    nodes: scene.transformNodes.length,
  };
  check(scene.isDisposed && Object.values(remaining).every((n) => n === 0), 'Scene leaked');
  check(
    damage.some((e) => e.sourceId === 'player' && e.targetId === 'boss') &&
      damage.some((e) => e.sourceId === 'boss' && e.targetId === 'player'),
    'Missing hits',
  );
  check(clip && recipe.clips.some((c) => c.id === clip), 'Missing combat clip');
  const poseDelta = Math.max(...poses.impact!.map((v, i) => Math.abs(v - poses.windup![i]!)));
  check(poseDelta > 0.001, 'Frozen combat pose');
  return {
    role,
    seed: 42,
    revision: dungeon.dungeonRevisionHash,
    clip,
    poseDelta,
    damage,
    remaining,
  };
}

export async function reviewBoss(recipe: CharacterRecipeV1) {
  const baseline = EngineStore.Instances.length;
  const images: Record<string, string> = {};
  const preview = await studio(recipe, images);
  const combat = await arena(recipe, images);
  check(EngineStore.Instances.length === baseline, 'Engine leaked');
  return { images, preview, combat };
}
declare global {
  interface Window {
    reviewBoss: typeof reviewBoss;
  }
}
window.reviewBoss = reviewBoss;
