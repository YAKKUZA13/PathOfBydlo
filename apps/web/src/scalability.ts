import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { GameRenderer, PrefabMeshCache } from '@arpg/game-client';
import { CONTENT_CATALOG, CHARACTER_RECIPES, HOLLOW_VESTIBULE } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import {
  defaultBuildFor,
  hashData,
  resolveBuild,
  SIM_HZ,
  type CombatCommand,
  type CombatEvent,
  type CompiledDungeon,
  type EntitySnapshot,
  type FrameSnapshot,
  type Vec2,
} from '@arpg/game-domain';
import { Simulation, type SimulationSetup } from '@arpg/game-simulation';
import { buildVoxelMeshGreedy, type Voxel } from '@voxkera/voxel-babylon';
import { createLocalSimulation } from './local-simulation';
import type { SimulationFrame } from './simulation-worker';

const query = new URLSearchParams(location.search);
function choice<T extends string | number>(key: string, values: readonly T[], fallback: T): T {
  const raw = query.get(key);
  if (raw === null) return fallback;
  const chosen = values.find((value) => String(value) === raw);
  if (chosen === undefined) throw new RangeError(`Invalid ${key}: ${raw}`);
  return chosen;
}

const config = {
  enemies: choice('enemies', [25, 100, 300, 500, 1000, 5000], 25),
  props: choice('props', [1000, 5000, 10000, 50000], 1000),
  resolution: choice('resolution', [720, 1080, 1440, 2160], 720),
  animation: choice('animation', ['static', 'partial', 'full'], 'full'),
  visible: choice('visible', [5, 25, 50, 100], 100),
  terrain: choice('terrain', ['static', 'local', 'mass'], 'static'),
  effects: choice('effects', ['off', 'normal', 'heavy'], 'normal'),
  seconds: choice('seconds', [3, 10, 30, 300, 1800, 3600], 30),
  budgetHz: choice('budgetHz', [60, 120, 144, 240], 60),
  backend: choice('backend', ['babylon'], 'babylon'),
  rigs: choice('rigs', ['objects', 'packed'], 'packed'),
  clock: choice('clock', ['coupled', 'worker'], 'worker'),
  characterShadows: choice('characterShadows', ['on', 'off'], 'on'),
  durability: choice('durability', ['standard', 'stress'], 'standard'),
};
const seed = 1348;
const endurance = config.seconds >= 300 || config.durability === 'stress';
const warmupMs = 2000;
const bootAt = performance.now();
const output = document.querySelector('output')!;
const canvas = document.querySelector('canvas')!;
// Rendering package updates must not change the simulation's seeded workload.
const combatIdentity = hashData({ ...CONTENT_CATALOG, assetManifestHash: undefined, catalogHash: undefined });
const catalog = { ...CONTENT_CATALOG, catalogHash: combatIdentity };

function createArena(): CompiledDungeon {
  const crypt = compileDungeon(HOLLOW_VESTIBULE, catalog);
  const positions: Vec2[][] = crypt.encounters.map(() => []);
  const visible = Math.ceil((config.enemies * config.visible) / 100);
  const columns = Math.ceil(Math.sqrt(visible));
  for (let i = 0; i < config.enemies; i++) {
    const position =
      i < visible
        ? {
            x: -12 + (((i % columns) + 0.5) / columns - 0.5) * 12,
            z: ((Math.floor(i / columns) + 0.5) / columns - 0.5) * 12,
          }
        : { x: 70 + (i % 80) * 1.1, z: (Math.floor(i / 80) - 25) * 1.1 };
    positions[i % positions.length]!.push(position);
  }
  return {
    ...crypt,
    title: 'Hollow Vestibule · scalability',
    maxAliveMobs: config.enemies,
    bounds: { ...crypt.bounds, maxX: 165, minZ: -45, maxZ: 45 },
    exploration: {
      bossApproach: { x: 18, z: 0 },
      noticeDistance: 12,
      optionalSpawnZoneIds: [],
      floorSections: [{ kind: 'court', x: -4, z: 0, width: 48, depth: 24 }],
    },
    dungeonRevisionHash: hashData({ arena: crypt.dungeonRevisionHash, positions, ...(endurance ? { endurance } : {}) }),
    encounters: crypt.encounters.map((entry, i) => ({
      ...entry,
      count: positions[i]!.length,
      initialPositions: positions[i]!,
      damageMultiplier: 0.001,
      healthMultiplier: endurance ? entry.healthMultiplier * 1000 : entry.healthMultiplier,
    })),
  };
}

