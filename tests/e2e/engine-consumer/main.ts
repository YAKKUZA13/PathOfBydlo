import { Scene } from '@babylonjs/core/scene.js';
import { EngineStore } from '@babylonjs/core/Engines/engineStore.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Ray } from '@babylonjs/core/Culling/ray.js';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, type CombatCommand } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { GameRenderer, CharacterLibrary } from '@arpg/game-client';
import { Simulation } from '@arpg/game-simulation';
import { CHARACTER_RECIPES } from '../../../apps/web/src/content';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const status = document.querySelector<HTMLElement>('#status')!;
const dungeon = compileDungeon(CRYPT_OF_ASHES, CONTENT_CATALOG);
const build = resolveBuild(CONTENT_CATALOG, defaultBuildFor(CONTENT_CATALOG, 'witch'));
let renderer: GameRenderer | undefined, sim: Simulation | undefined;
let pendingTicks = 0,
  steppedTicks = 0,
  frames = 0;
const engineBaseline = EngineStore.Instances.length;
const frameTimes: number[] = [];

function counts(scene: Scene) {
  return {
    meshes: scene.meshes.length,
    geometries: scene.geometries.length,
    materials: scene.materials.length,
    multiMaterials: scene.multiMaterials.length,
    transformNodes: scene.transformNodes.length,
    textures: scene.textures.length,
    lights: scene.lights.length,
    cameras: scene.cameras.length,
  };
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function playerNode() {
  const node = renderer!.scene.getTransformNodeByName('witch:instance');
  check(node, 'Actual renderer player root missing');
  return node;
}
function diagnostics() {
  const snapshot = sim!.getSnapshot(),
    player = snapshot.entities.find((e) => e.id === 'player')!;
  const root = playerNode();
  const rotations = Object.fromEntries(
    root
      .getDescendants()
      .filter((node) => ['upperArmL', 'upperArmR', 'head', 'thighL', 'thighR'].includes(node.name))
      .map((node) => [
        node.name,
        (
          node as import('@babylonjs/core/Meshes/transformNode.js').TransformNode
        ).rotation.asArray(),
      ]),
  );
  return {
    tick: sim!.currentTick,
    steppedTicks,
    frames,
    player: {
      x: player.pose.position.x,
      z: player.pose.position.z,
      action: player.action?.instanceId,
      locomotion: player.locomotion,
    },
    rootY: root.position.y,
    floorY: dungeon.floorY,
    rotations,
    actors: snapshot.entities.filter((e) => ['player', 'mob', 'boss', 'summon'].includes(e.kind))
      .length,
    prefabs: renderer!.scene.meshes.filter(
      (mesh) => mesh.name.startsWith('prefab:') && mesh.isEnabled(),
    ).length,
    counts: counts(renderer!.scene),
    stats: renderer!.stats(),
    engines: EngineStore.Instances.length,
  };
}
function dispatch(
  command:
    | Omit<Extract<CombatCommand, { kind: 'move' }>, 'tick' | 'actorId'>
    | Omit<Extract<CombatCommand, { kind: 'action-start' }>, 'tick' | 'actorId'>,
) {
  check(sim, 'Simulation missing');
  sim.enqueue({ ...command, tick: sim.currentTick, actorId: 'player' });
}
function start() {
  check(!renderer, 'Dispose the previous renderer first');
  sim = new Simulation({
    runId: 'engine-browser-smoke',
    seed: 42,
    catalog: CONTENT_CATALOG,
    dungeon,
    build,
    rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
  });
  // Deliberately exceeds this dungeon's authored alive cap for a bounded render
  // stress fixture. Every actor is a real simulation entity, not a mesh clone.
  for (let i = 0; i < 8; i++) sim.debug.spawnMobsNow('wave-1');
  renderer = GameRenderer.create({
    canvas,
    catalog: CONTENT_CATALOG,
    dungeon,
    characterRecipes: CHARACTER_RECIPES,
    characterBounds: new URLSearchParams(location.search).get('bounds') === 'affine' ? 'affine' : undefined,
    quality: 'low',
  });
  renderer.setViewHeight(22);
  renderer.pushSnapshot(sim.getSnapshot());
  pendingTicks = 0;
  steppedTicks = 0;
  frames = 0;
  const active = renderer;
  active.engine.runRenderLoop(() => {
    const before = performance.now();
    if (pendingTicks && sim) {
      const result = sim.step();
      active.pushSnapshot(result.snapshot);
      active.applyEvents(result.events);
      pendingTicks--;
      steppedTicks++;
    }
    active.render();
    frames++;
    frameTimes.push(performance.now() - before);
    if (frameTimes.length > 500) frameTimes.shift();
    status.textContent = JSON.stringify(diagnostics(), null, 2);
  });
  return diagnostics();
}
function dispose() {
  check(renderer, 'Renderer missing');
  const active = renderer;
  active.engine.stopRenderLoop();
  sim!.dispose();
  active.dispose();
  const result = {
    disposed: active.scene.isDisposed,
    counts: counts(active.scene),
    stats: active.stats(),
    engines: EngineStore.Instances.length,
    engineBaseline,
  };
  renderer = undefined;
  sim = undefined;
  return result;
}
function verifyPackedActor() {
  check(renderer && sim, 'Game renderer or simulation missing');
  const original = sim.getSnapshot();
  const actor = original.entities.find(entity => entity.kind === 'mob');
  check(actor, 'Expected a mob with the jaw socket');
  const { x, z } = actor.pose.position;
  renderer.pushSnapshot({ ...original, entities: [actor] });
  renderer.render(true);
  check(renderer.stats().packedRigs === 1, 'Default renderer must select the packed mob');
  const prop = new TransformNode('packed-jaw-prop', renderer.scene);
  renderer.attachCharacter(actor.id, 'jaw', prop);
  renderer.render(true);
  check(prop.parent && prop.getAbsolutePosition().y > dungeon.floorY, 'Packed jaw attachment did not follow its socket');
  const picked = renderer.pickCharacter(new Ray(new Vector3(x, dungeon.floorY + 8, z), Vector3.Down(), 9));
  check(picked === actor.id, 'Packed thin-instance picking did not return the simulation actor');
  renderer.pushSnapshot({ ...original, entities: [] });
  renderer.render(true);
  check(prop.isDisposed(), 'Removing the actor leaked its socket attachment');
  check(renderer.stats().packedRigs === 0, 'Removing the actor left an active packed slot');
  renderer.pushSnapshot(original);
  renderer.render(true);
  return { picked, removed: true };
}
function verifyPublicCharacterContracts() {
  check(renderer, 'Renderer missing');
  const scene = new Scene(renderer.engine),
    library = new CharacterLibrary(scene);
  const baseline = counts(scene);
  try {
    const template = library.load('witch', CHARACTER_RECIPES.witch),
      a = template.instantiate(),
      b = template.instantiate();
    a.root.position.set(3, dungeon.floorY, 4);
    a.root.computeWorldMatrix(true);
    const ground = Vector3.TransformCoordinates(
      Vector3.FromArray(a.metadata.ground),
      a.root.getWorldMatrix(),
    );
    check(
      Math.abs(ground.y - dungeon.floorY) < 1e-6,
      'Public ground metadata did not place feet at floor',
    );
    check(Math.abs(a.metadata.size[1] - template.height) < 1e-6, 'Target height mismatch');
    const meshesA = a.root.getChildMeshes() as Mesh[],
      meshesB = b.root.getChildMeshes() as Mesh[];
    const shared = meshesB[0]!.material as MultiMaterial;
    const sharedTint = (shared.subMaterials[0] as StandardMaterial).diffuseColor.asArray();
    check(meshesA[0]!.material === shared, 'Character materials should initially share');
    a.setMaterialOverrides({ all: { tint: [1, 0.25, 0.25] } });
    check(meshesA[0]!.material !== shared, 'Hit tint must own isolated materials');
    check(
      JSON.stringify((shared.subMaterials[0] as StandardMaterial).diffuseColor.asArray()) ===
        JSON.stringify(sharedTint),
      'Hit tint leaked to another actor',
    );
    check(meshesA[0]!.geometry === meshesB[0]!.geometry, 'Hit tint duplicated geometry');
    a.clearMaterialOverrides();
    check(meshesA[0]!.material === shared, 'Clearing hit tint did not restore sharing');
    const metadata = {
      size: [...a.metadata.size],
      ground: [...a.metadata.ground],
      unitsPerVoxel: a.metadata.unitsPerVoxel,
    };
    a.dispose();
    b.dispose();
    library.dispose();
    check(
      JSON.stringify(counts(scene)) === JSON.stringify(baseline),
      'Public character material/geometry lifetime did not return to baseline',
    );
    return { metadata, groundY: ground.y, isolatedTint: true, sharedGeometry: true, clean: true };
  } finally {
    library.dispose();
    scene.dispose();
  }
}
function pixels() {
  const sample = document.createElement('canvas');
  sample.width = 96;
  sample.height = 64;
  const context = sample.getContext('2d')!;
  context.drawImage(canvas, 0, 0, sample.width, sample.height);
  const data = context.getImageData(0, 0, sample.width, sample.height).data;
  const colors = new Set<string>();
  for (let i = 0; i < data.length; i += 4)
    colors.add(`${data[i]! >> 3}:${data[i + 1]! >> 3}:${data[i + 2]! >> 3}`);
  return {
    width: canvas.width,
    height: canvas.height,
    sampledColors: colors.size,
    nonblank: colors.size > 12,
  };
}
document.querySelector('#move')!.addEventListener('click', () => {
  dispatch({ kind: 'move', dir: { x: 1, z: 0 } });
  pendingTicks += 20;
});
document.querySelector('#cast')!.addEventListener('click', () => {
  dispatch({ kind: 'move', dir: { x: 1, z: 0 } });
  dispatch({ kind: 'action-start', actionId: 'witch.basic_void_bolt' });
  pendingTicks += 12;
});
document.querySelector('#stop')!.addEventListener('click', () => {
  dispatch({ kind: 'move', dir: { x: 0, z: 0 } });
  pendingTicks += 1;
});
function verifyForms() {
  check(renderer && sim, 'Renderer missing');
  const original = sim.getSnapshot(),
    baseline = counts(renderer.scene),
    samples = [];
  for (let cycle = 0; cycle < 20; cycle++) {
    for (const form of ['bear', 'wolf'] as const) {
      renderer.pushSnapshot({
        ...original,
        entities: original.entities.map((e) => (e.id === 'player' ? { ...e, form } : e)),
      });
      renderer.render(true);
      check(
        renderer.scene.getTransformNodeByName(`druid-${form}:instance`),
        `${form} model missing`,
      );
      check(
        renderer.stats().characterLiveInstances === 25,
        'Form replacement retained an extra live character',
      );
      if (cycle === 0) samples.push({ form, counts: counts(renderer.scene) });
    }
  }
  renderer.pushSnapshot(original);
  renderer.render(true);
  check(
    JSON.stringify(counts(renderer.scene)) === JSON.stringify(baseline),
    'Form switching leaked scene nodes or materials',
  );
  return { switches: 40, samples, restored: true };
}
const hooks = {
  start,
  dispose,
  diagnostics,
  verifyPackedActor,
  verifyPublicCharacterContracts,
  verifyForms,
  pixels,
  frameTimes: () => [...frameTimes],
  queueTicks: (count: number) => {
    check(Number.isInteger(count) && count > 0 && count <= 120, 'Invalid tick request');
    pendingTicks += count;
  },
};
(window as unknown as { __engineSmoke: typeof hooks }).__engineSmoke = hooks;
start();
