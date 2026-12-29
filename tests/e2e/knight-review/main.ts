import { EngineStore } from '@babylonjs/core/Engines/engineStore.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { GameRenderer } from '@arpg/game-client';
import { CHARACTER_RECIPES, CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { type DungeonDefinitionV1, defaultBuildFor, resolveBuild, SIM_HZ } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, spawnMobEntity } from '@arpg/game-simulation';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export async function captureKnight(recipe: CharacterRecipeV1, level?: DungeonDefinitionV1) {
  const canvas = document.querySelector('canvas')!;
  const baseline = EngineStore.Instances.length;
  const catalog = CONTENT_CATALOG;
  const dungeon = compileDungeon(level ?? CRYPT_OF_ASHES, catalog);
  const seed = level?.environment.seed ?? 42;
  const sim = new Simulation({
    runId: 'knight-review',
    seed,
    catalog,
    dungeon,
    build: resolveBuild(catalog, defaultBuildFor(catalog, 'knight')),
    rulesetVersion: catalog.combatRulesetVersion,
  });
  const renderer = GameRenderer.create({
    canvas,
    catalog,
    dungeon,
    quality: 'low',
    characterRecipes: { ...CHARACTER_RECIPES, knight: recipe },
  });
  const { scene, engine } = renderer;
  const images: Record<string, string> = {};
  const frames: {
    name: string;
    tick: number;
    hp: number;
    position: { x: number; z: number };
    locomotion: string;
    action?: string;
    tip: number[];
    reach: number;
    tinted: boolean;
  }[] = [];
  const damage = [];
  const motion = { walkPoseDelta: 0, swingDistance: 0, hurtPoseDelta: 0 };
  try {
    // Pin both interpolation endpoints to the same simulation tick. Software
    // rasterization time must not advance a pose or change its contact frame.
    engine.getDeltaTime = () => 1000 / SIM_HZ;
    renderer.pushSnapshot(sim.getSnapshot());
    renderer.render();
    await scene.whenReadyAsync();
    renderer.setViewHeight(8);
    for (let i = 0; i < 5; i++) renderer.render();
    const root = scene.getTransformNodeByName('knight:instance');
    check(root && root.position.y === dungeon.floorY, 'Missing or ungrounded knight');
    const nodes = new Map(root.getChildTransformNodes().map((node) => [node.name, node]));
    const body = root.getChildMeshes().find((mesh) => mesh.material);
    check(body && body.isEnabled(), 'Missing visible knight geometry');
    const shared = body.material;
    const socket = (id: string) =>
      nodes
        .get('socket:' + id)!
        .computeWorldMatrix(true)
        .getTranslation();
    const pose = () =>
      recipe.parts.flatMap(({ id }) => {
        const node = nodes.get(id)!;
        return [...node.rotation.asArray(), ...node.position.asArray()];
      });
    const poseDelta = (from: number[]) =>
      Math.max(...pose().map((value, i) => Math.abs(value - from[i]!)));
    async function save(name: string) {
      await scene.whenReadyAsync();
      renderer.render(true);
      const snapshot = sim.getSnapshot();
      const player = snapshot.entities.find((e) => e.id === 'player')!;
      const tip = socket('blade-tip'),
        grip = socket('grip');
      const reach = Vector3.Distance(tip, grip);
      check(
        Number.isFinite(reach) && scene.getActiveMeshes().contains(body!),
        'Knight outside active scene',
      );
      frames.push({
        name,
        tick: snapshot.tick,
        hp: player.hp,
        position: player.pose.position,
        locomotion: player.locomotion,
        action: player.action?.actionId,
        tip: tip.asArray(),
        reach,
        tinted: body!.material !== shared,
      });
      images[name] = canvas.toDataURL('image/png');
      return { player, tip, reach };
    }

    const idle = await save('idle');
    sim.enqueue({ kind: 'move', tick: 0, actorId: 'player', dir: { x: 1, z: 0 } });
    let walkPose: number[] = [];
    let beforeHit: number[] = [];
    let windup: Vector3 | undefined;
    let hurtTick: number | undefined;
    let target: string | undefined;
    while (sim.currentTick < 100) {
      const tick = sim.currentTick;
      if (tick === 12) {
        const player = sim.debug.player();
        target = spawnMobEntity(
          sim.debug.world(),
          'ash-stalker',
          'knight-review',
          player.x + 1.85,
          player.z,
        ).id;
        sim.enqueue({ kind: 'move', tick, actorId: 'player', dir: { x: 0, z: 0 } });
        sim.enqueue({
          kind: 'aim',
          tick,
          actorId: 'player',
          target: { kind: 'direction', value: { x: 1, z: 0 } },
        });
        sim.enqueue({ kind: 'action-start', tick, actorId: 'player', actionId: 'basic' });
      }
      const { snapshot, events } = sim.step();
      renderer.pushSnapshot(snapshot);
      renderer.pushSnapshot(snapshot);
      renderer.applyEvents(events);
      renderer.render();
      if (tick === 12) {
        check(renderer.stats().rigs === 2, 'Missing combat target rig');
        await scene.whenReadyAsync();
      }
      if (tick === 7) walkPose = pose();
      if (tick === 11) {
        const { player } = await save('walk');
        check(
          player.locomotion === 'walk' &&
            player.pose.position.x > idle.player.pose.position.x + 0.3,
          'Player failed to walk',
        );
        motion.walkPoseDelta = poseDelta(walkPose);
        check(motion.walkPoseDelta > 0.01, 'Walk pose is frozen');
      }
      const player = snapshot.entities.find((e) => e.id === 'player')!;
      if (player.action && tick === player.action.activeStartTick - 5)
        windup = (await save('windup')).tip;
      for (const event of events) {
        if (event.kind !== 'DamageDealt' || event.toHp <= 0) continue;
        if (event.sourceId === 'player' && event.targetId === target) {
          check(
            player.action?.actionId === 'knight.basic_cut' &&
              player.action.activeStartTick === tick,
            'Wrong cut contact tick',
          );
          const { tip, reach } = await save('strike');
          check(windup, 'Missing cut windup');
          motion.swingDistance = Vector3.Distance(windup, tip);
          check(
            motion.swingDistance > 0.3 && reach > 1.5,
            'No visible sword swing or insufficient blade reach',
          );
          check(tip.x - player.pose.position.x > 1.7, 'Blade failed to reach forward at contact');
          damage.push(event);
        }
        if (event.sourceId === target && event.targetId === 'player') {
          damage.push(event);
          hurtTick = tick;
        }
      }
      if (hurtTick === undefined) beforeHit = pose();
      if (hurtTick !== undefined && tick === hurtTick + 3) {
        motion.hurtPoseDelta = poseDelta(beforeHit);
        check(motion.hurtPoseDelta > 0.01, 'Hit pose is frozen');
        check(
          player.hp < idle.player.hp && body.material !== shared,
          'Missing hit reaction or tint',
        );
        await save('hurt');
      }
      if (hurtTick !== undefined && tick === hurtTick + 16) {
        check(body.material === shared, 'Hit material did not return to shared surface');
        await save('recovered');
        break;
      }
    }
    check(images.strike && images.hurt && images.recovered, 'Combat sequence incomplete');
  } finally {
    sim.dispose();
    renderer.dispose();
  }
  const remaining = {
    liveInstances: renderer.stats().characterLiveInstances,
    engines: EngineStore.Instances.length - baseline,
    meshes: scene.meshes.length,
    geometries: scene.geometries.length,
    nodes: scene.transformNodes.length,
    materials: scene.materials.length + scene.multiMaterials.length,
    textures: scene.textures.length,
    cameras: scene.cameras.length,
    lights: scene.lights.length,
  };
  check(
    scene.isDisposed && Object.values(remaining).every((count) => count === 0),
    'Leaked scene resources ' + JSON.stringify(remaining),
  );
  return {
    images,
    frames,
    motion,
    damage,
    remaining,
    dungeonId: dungeon.id,
    dungeonRevisionHash: dungeon.dungeonRevisionHash,
    seed,
  };
}

declare global {
  interface Window {
    captureKnight: typeof captureKnight;
  }
}
window.captureKnight = captureKnight;