const dungeon = createArena();
const standardBuild = resolveBuild(catalog, defaultBuildFor(catalog, 'witch'));
const build = endurance
  ? { ...standardBuild, stats: { ...standardBuild.stats, maxHp: 1_000_000_000 } }
  : standardBuild;
const setup: SimulationSetup = {
  runId: 'scalability',
  seed,
  catalog,
  dungeon,
  rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
  commandTickLimit: Math.max(60 * 60 * 30, (config.seconds + 60) * SIM_HZ),
  build,
};
const simulation = config.clock === 'coupled' ? new Simulation(setup) : undefined;
const rendererOptions = {
  canvas,
  dungeon,
  catalog: CONTENT_CATALOG,
  characterRecipes: CHARACTER_RECIPES,
  basicSkillId: build.basicSkillId,
  diagnostics: true,
  characterBackend: config.rigs,
  characterShadows: config.characterShadows === 'on',
  animationRateHz:
    config.animation === 'full'
      ? undefined
      : (entity: Readonly<EntitySnapshot>) =>
          entity.kind === 'player'
            ? Infinity
            : config.animation === 'static'
              ? 0
              : Math.hypot(entity.pose.position.x + 18, entity.pose.position.z) < 8
                ? 30
                : 10,
};
const renderer = GameRenderer.create(rendererOptions);
renderer.engine.setHardwareScalingLevel(1);
renderer.engine.setSize(Math.round((config.resolution * 16) / 9), config.resolution, true);
const sceneCounters = new SceneInstrumentation(renderer.scene);
const props = new PrefabMeshCache();

// Real crypt prefab geometry, spatially grouped so off-camera props incur no draws.
for (const [group, count] of [
  ['near', Math.round((config.props * config.visible) / 100)],
  ['far', config.props - Math.round((config.props * config.visible) / 100)],
] as const) {
  if (!count) continue;
  const mesh = props.get(renderer.scene, CONTENT_CATALOG.prefabs['crypt-rubble']!);
  if (!mesh) throw new Error('Missing benchmark prop');
  // Babylon 7 stores per-instance vertex attributes on Geometry.
  mesh.makeGeometryUnique();
  const world = new Float32Array(count * 16);
  const grid = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    const x = (group === 'near' ? -13 : 82) + ((i % grid) / grid - 0.5) * 21;
    const z = ((Math.floor(i / grid) + 0.5) / grid - 0.5) * 21;
    Matrix.Translation(x, dungeon.floorY - 0.1, z).copyToArray(world, i * 16);
  }
  mesh.thinInstanceSetBuffer('matrix', world, 16, true);
  mesh.setEnabled(true);
}

const patches: Mesh[] = [];
const terrainPatchCount = config.terrain === 'local' ? 1 : config.terrain === 'mass' ? 16 : 0;
function editPatches(generation: number) {
  for (let patch = 0; patch < terrainPatchCount; patch++) {
    const voxels: Voxel[] = [];
    for (let z = 0; z < 12; z++)
      for (let x = 0; x < 12; x++) {
        const height = 1 + ((x * 7 + z * 13 + generation + patch) % 4);
        for (let y = 0; y < height; y++)
          voxels.push({ x, y, z, sx: 1, sy: 1, sz: 1, color: [0.24, 0.2, 0.18] });
      }
    const next = buildVoxelMeshGreedy(renderer.scene, voxels, { name: `terrain-patch-${patch}` });
    next.scaling.setAll(0.1);
    next.position.set(-19 + (patch % 8) * 1.55, dungeon.floorY, 4 + Math.floor(patch / 8) * 1.55);
    const previous = patches[patch];
    previous?.dispose(false, true);
    patches[patch] = next;
  }
}
editPatches(0);

function metrics(samples: number[]) {
  const sorted = samples.sort((a, b) => a - b);
  const percentile = (fraction: number) =>
    sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? null;
  return {
    samples: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
  };
}
const frames: number[] = [],
  cpu: number[] = [],
  gpu: number[] = [],
  simulations: number[] = [];
const snapshots: number[] = [],
  inputToPresent: number[] = [],
  terrain: number[] = [];
const heap: { time: number; used: number }[] = [];
let last = performance.now(),
  nextTick = last,
  startAt = Infinity;
let nextHud = last,
  nextHeap = last,
  nextEffectTick = 0,
  nextInput: number | null = null;
let nextTerrainTick = 30;
let observedInput = false,
  firstFrame: number | null = null,
  simulatedTicks = 0,
  skippedTicks = 0;
