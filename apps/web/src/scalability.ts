import { terrainProbe } from './gr8-terrain';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { DEFAULT_PAVING_RESIDENCY, GameRenderer, PrefabMeshCache } from '@arpg/game-client';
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
import { createFixedInputProbes, fixedInputTargetTick } from './fixed-input-probes';
import { createLocalSimulation } from './local-simulation';
import type { SimulationFrame } from './simulation-worker';
import { auditGeometryOwners, dropGeometryAuditOwners, proofGeometry, recoverGeometry } from './stage-iv-geometry-audit';
import { inspectPaving } from './stage-iv-paving-probe';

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
  gr8: choice('gr8', ['stock', 'cpu', 'gpu', 'verify'], 'stock'),
  terrain: choice('terrain', ['static', 'local', 'mass'], 'static'),
  effects: choice('effects', ['off', 'normal', 'heavy'], 'normal'),
  seconds: choice('seconds', [3, 10, 30, 300, 1800, 3600], 30),
  budgetHz: choice('budgetHz', [60, 120, 144, 240], 60),
  backend: choice('backend', ['babylon'], 'babylon'),
  rigs: choice('rigs', ['objects', 'packed'], 'packed'),
  clock: choice('clock', ['coupled', 'worker'], 'worker'),
  snapshotTransport: choice('snapshotTransport', ['clone', 'transfer', 'shared'], 'clone'),
  snapshotDecode: choice('snapshotDecode', ['fresh', 'share-unchanged'], 'fresh'),
  characterShadows: choice('characterShadows', ['on', 'off'], 'on'),
  durability: choice('durability', ['standard', 'stress'], 'standard'),
  bounds: choice('bounds', ['corners', 'affine'], 'corners'),
  boundsProfile: choice('boundsProfile', ['off', 'on'], 'off'),
  animationPose: choice('animationPose', ['owned', 'borrowed'], 'owned'),
  shaderDefines: choice('shaderDefines', ['stock', 'reuse'], 'stock'),
  stageIvAudit: choice('stageIvAudit', ['off', 'on'], 'off'),
  architectureGeometry: choice('architectureGeometry', ['numbers', 'typed'], 'numbers'),
  geometryAudit: choice('geometryAudit', ['off', 'on'], 'off'),
  pavingResidency: choice('pavingResidency', ['eager', 'paged'], 'eager'),
  pavingProbe: choice('pavingProbe', ['off', 'on'], 'off'),
  pavingCopies: choice('pavingCopies', [1, 10], 1),
  pavingPageCap: choice('pavingPageCap', [1, DEFAULT_PAVING_RESIDENCY.maxPages], DEFAULT_PAVING_RESIDENCY.maxPages),
};
if (config.pavingProbe === 'off' && (config.pavingCopies !== 1 || config.pavingPageCap !== DEFAULT_PAVING_RESIDENCY.maxPages)) {
  throw new RangeError('Pavement scale and quota stress require the explicit paving probe');
}
const fixedInputCount = Number(query.get('fixedInputCount') ?? 0);
if (!Number.isSafeInteger(fixedInputCount) || fixedInputCount < 0 || fixedInputCount > 130 ||
    (fixedInputCount > 0 && (config.clock !== 'worker' || config.stageIvAudit !== 'on' ||
      fixedInputTargetTick(fixedInputCount) >= config.seconds * SIM_HZ))) {
  throw new RangeError('Fixed-tick input probes require a measured Worker case and enough ticks');
}
const fixedInputs = fixedInputCount > 0 ? createFixedInputProbes(fixedInputCount) : undefined;
const epochMs = () => performance.timeOrigin + performance.now();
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
  characterBounds: config.bounds,
  measureCharacterBounds: config.boundsProfile === 'on',
  reuseAnimationPose: config.animationPose === 'borrowed',
  reuseShaderDefines: config.shaderDefines === 'reuse',
  architectureGeometry: config.architectureGeometry,
  pavingResidency: config.pavingResidency === 'paged' ? {
    ...DEFAULT_PAVING_RESIDENCY, maxPages: config.pavingPageCap, logicalCopies: config.pavingCopies,
  } : undefined,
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
const audit = config.stageIvAudit === 'on';
type GlCounters = { uploadBytes: number; residentBytes: number; peakResidentBytes: number;
  submittedInstances: number; submittedIndices: number; bufferSubDataCalls: number };