let submittedIndices = 0,
  drawCalls = 0,
  dropped = 0,
  peakEnemies = 0,
  commandDirection = 1;
const budgets = [60, 120, 144, 240].map((hz) => ({ hz, over: 0 }));
let workerFrame: SimulationFrame | undefined;
let lastPublishedTick = -1;
const workerLateness: number[] = [];
const renderPhases = { rigsMs: [] as number[], effectsMs: [] as number[], uploadMs: [] as number[], sceneMs: [] as number[] };
const worker = simulation ? undefined : createLocalSimulation(setup, frame => { workerFrame = frame; },
  error => { throw error; }, { basicSkill: build.basicSkillId });
if (worker) {
  workerFrame = await worker.initial;
  worker.setPaused(false);
}
function handleInput(event: KeyboardEvent) {
  if (!event.isTrusted || event.repeat || event.code !== 'Space') return;
  nextInput = event.timeStamp;
  observedInput = false;
  commandDirection *= -1;
  const command: CombatCommand = {
    kind: 'move',
    actorId: 'player',
    tick: worker?.currentTick ?? simulation!.currentTick,
    dir: { x: 0, z: commandDirection },
  };
  if (worker) worker.enqueue([command]);
  else simulation!.enqueue(command);
}
window.addEventListener('keydown', handleInput);

const state: { ready: boolean; result: unknown; checkpoint?: unknown } = { ready: false, result: null };
Object.assign(window, { pathOfBydloScalability: state });
let previousPlayerZ: number | undefined;
let outcome: FrameSnapshot['outcome'] = null;
function present(frame: { snapshot: FrameSnapshot; events: readonly CombatEvent[] }, tick: number, measuring: boolean) {
    outcome = frame.snapshot.outcome;
    const syncAt = performance.now();
    renderer.pushSnapshot(frame.snapshot);
    if (measuring) snapshots.push(performance.now() - syncAt);
    renderer.applyEvents(
      config.effects === 'off'
        ? frame.events.filter(
            (event) => event.kind === 'EntityDied' || event.kind === 'ObjectDestroyed',
          )
        : frame.events,
    );
    if (config.effects === 'heavy' && tick >= nextEffectTick) {
      nextEffectTick = tick + 10;
      const targets = frame.snapshot.entities
        .filter((entity) => entity.kind === 'mob')
        .slice(0, 24);
      renderer.applyEvents(
        targets.map((target) => ({
          kind: 'DamageDealt',
          tick,
          sourceId: 'player',
          targetId: target.id,
          actionInstanceId: 'benchmark-vfx',
          amount: 1,
          toShield: 0,
          toHp: 1,
          critical: true,
          damageTypes: ['fire'],
        })),
      );
    }
    while (terrainPatchCount && tick >= nextTerrainTick) {
      const editAt = performance.now();
      editPatches(nextTerrainTick / 30);
      nextTerrainTick += 30;
      if (measuring) terrain.push(performance.now() - editAt);
    }
    peakEnemies = Math.max(
      peakEnemies,
      frame.snapshot.entities.filter((entity) => entity.kind === 'mob' && entity.hp > 0).length,
    );
    const playerZ = frame.snapshot.entities.find((entity) => entity.kind === 'player')?.pose
      .position.z;
    if (
      nextInput !== null &&
      previousPlayerZ !== undefined &&
      playerZ !== undefined &&
      Math.sign(playerZ - previousPlayerZ) === commandDirection
    )
      observedInput = true;
    previousPlayerZ = playerZ;
}
renderer.engine.runRenderLoop(() => {
  const now = performance.now();
  const measuring = now >= startAt;
  if (simulation) {
    let steps = 0;
    while (now >= nextTick && steps < 4) {
      const tick = simulation.currentTick;
      if (tick % 120 === 0 && nextInput === null) {
        simulation.enqueue({ kind: 'move', tick, actorId: 'player', dir: { x: 0, z: tick % 240 === 0 ? .22 : -.22 } });
        simulation.enqueue({ kind: 'action-start', tick, actorId: 'player', actionId: build.basicSkillId });
      }
      const stepAt = performance.now();
      const frame = simulation.step({ checksum: false });
      if (measuring) {
        simulations.push(performance.now() - stepAt);
        simulatedTicks++;
      }
      present(frame, tick, measuring);
      steps++;
      nextTick += 1000 / SIM_HZ;
    }
    if (now >= nextTick) {
      if (measuring) skippedTicks += Math.floor(((now - nextTick) * SIM_HZ) / 1000) + 1;
      nextTick = now + 1000 / SIM_HZ;
    }
  } else {
    if (workerFrame) {
      if (workerFrame.snapshot.tick !== lastPublishedTick || workerFrame.events.length) {
        present(workerFrame, workerFrame.snapshot.tick, measuring);
        lastPublishedTick = workerFrame.snapshot.tick;
      }
      if (measuring) {
        workerLateness.push(workerFrame.latenessMs);
        for (const step of workerFrame.steps) {
          const at = step.at - performance.timeOrigin;
          if (at < startAt || at >= startAt + config.seconds * 1000) continue;
          simulations.push(step.ms);
          simulatedTicks++;
        }
      }
      workerFrame = undefined;
    }
    worker?.pull();
  }
  renderer.render();
  if (firstFrame === null && sceneCounters.drawCallsCounter.current > 0) {
    firstFrame = performance.now();
    startAt = firstFrame + warmupMs;
    nextTick = firstFrame;
  }
  const stats = renderer.stats();
  if (measuring) {
    const delta = now - last;
    frames.push(delta);
    for (const budget of budgets) if (delta > 1000 / budget.hz + 0.5) budget.over++;
    dropped += Math.max(0, Math.round((delta * config.budgetHz) / 1000) - 1);
    if (stats.renderCpuMs !== null) cpu.push(stats.renderCpuMs);
    if (stats.gpuFrameMs !== null) gpu.push(stats.gpuFrameMs);
    if (stats.renderPhases) {
      for (const key of Object.keys(renderPhases) as (keyof typeof renderPhases)[]) {
        renderPhases[key].push(stats.renderPhases[key]);
      }
    }
    drawCalls = Math.max(drawCalls, sceneCounters.drawCallsCounter.current);
    submittedIndices = Math.max(submittedIndices, renderer.scene.getActiveIndices());
    if (observedInput && nextInput !== null) {
      inputToPresent.push(performance.now() - nextInput);
      nextInput = null;
    }
    if (now >= nextHeap) {
      nextHeap = now + 1000;
      const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      if (memory) heap.push({ time: now - startAt, used: memory.usedJSHeapSize });
    }
  }
  last = now;
  if (now >= nextHud) {
    nextHud = now + 250;
    output.value = `${stats.rigs} rigs · ${stats.fps.toFixed(1)} FPS · CPU ${stats.renderCpuMs?.toFixed(1)} ms · GPU ${stats.gpuFrameMs?.toFixed(1) ?? 'unavailable'} ms`;
    state.ready = measuring;
    if (measuring && endurance) {
      state.checkpoint = { elapsedMs: now - startAt, simulatedTicks, skippedTicks, frames: frames.length,
        heap: heap.at(-1), stats };
    }
  }
  if (now < startAt + config.seconds * 1000 && !(outcome && endurance)) return;
  renderer.engine.stopRenderLoop();
  const hardware = renderer.engine.getGlInfo();
  const size = [renderer.engine.getRenderWidth(), renderer.engine.getRenderHeight()];
  const elapsedMs = now - startAt;
  const simulationTick = worker?.currentTick ?? simulation!.currentTick;
  const peakFrameStats = { drawCalls, estimatedTriangles: submittedIndices / 3 };
  window.removeEventListener('keydown', handleInput);
  sceneCounters.dispose();
  props.dispose();
  renderer.dispose();
  simulation?.dispose();
  worker?.dispose();
  state.result = {
    config,
    seed,
    hardware,
    size,
    elapsedMs,
    navToFirstFrameMs: firstFrame,
    arenaToFirstFrameMs: firstFrame! - bootAt,
    dungeonHash: dungeon.dungeonRevisionHash,
    simulatedTicks,
    simulationTick,
    skippedTicks,
    outcome,
    enduranceDurability: endurance,
    workerLateness: metrics(workerLateness),
    renderPhases: Object.fromEntries(Object.entries(renderPhases).map(([name, values]) => [name, metrics(values)])),
    peakEnemies,
    frame: metrics(frames),
    cpu: metrics(cpu),
    gpu: metrics(gpu),
    simulation: metrics(simulations),
    snapshotSync: metrics(snapshots),
    inputToRenderSubmission: metrics(inputToPresent),
    terrain: metrics(terrain),
    heap,
    budgets,
    estimatedMissedRefreshes: dropped,
    scene: peakFrameStats,
    last: stats,
    cleanup: {
      meshes: renderer.scene.meshes.length,
      materials: renderer.scene.materials.length,
      liveInstances: renderer.stats().characterLiveInstances,
    },
  };
  output.value += ' · finished';
});