const gl = (window as Window & { __instanceGl?: { reset(): void; read(): GlCounters } }).__instanceGl;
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

const gr8 = config.gr8 === 'stock' ? null : terrainProbe(renderer.scene, canvas, config.gr8);
const patches: Mesh[] = [];
const terrainPatchCount = config.terrain === 'local' ? 1 : config.terrain === 'mass' ? 16 : 0;
let terrainUploadBytes = 0;
let packedUploadsAtStart = 0;
function editPatches(generation: number) {
  const uploaded = gl?.read().uploadBytes;
  for (let patch = 0; patch < terrainPatchCount; patch++) {
    const voxels: Voxel[] = [];
    for (let z = 0; z < 12; z++)
      for (let x = 0; x < 12; x++) {
        const height = 1 + ((x * 7 + z * 13 + generation + patch) % 4);
        for (let y = 0; y < height; y++)
          voxels.push({ x, y, z, sx: 1, sy: 1, sz: 1, color: [0.24, 0.2, 0.18] });
      }
    const next = gr8?.build(voxels, `terrain-patch-${patch}`) ?? buildVoxelMeshGreedy(renderer.scene, voxels, { name: `terrain-patch-${patch}` });
    next.scaling.setAll(0.1);
    next.position.set(-19 + (patch % 8) * 1.55, dungeon.floorY, 4 + Math.floor(patch / 8) * 1.55);
    const previous = patches[patch];
    previous?.dispose(false, true);
    patches[patch] = next;
  }
  if (uploaded !== undefined) terrainUploadBytes += gl!.read().uploadBytes - uploaded;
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

const totalMs = (samples: readonly number[]) => samples.reduce((sum, item) => sum + item, 0);
const frames: number[] = [],
  cpu: number[] = [],
  gpu: number[] = [],
  simulations: number[] = [];
const snapshots: number[] = [],
  inputToPresent: number[] = [],
  terrain: number[] = [];
const inputTraces: { id: number; tick: number; commandDeliveryMs: number; receiptToTickEndMs: number;
  tickEndToPositionObservedMs: number; positionObservedToSubmitMs: number; inputToSubmitMs: number }[] = [];
let inputId = 0, inputSubmittedAtMs = 0, positionObservedAtMs = 0;
type Audit = NonNullable<SimulationFrame['stageIvAudit']>;
let inputAck: Audit['inputAcks'][number] | undefined;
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
let compactEventsApplied = 0;
const workerLateness: number[] = [];
const transportSamples = audit ? {
  encode: [] as number[], enqueue: [] as number[], delivery: [] as number[], decode: [] as number[],
  age: [] as number[], applyAge: [] as number[], binaryBytes: 0, transferredBackingBytes: 0,
  sharedBytesWritten: 0, sharedBytesRead: 0, retainedBinaryBytes: null as number | null,
  compactSamples: 0, skippedPublications: 0, dirtyRows: 0,
} : undefined;
const snapshotAgeMs: number[] = [], snapshotAgeTicks: number[] = [], enqueueToReceiveMs: number[] = [];
let firstTransport: SimulationFrame['stageIvAudit'], lastTransport: SimulationFrame['stageIvAudit'];
let renderedSnapshots = 0, coalescedTicks = 0, backlogTicksPeak = 0, appliedEvents = 0;
const renderPhases = { rigsMs: [] as number[], effectsMs: [] as number[], uploadMs: [] as number[], sceneMs: [] as number[] };
const worker = simulation ? undefined : createLocalSimulation(setup, frame => { workerFrame = frame; },
  error => { throw error; }, { basicSkill: build.basicSkillId, stageIvAudit: audit,
    ...(fixedInputs && { fixedInputWindow: { firstTick: fixedInputTargetTick(1), lastTick: fixedInputTargetTick(fixedInputCount) } }),
  }, config.snapshotTransport, config.snapshotDecode);
if (worker) {
  workerFrame = await worker.initial;
  worker.setPaused(false);
}
function handleInput(event: KeyboardEvent) {
  if (!event.isTrusted || event.repeat || event.code !== 'Space') return;
  if (fixedInputs) {
    const probe = fixedInputs.dispatch(performance.timeOrigin + event.timeStamp, epochMs());
    if (probe) worker!.enqueue([{ kind: 'move', actorId: 'player', tick: probe.targetTick,
      dir: { x: 0, z: probe.direction } }], probe.id);
    return;
  }
  nextInput = event.timeStamp;
  observedInput = false;
  inputAck = undefined;
  commandDirection *= -1;
  const command: CombatCommand = {
    kind: 'move',
    actorId: 'player',
    tick: worker?.currentTick ?? simulation!.currentTick,
    dir: { x: 0, z: commandDirection },
  };
  if (worker) {
    if (audit) inputSubmittedAtMs = performance.timeOrigin + performance.now();
    worker.enqueue([command], audit ? ++inputId : undefined);
  }
  else simulation!.enqueue(command);
}
window.addEventListener('keydown', handleInput);

const state: { ready: boolean; result: unknown; checkpoint?: unknown; readonly workerTick: number | null;
  armFixedInput(id: number): boolean } = {
  ready: false, result: null,
  get workerTick() { return worker?.currentTick ?? null; },
  armFixedInput(id) { return !state.result && (fixedInputs?.arm(id, state.workerTick!) ?? false); },
};
Object.assign(window, { pathOfBydloScalability: state });
if (config.geometryAudit === 'on') Object.assign(state, {
  geometryR12: {
    hold() {
      if (!state.ready || state.result) throw new Error('Geometry probe requires a live scene');
      renderer.engine.stopRenderLoop();
      worker?.setPaused(true);
      return { ...auditGeometryOwners(renderer.scene, true),
        capturedTick: state.workerTick ?? simulation!.currentTick,
        packedPoseBackingBytes: renderer.stageIvPackedBatches().reduce((sum, batch) => sum + batch.poseBytes, 0),
        snapshotTransportBackingBytes: transportSamples?.retainedBinaryBytes ?? null };
    },
    proof: () => proofGeometry(renderer.scene, canvas),
    async recover() {
      const restored = await recoverGeometry(renderer.scene, canvas);
      if (!restored.supported) return restored;
      for (let attempt = 0; attempt < 30 && !sceneCounters.drawCallsCounter.current; attempt++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        renderer.scene.render();
      }
      return { ...restored, drawCalls: sceneCounters.drawCallsCounter.current };
    },
    edit() {
      dropGeometryAuditOwners();
      const previous = patches.slice();
      editPatches(91);
      return { ...auditGeometryOwners(renderer.scene), retiredPatches: previous.filter(mesh => mesh.isDisposed()).length };
    },
    dispose() {
      dropGeometryAuditOwners();
      sceneCounters.dispose();
      props.dispose();
      renderer.dispose();
      simulation?.dispose();
      worker?.dispose();
      return { meshes: renderer.scene.meshes.length, geometries: renderer.scene.geometries.length,
        materials: renderer.scene.materials.length, gl: gl?.read() ?? null };
    },
  },
});
let lastPavingSnapshot: FrameSnapshot | undefined;
if (config.pavingProbe === 'on') Object.assign(state, {
  pavingR13: {
    hold() {
      if (!state.ready || state.result) throw new Error('Paving probe requires a live scene');
      renderer.engine.stopRenderLoop();
      worker?.setPaused(true);
      return { combatIdentity, dungeonHash: dungeon.dungeonRevisionHash, hardware: renderer.engine.getGlInfo() };
    },
    async capture(x: number, z: number, frames: number, proof = true) {
      renderer.stageIvPavingCamera({ x, z });
      const before = renderer.stageIvPavingStatus();
      const start = performance.now();
      renderer.render();
      const firstSubmitMs = performance.now() - start;
      const submitted = renderer.stageIvPavingStatus();
      for (let frame = 1; frame < frames; frame++) renderer.render();
      return { x, z, firstSubmitMs, before, submitted, counters: renderer.stageIvPavingStatus(),
        authority: lastPavingSnapshot ? hashData(lastPavingSnapshot) : null,
        ...(proof ? await inspectPaving(renderer.scene, canvas) : {}) };
    },
    recover: () => recoverGeometry(renderer.scene, canvas),
    dispose() {
      sceneCounters.dispose();
      props.dispose();
      renderer.dispose();
      simulation?.dispose();
      worker?.dispose();
      return { meshes: renderer.scene.meshes.length, geometries: renderer.scene.geometries.length,
        materials: renderer.scene.materials.length, counters: renderer.stageIvPavingStatus() };
    },
  },
});
let previousPlayerZ: number | undefined;
let outcome: FrameSnapshot['outcome'] = null;
function present(frame: { snapshot: FrameSnapshot; events: readonly CombatEvent[] }, tick: number, measuring: boolean) {
    if (config.pavingProbe === 'on') lastPavingSnapshot = frame.snapshot;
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
    if (worker && worker.transport !== 'clone') compactEventsApplied += frame.events.length;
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
    if (fixedInputs && previousPlayerZ !== undefined && playerZ !== undefined) {
      fixedInputs.observe(frame.snapshot.tick, Math.sign(playerZ - previousPlayerZ), epochMs);
    }
    if (
      nextInput !== null &&
      previousPlayerZ !== undefined &&
      playerZ !== undefined &&
      Math.sign(playerZ - previousPlayerZ) === commandDirection &&
      (!audit || !worker || inputAck !== undefined)
    ) {
      observedInput = true;
      if (inputAck) positionObservedAtMs = performance.timeOrigin + performance.now();
    }
    previousPlayerZ = playerZ;
}
renderer.engine.runRenderLoop(() => {
  const now = performance.now();
  const measuring = now >= startAt;
  let submittedSnapshot: SimulationFrame['stageIvAudit'];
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
      if (fixedInputs && workerFrame.stageIvAudit) fixedInputs.acknowledge(workerFrame.stageIvAudit.inputAcks);
      if (nextInput !== null && workerFrame.stageIvAudit) {
        inputAck ??= workerFrame.stageIvAudit.inputAcks.find(ack => ack.id === inputId);
      }
      if (workerFrame.snapshot.tick !== lastPublishedTick || workerFrame.events.length) {
        present(workerFrame, workerFrame.snapshot.tick, measuring);
        if (measuring && workerFrame.stageIvAudit) {
          submittedSnapshot = workerFrame.stageIvAudit;
          firstTransport ??= submittedSnapshot;
          lastTransport = submittedSnapshot;
          if (submittedSnapshot.receivedAtMs !== undefined)
            enqueueToReceiveMs.push(submittedSnapshot.receivedAtMs - submittedSnapshot.enqueuedAtMs);
          coalescedTicks += Math.max(0, workerFrame.snapshot.tick - lastPublishedTick - 1);
          renderedSnapshots++;
          appliedEvents += workerFrame.events.length;
          backlogTicksPeak = Math.max(backlogTicksPeak, Math.floor(workerFrame.latenessMs * SIM_HZ / 1000));
        }
        lastPublishedTick = workerFrame.snapshot.tick;
      }
      if (measuring) {
        const { transport, received } = workerFrame;
        if (transportSamples && transport && received) {
          transportSamples.encode.push(transport.encodeMs);
          if (transport.previousEnqueueMs !== null) transportSamples.enqueue.push(transport.previousEnqueueMs);
          transportSamples.delivery.push(received.deliveryMs);
          transportSamples.decode.push(received.decodeMs);
          transportSamples.age.push(received.ageMs);
          transportSamples.applyAge.push(performance.timeOrigin + performance.now() - transport.generatedAt);
          transportSamples.skippedPublications = transport.skippedPublications;
          if (transport.binaryBytes !== null) {
            transportSamples.compactSamples++;
            transportSamples.binaryBytes += transport.binaryBytes;
            transportSamples.transferredBackingBytes += transport.transferredBackingBytes ?? 0;
            transportSamples.sharedBytesWritten += transport.sharedBytesWritten ?? 0;
            transportSamples.sharedBytesRead += received.sharedBytesRead ?? 0;
            transportSamples.retainedBinaryBytes = transport.retainedBinaryBytes;
            transportSamples.dirtyRows += received.dirtyRows ?? 0;
          }
        }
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
  const fixedLatency = measuring ? fixedInputs?.submit(epochMs) : undefined;
  if (submittedSnapshot) {
    const age = performance.timeOrigin + performance.now() - submittedSnapshot.snapshotAtMs;
    snapshotAgeMs.push(age);
    snapshotAgeTicks.push(age * SIM_HZ / 1000);
  }
  if (firstFrame === null && sceneCounters.drawCallsCounter.current > 0) {
    firstFrame = performance.now();
    startAt = firstFrame + warmupMs;
    nextTick = firstFrame;
  }
  const stats = renderer.stats();
  if (measuring) {
    if (!frames.length) {
      gl?.reset();
      if (gl) packedUploadsAtStart = renderer.stageIvPackedBatches().reduce((sum, item) => sum + item.uploadedBytes, 0);
      terrainUploadBytes = 0;
    }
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
    if (fixedLatency !== undefined) inputToPresent.push(fixedLatency);
    if (observedInput && nextInput !== null) {
      const submitted = performance.now();
      inputToPresent.push(submitted - nextInput);
      if (inputAck) inputTraces.push({ id: inputAck.id, tick: inputAck.tick,
        commandDeliveryMs: inputAck.receivedAtMs - inputSubmittedAtMs,
        receiptToTickEndMs: inputAck.tickFinishedAtMs - inputAck.receivedAtMs,
        tickEndToPositionObservedMs: positionObservedAtMs - inputAck.tickFinishedAtMs,
        positionObservedToSubmitMs: performance.timeOrigin + submitted - positionObservedAtMs,
        inputToSubmitMs: submitted - nextInput });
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
  const pavingAtEnd = renderer.stageIvPavingStatus();
  const peakFrameStats = { drawCalls, estimatedTriangles: submittedIndices / 3 };
  const packedBatches = audit || config.boundsProfile === 'on' ? renderer.stageIvPackedBatches() : [];
  const glBeforeUnload = gl?.read() ?? null;
  const packedMatrixUploadBytes = glBeforeUnload
    ? packedBatches.reduce((sum, item) => sum + item.uploadedBytes, 0) - packedUploadsAtStart : null;
  const stageIv = audit || config.boundsProfile === 'on' ? {
    combatIdentity,
    dpr: window.devicePixelRatio,
    packedBatches,
    geometry: audit ? geometryInventory() : null,
    shaderDefines: renderer.stageIvShaderDefines(),
    glBeforeUnload,
    terrainUploadBytes: gl ? terrainUploadBytes : null,
    packedMatrixUploadBytes,
    residualBufferUploadBytes: glBeforeUnload && packedMatrixUploadBytes !== null
      ? glBeforeUnload.uploadBytes - terrainUploadBytes - packedMatrixUploadBytes : null,
    inputProbesDispatched: inputId,
    inputTraces,
    transport: firstTransport && lastTransport ? {
      snapshotsCreated: lastTransport.snapshots - firstTransport.snapshots,
      snapshotCreationMs: lastTransport.snapshotMs - firstTransport.snapshotMs,
      enqueuedMessages: lastTransport.messages - firstTransport.messages,
      enqueueMs: lastTransport.enqueueMs - firstTransport.enqueueMs,
      eventsEnqueued: lastTransport.events - firstTransport.events,
      structuredCloneBytes: null,
      decodedBytes: null,
      enqueueToReceiveMs: metrics(enqueueToReceiveMs),
      snapshotAgeMs: metrics(snapshotAgeMs),
      snapshotAgeEquivalentTicks: metrics(snapshotAgeTicks),
      renderedSnapshots, coalescedTicks, backlogTicksPeak, appliedEvents,
    } : null,
  } : null;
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
    pavingResidency: pavingAtEnd,
    pavingAfterUnload: renderer.stageIvPavingStatus(),
    workerLateness: metrics(workerLateness),
    snapshotTransport: worker ? {
      requested: config.snapshotTransport, actual: worker.transport,
      ...(worker.reliableEventsReceived !== null && {
        reliableDelivery: { received: worker.reliableEventsReceived, applied: compactEventsApplied },
      }),
      ...(transportSamples && {
        encodeMs: metrics(transportSamples.encode), enqueueMs: metrics(transportSamples.enqueue),
        deliveryMs: metrics(transportSamples.delivery), decodeMs: metrics(transportSamples.decode),
        observedSynchronousMs: {
          encode: totalMs(transportSamples.encode), enqueue: totalMs(transportSamples.enqueue),
          decode: totalMs(transportSamples.decode),
        },
        ageAtReceiveMs: metrics(transportSamples.age), ageAtApplyMs: metrics(transportSamples.applyAge),
        skippedPublications: transportSamples.skippedPublications,
        compactSamples: transportSamples.compactSamples,
        encodedBytes: transportSamples.compactSamples ? transportSamples.binaryBytes : null,
        transferredBackingBytes: worker.transport === 'transfer' ? transportSamples.transferredBackingBytes : null,
        sharedBytesWritten: worker.transport === 'shared' ? transportSamples.sharedBytesWritten : null,
        sharedBytesRead: worker.transport === 'shared' ? transportSamples.sharedBytesRead : null,
        retainedBinaryBytes: transportSamples.retainedBinaryBytes,
        dirtyRows: transportSamples.compactSamples ? transportSamples.dirtyRows : null,
        hiddenCloneBytes: null,
      }),
    } : null,
    renderPhases: Object.fromEntries(Object.entries(renderPhases).map(([name, values]) => [name, metrics(values)])),
    peakEnemies,
    frame: metrics(frames),
    cpu: metrics(cpu),
    gpu: metrics(gpu),
    simulation: metrics(simulations),
    snapshotSync: metrics(snapshots),
    inputToRenderSubmission: metrics(inputToPresent),
    ...(fixedInputs && { fixedInput: fixedInputs.report() }),
    terrain: metrics(terrain),
    gr8VerifiedPatches: gr8?.checked ?? 0,
    heap,
    budgets,
    estimatedMissedRefreshes: dropped,
    scene: peakFrameStats,
    ...(stageIv && { stageIv: { ...stageIv, glAfterUnload: gl?.read() ?? null } }),
    last: stats,
    cleanup: {
      meshes: renderer.scene.meshes.length,
      materials: renderer.scene.materials.length,
      liveInstances: renderer.stats().characterLiveInstances,
    },
  };
  output.value += ' · finished';
});

function geometryInventory() {
  const reported = new Set<object>();
  const backings: { group: string; mesh: string | null; bytes: number }[] = [];
  const groups: Record<string, { geometries: number; views: number; viewBytes: number; uniqueBackingBytes: number;
    numberArrayElements: number }> = {};
  for (const geometry of renderer.scene.geometries) {
    const names = geometry.meshes.map(mesh => mesh.name);
    const group = names.some(name => name.startsWith('terrain-patch-')) ? 'terrainEdits'
      : names.some(name => name.startsWith('packed:')) ? 'packedCharacter' : 'other';
    const totals = (groups[group] ??= { geometries: 0, views: 0, viewBytes: 0, uniqueBackingBytes: 0,
      numberArrayElements: 0 });
    totals.geometries++;
    const sources = [...Object.values(geometry.getVertexBuffers() ?? {}).map(buffer => buffer.getData()),
      geometry.getIndices()];
    for (const source of sources) {
      if (ArrayBuffer.isView(source)) {
        totals.views++;
        totals.viewBytes += source.byteLength;
        if (reported.has(source.buffer)) continue;
        reported.add(source.buffer);
        totals.uniqueBackingBytes += source.buffer.byteLength;
        backings.push({ group, mesh: names[0] ?? null, bytes: source.buffer.byteLength });
      } else if (source instanceof ArrayBuffer && !reported.has(source)) {
        reported.add(source);
        totals.uniqueBackingBytes += source.byteLength;
        backings.push({ group, mesh: names[0] ?? null, bytes: source.byteLength });
      } else if (Array.isArray(source) && !reported.has(source)) {
        reported.add(source);
        totals.numberArrayElements += source.length;
      }
    }
  }
  return { groups, largestBackings: backings.sort((a, b) => b.bytes - a.bytes).slice(0, 5) };
}
