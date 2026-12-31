import { DEFAULT_PRESENTATION, styledWalls, type Presentation } from './style';
import type { ReadonlyCharacterPartPose } from '@voxkera/voxel-core';
import { BloodMarks } from './blood-marks';
import { waveGuide } from './wave-hint';
import { GroundWarning, warningProgress } from './ground-warning';
import { growRoots } from './entangling-roots';
import { BloodSigils } from './blood-sigil';
import {
  TERRACES,
  storeyIndex,
  terraceHeight,
  terraceAt,
  type TerraceLevel,
} from '@arpg/game-content';
import { buildTerraceScene } from './terrace-scene';
import { EngineInstrumentation } from '@babylonjs/core/Instrumentation/engineInstrumentation.js';
import '@babylonjs/core/Engines/Extensions/engine.query.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Ray } from '@babylonjs/core/Culling/ray.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import {
  createVoxelStage, collectRigMeshes, createPackedCharacterBatch,
  type CharacterInstance, type PackedCharacterBatch, type PackedCharacterHandle,
} from '@voxkera/voxel-babylon';
import type {
  CombatEvent,
  CompiledDungeon,
  ContentCatalog,
  DamageType,
  EntityId,
  EntitySnapshot,
  FrameSnapshot,
  SkillDefinitionV1,
  Tick,
  Vec2,
} from '@arpg/game-domain';
import { SIM_HZ, weaponSkill } from '@arpg/game-domain';
import { CharacterLibrary, type CharacterTemplateHandle } from './characters';
import type { CharacterPresentationAnimator } from './animation';
import { PrefabMeshCache } from './prefabs';
import { createMissile, HandWeapon } from './combat-meshes';
import { combatClip, combatClipTime, missileKind, weaponForSkill } from './combat-visuals';
import { buildLocation } from './location-architecture';
import type { PavingResidencyOptions } from './paving-residency';
import { LOCATION_COLORS, locationStyle, type LocationStyle } from './location-scenes';
import { createShaderDefineReuse } from './shader-defines-cache';

const DAMAGE_COLORS: Record<DamageType, Color3> = {
  physical: Color3.FromHexString('#cbb9a0'),
  fire: Color3.FromHexString('#ff7a2a'),
  cold: Color3.FromHexString('#7fd4ff'),
  lightning: Color3.FromHexString('#ffe066'),
  chaos: Color3.FromHexString('#b06cff'),
  blood: Color3.FromHexString('#d43a3a'),
  abyss: Color3.FromHexString('#4fd6c8'),
  nature: Color3.FromHexString('#7bd45a'),
};

const ENVIRONMENTS = {
  crypt: {
    floor: '#251e2c',
    grid: '#3a3046',
    wall: '#3b3247',
    trim: '#6a5334',
    detail: '#33283c',
    accent: '#8a5a35',
    haze: '#100d16',
  },
  glacier: {
    floor: '#355468',
    grid: '#567689',
    wall: '#537487',
    trim: '#a4c4ca',
    detail: '#466877',
    accent: '#80d5e7',
    haze: '#102331',
  },
  furnace: {
    floor: '#392820',
    grid: '#574033',
    wall: '#50382d',
    trim: '#a66a49',
    detail: '#54392a',
    accent: '#f8874b',
    haze: '#221313',
  },
  grove: {
    floor: '#304332',
    grid: '#4d6640',
    wall: '#56604a',
    trim: '#77876a',
    detail: '#465840',
    accent: '#b1ce73',
    haze: '#121e16',
  },
};

export interface GameRendererOptions {
  readonly presentation?: Presentation;
  readonly diagnostics?: boolean;
  readonly reducedMotion?: boolean;
  readonly cosmeticId?: string;
  readonly basicSkillId?: string;
  readonly assetPreparation?: { readonly playerCharacterId: string };
  readonly animationRateHz?: (entity: Readonly<EntitySnapshot>) => number;
  readonly characterBackend?: 'packed' | 'objects';
  readonly characterBounds?: 'corners' | 'affine';
  readonly measureCharacterBounds?: boolean;
  readonly characterShadows?: boolean;
  readonly reuseAnimationPose?: boolean;
  readonly reuseShaderDefines?: boolean;
  readonly architectureGeometry?: 'numbers' | 'typed';
  readonly pavingResidency?: PavingResidencyOptions;
  readonly canvas: HTMLCanvasElement;
  readonly catalog: ContentCatalog;
  readonly dungeon: CompiledDungeon;
  readonly characterRecipes: Readonly<Record<string, unknown>>;
  readonly quality?: 'high' | 'low';
  readonly onEvent?: (event: CombatEvent) => void;
}
export const DEFAULT_PAVING_RESIDENCY = Object.freeze({ maxPages: 40, maxBytes: 32 * 1024 * 1024 });

type RenderPhases = { rigsMs: number; effectsMs: number; uploadMs: number; sceneMs: number };

type RigEntry = {
  marks?: BloodMarks;
  archetypeId: string;
  animator: CharacterPresentationAnimator;
  hurtTint: boolean;
  x: number;
  z: number;
  departing?: EntitySnapshot;
  deathRemaining?: number;
  animationElapsed?: number;
  animationDistance?: number;
} & (
  | { rig: CharacterInstance; weapon?: HandWeapon; packed?: undefined }
  | { rig?: undefined; weapon?: undefined; packed: {
    batch: PackedCharacterBatch; handle: PackedCharacterHandle; scale: number;
  } }
);
const projectileSockets = ['maw', 'censer', 'hand_l', 'core', 'heart', 'anchor'];
const hitTint = { all: { tint: [1, 0.55, 0.55] as [number, number, number] } };

interface ProjectileView {
  mesh: Mesh;
  launch?: { tick: Tick; offset: Vector3 };
}

interface ActionCue {
  id: string;
  tick: Tick;
}

interface EffectParticle {
  burstRadius?: number;
  mesh: Mesh;
  vx: number;
  vz: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface TelegraphEntry {
  event: Extract<CombatEvent, { kind: 'TelegraphStarted' }>;
  mesh: Mesh;
  endTick: Tick;
  warning: GroundWarning;
}

/**
 * Voxkera-Babylon presentation adapter. It consumes snapshots and events and
 * never writes back into the simulation (COMBAT_SYSTEM В§15.3/В§15.4).
 */
export class GameRenderer {
  private readonly deferredCharacters: string[] = [];
  private readonly attemptedCharacters = new Set<string>();
  private idleCharacterTask: number | undefined;
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  private readonly stage: ReturnType<typeof createVoxelStage>;
  private readonly library: CharacterLibrary;
  private readonly prefabs = new PrefabMeshCache();
  private readonly rigs = new Map<EntityId, RigEntry>();
  private readonly crowd = new Map<CharacterTemplateHandle, PackedCharacterBatch[]>();
  private readonly batchEntities = new Map<PackedCharacterBatch, Map<PackedCharacterHandle, EntityId>>();
  private readonly batchMeshes = new WeakMap<AbstractMesh, PackedCharacterBatch>();
  private readonly rigMeshes = new WeakMap<AbstractMesh, EntityId>();
  private readonly projectiles = new Map<EntityId, ProjectileView>();
  private readonly sigils: BloodSigils;
  private readonly roots = new Map<EntityId, { mesh: Mesh; start: Tick }>();
  private readonly bloodZones = new Map<EntityId, ReturnType<BloodSigils['create']>>();
  private readonly warningLabels = new Map<number, StandardMaterial>();
  private readonly hazards = new Map<EntityId, GroundWarning>();
  private readonly zones = new Map<EntityId, Mesh>();
  private readonly telegraphs = new Map<string, TelegraphEntry>();
  private readonly destructibleMeshes = new Map<string, Mesh[]>();
  private readonly particles: EffectParticle[] = [];
  private readonly attackTraces: { mesh: Mesh; remaining: number }[] = [];
  private readonly actions = new Map<string, ActionCue>();
  private readonly hitActors = new Set<EntityId>();
  private readonly materialCache = new Map<string, StandardMaterial>();
  private readonly shaderDefineReuse?: ReturnType<typeof createShaderDefineReuse>;
  readonly options: GameRendererOptions;
  private readonly waveHint: ReturnType<typeof waveGuide>;
  private instrumentation: EngineInstrumentation | null = null;
  private renderCpuMs: number | null = null;
  private renderPhases: RenderPhases | null = null;
  private vfxPeak = 0;
  private disposedAssetCount = 0;
  private readonly sourceAssetBytes: number;

  private previous: FrameSnapshot | null = null;
  private current: FrameSnapshot | null = null;
  private previousById = new Map<EntityId, Readonly<EntitySnapshot>>();
  private currentById = new Map<EntityId, Readonly<EntitySnapshot>>();
  private cueTick = -1;
  private snapshotAt = 0;
  private renderTime = 0;
  private shake = 0;
  private gateMesh: Mesh | null = null;
  private gateMeshes: Mesh[] = [];
  private readonly foregroundWalls: { body: Mesh; cap?: Mesh }[] = [];
  private readonly location?: LocationStyle;
  private lightNear?: (player: Vec2) => void;
  private paving?: ReturnType<typeof buildLocation>['paving'];
  private pavingProbeTarget?: Vec2;
  private aimMarker: Mesh | null = null;
  private blockedAim: Mesh | null = null;
  private cosmetic: Mesh | null = null;
  private floorY: number;
  private readonly terraces?: TerraceLevel;
  private floors: ReturnType<typeof buildTerraceScene>[] = [];
  private activeFloor?: ReturnType<typeof buildTerraceScene>;
  get floorName() {
    const f = this.activeFloor?.floor;
    return f ? (f.index === 0 ? f.name : '−' + f.index + ' · ' + f.name) : undefined;
  }

  floorHint(snapshot: FrameSnapshot, guideCourtyard = false) {
    if (snapshot.nextWaveId || (guideCourtyard && snapshot.exploration))
      return this.waveHint(snapshot, this.camera.alpha, this.camera.beta);
    const floor = this.activeFloor?.floor;
    if (
      !floor ||
      !this.terraces ||
      snapshot.outcome ||
      snapshot.entities.some((e) => e.kind === 'boss')
    )
      return;
    const here = floor.index;
    const player = snapshot.entities.find((e) => e.kind === 'player')?.pose.position;
    if (player) {
      const step = terraceAt(floor.tiles, player.x, player.z);
      if (step && step.from !== step.to) {
        const down = step.to === floor.base;
        return (
          (down ? '↓ Спуск · ' : '↑ Подъём · ') + this.floors[here + (down ? 1 : -1)]!.floor.name
        );
      }
    }
    const guards = snapshot.entities.filter(
      (e) =>
        e.kind === 'mob' &&
        e.hp > 0 &&
        this.options.dungeon.encounters.some((g) => !g.optional && g.encounterId === e.encounterId),
    );
    const levels = guards.map((e) =>
      storeyIndex(this.terraces!.tiles, e.pose.position.x, e.pose.position.z),
    );
    if (
      this.options.dungeon.id === 'magma-spillway' &&
      here === 1 &&
      player && player.x < -8 &&
      snapshot.entities.some((e) => e.encounterId === 'shrine' && e.kind === 'mob' && e.hp > 0)
    )
      return 'Боковой зал · +10% маны за зачистку';
    if (levels.includes(here))
      return 'Победите стражу · ' + levels.filter((i) => i === here).length;
    if (levels.some((i) => i !== undefined && i < here)) return '↑ Стража осталась выше';
    if (here < this.floors.length - 1) return '↓ ' + this.floors[here + 1]!.floor.name;
    return 'Войдите на арену';
  }

  private selectFloor(index: number) {
    const next = this.floors[index];
    if (!next || next === this.activeFloor) return;
    this.activeFloor?.enable(false);
    this.activeFloor = next;
    next.enable(true);
    this.stage.key.position.set(
      (next.floor.bounds.minX + next.floor.bounds.maxX) / 2 - 12,
      24 + next.floor.base,
      (next.floor.bounds.minZ + next.floor.bounds.maxZ) / 2 - 10,
    );
    const { theme } = next.floor;
    this.camera.beta = theme === 'ruins' ? 0.74 : theme === 'cistern' ? 0.89 : 0.81;
    const fill =
      theme === 'ruins'
        ? [0.93, 1, 0.87]
        : theme === 'cistern'
          ? [0.58, 0.81, 1]
          : [0.71, 0.62, 0.75];
    const key =
      theme === 'cistern'
        ? [0.68, 0.88, 1]
        : theme === 'ruins'
          ? [1, 0.95, 0.8]
          : [0.95, 0.85, 0.96];
    this.stage.fill.diffuse.copyFrom(Color3.FromArray(fill));
    this.stage.key.diffuse.copyFrom(Color3.FromArray(key));
    this.resize();
  }

  private overview = false;
  private readonly overviewPins: Mesh[] = [];

  private markObjectives() {
    let count = 0;
    if (this.overview && this.current) {
      const seen = new Set<string>();
      for (const entity of this.current.entities) {
        const hero = entity.kind === 'player';
        const group = entity.encounterId;
        if (!hero && entity.kind !== 'boss') {
          if (
            entity.kind !== 'mob' ||
            !group ||
            seen.has(group) ||
            !this.options.dungeon.encounters.some((e) => e.encounterId === group && !e.optional)
          )
            continue;
          seen.add(group);
        }
        let pin = this.overviewPins[count];
        if (!pin) {
          pin = MeshBuilder.CreateCylinder(
            'overview-pin',
            { height: 1.04, diameterTop: 1.18, diameterBottom: 0, tessellation: 4 },
            this.scene,
          );
          pin.isPickable = false;
          this.overviewPins.push(pin);
        }
        const { x, z } = entity.pose.position;
        pin.setEnabled(true);
        pin.material = this.material(Color3.FromHexString(hero ? '#87ffff' : '#ffb132'), 1, true);
        pin.position.set(x, this.ground(x, z) + (entity.kind === 'boss' ? 4 : 2.9), z);
        count++;
      }
    }
    for (let i = count; i < this.overviewPins.length; i++) this.overviewPins[i]!.setEnabled(false);
  }

  get displayedSnapshot() {
    return this.current;
  }

  ground(x: number, z: number) {
    if (!this.terraces) return this.floorY;
    const t = terraceAt(this.terraces.tiles, x, z);
    return t ? terraceHeight(t, x, z) : this.camera.target.y;
  }

  get hasOverview() {
    return Boolean(this.terraces);
  }
  toggleOverview() {
    if (!this.terraces) return;
    this.overview = !this.overview;
    if (!this.overview) {
      const player = this.currentById.get('player')?.pose.position;
      if (player) this.camera.target.set(player.x, this.ground(player.x, player.z), player.z);
    }
    this.resize();
  }

  private exitBeacon?: Mesh;
  private viewHeight = 15;
  private disposed = false;
  private lastAim: Vec2 | null = null;
  private playerLight: ReturnType<ReturnType<typeof createVoxelStage>['addPointLight']> | null =
    null;

  private constructor(options: GameRendererOptions) {
    this.options = options;
    this.waveHint = waveGuide(options.dungeon);
    if (options.reuseShaderDefines) this.shaderDefineReuse = createShaderDefineReuse();
    this.terraces = TERRACES.find((l) => l.template.id === options.dungeon.templateId);
    this.location = this.terraces ? undefined : locationStyle(options.dungeon);
    this.sourceAssetBytes = new TextEncoder().encode(
      JSON.stringify({ characters: options.characterRecipes, prefabs: options.catalog.prefabs }),
    ).byteLength;
    this.engine = new Engine(options.canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;
    if (options.diagnostics) {
      this.instrumentation = new EngineInstrumentation(this.engine);
      this.instrumentation.captureGPUFrameTime = true;
    }
    const palette = this.location ? LOCATION_COLORS[this.location] : this.environment;
    const haze = Color3.FromHexString(palette.haze);
    this.scene.clearColor = new Color4(haze.r, haze.g, haze.b, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = this.location ? 0.009 : 0.007;
    this.scene.fogColor = haze;
    this.floorY = options.dungeon.floorY;
    if (options.dungeon.exploration) this.viewHeight = 18;
    this.camera = new ArcRotateCamera(
      'arpg-camera',
      options.dungeon.exploration ? -Math.PI / 3 : -Math.PI / 4,
      0.94,
      26,
      new Vector3(this.cameraFocusX(options.dungeon.spawn.x), this.floorY, options.dungeon.spawn.z),
      this.scene,
    );
    if (this.terraces) {
      this.camera.beta = 0.81;
      this.camera.radius = 135;
      this.scene.fogDensity = 0.003;
      this.scene.fogColor.set(0.25, 0.095, 0.15);
    }
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 0.1;
    this.camera.maxZ = this.terraces ? 290 : 120;
    this.camera.inputs.clear();
    this.stage = createVoxelStage(this.scene, this.camera, {
      viewHeight: this.viewHeight,
      shadowMapSize: options.quality === 'low' ? 512 : 1024,
      fillIntensity: this.location ? 0.65 : 0.72,
      keyIntensity: this.location ? 0.82 : 0.88,
      glowIntensity: options.quality === 'low' ? 0 : this.location ? 0.28 : 0.45,
    });
    if (this.terraces) {
      this.stage.key.shadowMinZ = -30;
      this.stage.key.shadowMaxZ = 90;
      this.stage.key.shadowFrustumSize = 72;
      this.stage.shadows.usePercentageCloserFiltering = true;
      this.stage.shadows.setDarkness(0.3);
      this.stage.fill.diffuse.set(0.73, 0.79, 0.96);
      this.stage.fill.groundColor.set(0.36, 0.2, 0.26);
      this.stage.key.diffuse.set(1, 0.86, 0.75);
    } else if (this.location) {
      this.scene.clearColor = new Color4(haze.r, haze.g, haze.b, 1);
      this.stage.key.diffuse.set(1, 0.98, 0.95);
      // Babylon falls back to Poisson sampling on browsers without shadow samplers.
      // The lower normal bias keeps the shadow close to the foot of the wall.
      this.stage.shadows.usePercentageCloserFiltering = true;
      this.stage.shadows.normalBias = 0.007;
      this.stage.shadows.setDarkness(0.22);
      this.stage.shadows.transparencyShadow = true;
      this.stage.shadows.enableSoftTransparentShadow = true;
      this.stage.fill.diffuse.set(0.8, 0.84, 0.91);
      this.stage.fill.groundColor.set(0.28, 0.27, 0.29);
    } else {
      this.stage.fill.diffuse.set(0.66, 0.6, 0.76);
      this.stage.fill.groundColor.set(0.12, 0.1, 0.16);
    }
    this.sigils = new BloodSigils(this.scene);
    this.library = new CharacterLibrary(this.scene);
    if (options.assetPreparation) {
      const { dungeon, catalog } = options;
      const distance = (x: number, z: number) => Math.hypot(x - dungeon.spawn.x, z - dungeon.spawn.z);
      const encounters = [...dungeon.encounters].sort((a, b) =>
        distance(a.spawnZone.x, a.spawnZone.z) - distance(b.spawnZone.x, b.spawnZone.z));
      const characters = encounters.flatMap((group) =>
        (group.batches ?? [group]).map(({ mobId }) => catalog.mobs[mobId]?.characterId ?? mobId),
      );
      const [first, ...later] = new Set(characters);
      this.prepareCharacter(options.assetPreparation.playerCharacterId);
      if (first) this.prepareCharacter(first);
      this.deferredCharacters.push(...new Set([...later, dungeon.boss.archetypeId]));
    } else {
      for (const id of Object.keys(options.characterRecipes)) this.prepareCharacter(id);
    }
    this.playerLight = this.stage.addPointLight(
      new Vector3(0, 2.2, 0),
      Color3.FromHexString('#ffd0a0'),
      0.85,
      5.5,
    );
    if (options.cosmeticId) {
      this.cosmetic = MeshBuilder.CreateSphere(
        'cosmetic-wisp',
        { diameter: 0.2, segments: 8 },
        this.scene,
      );
      this.cosmetic.isPickable = false;
      const colors: Record<string, string> = {
        'cosmetic.ashen-wisp': '#c9b7a5',
        'cosmetic.pale-lantern': '#f1d48c',
        'cosmetic.void-sigil': '#af88da',
        'cosmetic.crypt-banner': '#ab717b',
      };
      this.cosmetic.material = this.material(
        Color3.FromHexString(colors[options.cosmeticId] ?? '#c9b7a5'),
        0.95,
        true,
      );
    }
    this.buildLevel();
    this.resize();
  }

  static create(options: GameRendererOptions): GameRenderer {
    return new GameRenderer(options);
  }

  private get environment() {
    return (
      ENVIRONMENTS[this.options.dungeon.themeId as keyof typeof ENVIRONMENTS] ?? ENVIRONMENTS.crypt
    );
  }

  private material(color: Color3, alpha = 1, emissive = false): StandardMaterial {
    const key = `${color.toHexString()}:${alpha}:${emissive}`;
    const cached = this.materialCache.get(key);
    if (cached) return cached;
    const material = new StandardMaterial(`mat:${key}`, this.scene);
    if (this.shaderDefineReuse) material.customShaderNameResolve = this.shaderDefineReuse.resolve;
    material.diffuseColor = color;
    material.specularColor = new Color3(0.05, 0.05, 0.05);
    material.alpha = alpha;
    if (emissive) {
      material.emissiveColor = color;
      material.disableLighting = true;
    }
    if (alpha < 1) {
      material.needDepthPrePass = true;
      material.backFaceCulling = false;
    }
    this.materialCache.set(key, material);
    return material;
  }

  private buildLevel(): void {
    const dungeon = this.options.dungeon;
    const bounds = dungeon.bounds;
    const width = bounds.maxX - bounds.minX;
    const depth = bounds.maxZ - bounds.minZ;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;
    const colors = this.environment;
    const template = this.options.catalog.templates[dungeon.templateId];
    const walls = styledWalls(
      dungeon.templateId,
      template?.fixedWalls ?? [],
      this.options.presentation ?? DEFAULT_PRESENTATION,
    );
    const architecture = this.location
      ? buildLocation(this.scene, this.stage, dungeon, walls, this.location,
        this.options.architectureGeometry ?? 'numbers', this.options.pavingResidency)
      : undefined;
    if (architecture) {
      this.foregroundWalls.push(...architecture.foreground);
      this.lightNear = architecture.lightNear;
      this.paving = architecture.paving;
    }

    if (this.terraces) {
      const level = this.terraces;
      this.floors = level.floors.map((floor) =>
        buildTerraceScene(this.scene, this.stage, level, floor),
      );
      this.floors.forEach((view) => view.enable(false));
      this.selectFloor(0);
    }
    if (!architecture && !this.terraces) {
      const floor = MeshBuilder.CreateBox('floor', { width, height: 0.4, depth }, this.scene);
      floor.position.set(centerX, this.floorY - 0.22, centerZ);
      floor.material = this.material(Color3.FromHexString(colors.floor));
      floor.receiveShadows = true;
      this.stage.addMesh(floor, false);

      this.buildGrid(bounds, width, depth, centerX, centerZ);
    }

    // Spawn dais: a surveyor's seal cut into the floor.
    if (!architecture && !this.terraces) this.buildLegacyMarkers();
    if (dungeon.expedition) this.buildExpeditionExit();

    if (template) {
      const wallMaterial = this.material(Color3.FromHexString(colors.wall));
      const trimMaterial = this.material(Color3.FromHexString(colors.trim));
      for (const wall of architecture || this.terraces ? [] : walls) {
        const mesh = MeshBuilder.CreateBox(
          `wall:${wall.id}`,
          { width: wall.width, height: wall.height, depth: wall.depth },
          this.scene,
        );
        mesh.position.set(wall.x, this.floorY + wall.height / 2, wall.z);
        mesh.material = wallMaterial;
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        this.stage.addMesh(mesh, true);
        const cap = MeshBuilder.CreateBox(
          `wall-cap:${wall.id}`,
          { width: wall.width + 0.08, height: 0.12, depth: wall.depth + 0.08 },
          this.scene,
        );
        cap.position.set(wall.x, this.floorY + wall.height, wall.z);
        cap.material = trimMaterial;
        cap.isPickable = false;
        if (wall.merlon) {
          const alongX = wall.width >= wall.depth;
          const span = Math.max(wall.width, wall.depth);
          const count = Math.max(1, Math.floor(span / 1.5));
          for (let i = 0; i < count; i++) {
            const block = cap.clone(`merlon:${wall.id}:${i}`);
            const offset = span * ((i + 0.5) / count - 0.5);
            block.scaling.set(alongX ? 0.48 / count : 1, wall.merlon / 0.12, alongX ? 1 : 0.48 / count);
            block.position.set(wall.x + (alongX ? offset : 0), cap.position.y + wall.merlon / 2,
              wall.z + (alongX ? 0 : offset));
          }
        }
      }
      for (const gate of template.arenaGates)
        this.buildGate(gate, Boolean(architecture || this.terraces));
    }

    for (const obstacle of dungeon.obstacles) {
      if (obstacle.placementId.startsWith('fixed:') || architecture?.propIds.has(obstacle.id))
        continue;
      const prefab = this.options.catalog.prefabs[obstacle.prefabId];
      if (!prefab) continue;
      const mesh = this.prefabs.createInstance(
        this.scene,
        prefab,
        { x: obstacle.x, y: this.floorY, z: obstacle.z },
        obstacle.rotationY,
      );
      if (!mesh) continue;
      this.stage.addMesh(mesh, true);
      if (architecture && (obstacle.blocksNav || obstacle.blocksLineOfSight)) {
        mesh.computeWorldMatrix(true);
        this.foregroundWalls.push({ body: mesh });
      }
      if (obstacle.destructible) {
        const list = this.destructibleMeshes.get(obstacle.id) ?? [];
        list.push(mesh);
        this.destructibleMeshes.set(obstacle.id, list);
      }
    }
  }

  private buildLegacyMarkers(): void {
    const dungeon = this.options.dungeon;
    const colors = this.environment;
    const dais = MeshBuilder.CreateCylinder(
      'spawn-dais',
      { diameter: 4.4, height: 0.04, tessellation: 48 },
      this.scene,
    );
    dais.position.set(dungeon.spawn.x, this.floorY + 0.015, dungeon.spawn.z);
    dais.material = this.material(Color3.FromHexString(colors.detail), 1);
    dais.isPickable = false;
    const daisRing = MeshBuilder.CreateTorus(
      'spawn-dais-ring',
      { diameter: 4.4, thickness: 0.06, tessellation: 48 },
      this.scene,
    );
    daisRing.position.set(dungeon.spawn.x, this.floorY + 0.03, dungeon.spawn.z);
    daisRing.material = this.material(Color3.FromHexString(colors.accent), 1, true);
    daisRing.isPickable = false;
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const candle = MeshBuilder.CreateCylinder(
        'spawn-candle',
        { diameter: 0.14, height: 0.4, tessellation: 6 },
        this.scene,
      );
      candle.position.set(
        dungeon.spawn.x + Math.cos(angle) * 1.9,
        this.floorY + 0.2,
        dungeon.spawn.z + Math.sin(angle) * 1.9,
      );
      candle.material = this.material(
        Color3.FromHexString(dungeon.expedition ? colors.accent : '#ffb066'),
        1,
        true,
      );
      candle.isPickable = false;
    }

    // Boss arena inlay and ring.
    for (const arena of dungeon.arenas) {
      const disc = MeshBuilder.CreateDisc(
        `arena:${arena.id}`,
        { radius: arena.radius, tessellation: 64 },
        this.scene,
      );
      disc.rotation.x = Math.PI / 2;
      disc.position.set(arena.x, this.floorY + 0.01, arena.z);
      disc.material = this.material(
        Color3.FromHexString(dungeon.expedition ? colors.detail : '#2b1d28'),
        1,
      );
      disc.isPickable = false;
      const ring = MeshBuilder.CreateTorus(
        `arena-ring:${arena.id}`,
        { diameter: arena.radius * 2, thickness: 0.12, tessellation: 64 },
        this.scene,
      );
      ring.position.set(arena.x, this.floorY + 0.02, arena.z);
      ring.material = this.material(
        Color3.FromHexString(dungeon.expedition ? colors.accent : '#8f3b3b'),
        1,
        true,
      );
      ring.isPickable = false;
      this.stage.addMesh(ring, false);
    }
  }

  private buildGate(
    gate: NonNullable<ContentCatalog['templates'][string]>['arenaGates'][number],
    architectural: boolean,
  ): void {
    const bars: Mesh[] = [];
    const barSurface = this.material(
      Color3.FromHexString(architectural ? '#716153' : '#b04a5a'),
      architectural ? 1 : 0.85,
      !architectural,
    );
    const add = (name: string, z: number, y: number, height: number, depth: number) => {
      const bar = MeshBuilder.CreateBox(name, { width: 0.095, height, depth }, this.scene);
      bar.position.set(gate.x, this.ground(gate.x, z) + y, z);
      bar.material = barSurface;
      bar.isPickable = false;
      bar.setEnabled(false);
      bars.push(bar);
    };
    const count = architectural ? Math.ceil(gate.depth / 0.38) : 8;
    for (let i = 0; i < count; i++) {
      add(
        `gate-bar-${i}`,
        gate.z + gate.depth * (i / (count - 1) - 0.5),
        gate.height / 2,
        gate.height,
        0.092,
      );
    }
    if (architectural) {
      for (const fraction of [0.26, 0.72, 0.97])
        add(`gate-rail-${fraction}`, gate.z, gate.height * fraction, 0.13, gate.depth);
    } else {
      const barrier = MeshBuilder.CreateBox(
        `gate:${gate.arenaId}`,
        {
          width: gate.width,
          height: gate.height,
          depth: gate.depth,
        },
        this.scene,
      );
      barrier.position.set(gate.x, this.floorY + gate.height / 2, gate.z);
      barrier.material = this.material(Color3.FromHexString('#3a1622'), 0.24, false);
      barrier.isPickable = false;
      barrier.setEnabled(false);
      bars.push(barrier);
    }
    this.gateMeshes.push(...bars);
  }

  private buildGrid(
    bounds: CompiledDungeon['bounds'],
    width: number,
    depth: number,
    centerX: number,
    centerZ: number,
  ): void {
    const material = this.material(Color3.FromHexString(this.environment.grid));
    for (let x = bounds.minX; x <= bounds.maxX; x += 2) {
      const line = MeshBuilder.CreateBox(
        `grid-x-${x}`,
        { width: 0.03, height: 0.01, depth },
        this.scene,
      );
      line.position.set(x, this.floorY + 0.005, centerZ);
      line.material = material;
      line.isPickable = false;
    }
    for (let z = bounds.minZ; z <= bounds.maxZ; z += 2) {
      const line = MeshBuilder.CreateBox(
        `grid-z-${z}`,
        { width, height: 0.01, depth: 0.03 },
        this.scene,
      );
      line.position.set(centerX, this.floorY + 0.006, z);
      line.material = material;
      line.isPickable = false;
    }
  }

  private buildExpeditionExit(): void {
    const colors = this.environment;
    const exit = this.options.dungeon.exit;
    const ring = MeshBuilder.CreateTorus(
      'expedition-exit',
      { diameter: 2.1, thickness: 0.14, tessellation: 36 },
      this.scene,
    );
    ring.position.set(exit.x, this.floorY + 0.06, exit.z);
    ring.material = this.material(Color3.FromHexString(colors.trim));
    ring.isPickable = false;
    this.exitBeacon = MeshBuilder.CreateCylinder(
      'unlocked-exit',
      { diameterTop: 0.6, diameterBottom: 1.8, height: 2.0, tessellation: 12 },
      this.scene,
    );
    this.exitBeacon.position.set(exit.x, this.floorY + 1, exit.z);
    this.exitBeacon.material = this.material(Color3.FromHexString(colors.accent), 0.35, true);
    this.exitBeacon.isPickable = false;
    this.exitBeacon.setEnabled(false);
  }

  resize(): void {
    this.engine.resize();
    const { minX, maxX, minZ, maxZ } =
      this.activeFloor?.floor.bounds ?? this.options.dungeon.bounds;
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    const extent = Math.hypot(maxX - minX, maxZ - minZ);
    this.stage.setViewHeight(
      this.overview
        ? Math.max(extent * 0.94, (extent * 1.14) / aspect)
        : this.viewHeight * (this.activeFloor?.floor.theme === 'cistern' ? 1.16 : 1),
    );
  }

  setViewHeight(height: number): void {
    this.viewHeight = Math.max(8, Math.min(30, height));
    this.resize();
  }

  pushSnapshot(snapshot: FrameSnapshot): void {
    if (this.terraces) {
      const pos = snapshot.entities.find((e) => e.kind === 'player')?.pose.position;
      if (pos) {
        const index = storeyIndex(this.terraces.tiles, pos.x, pos.z);
        if (index !== undefined) this.selectFloor(index);
        const floor = this.activeFloor!.floor;
        // Discard invisible residents before updating rigs, pins and picking.
        snapshot = {
          ...snapshot,
          entities: snapshot.entities.filter((e) => {
            if (e.kind === 'player') return true;
            const { x, z } = e.pose.position;
            return Boolean(terraceAt(floor.tiles, x, z));
          }),
        };
      }
    }
    this.previous = this.current;
    this.current = snapshot;
    const next = this.previousById;
    next.clear();
    for (const entity of snapshot.entities) {
      if (!next.has(entity.id)) next.set(entity.id, entity);
    }
    this.previousById = this.currentById;
    this.currentById = next;
    this.cueTick = -1;
    this.snapshotAt = performance.now();
    this.syncEntities(snapshot);
  }

  private syncEntities(snapshot: FrameSnapshot): void {
    const present = new Set<EntityId>();
    for (const entity of snapshot.entities) {
      if (
        entity.kind === 'player' ||
        entity.kind === 'mob' ||
        entity.kind === 'boss' ||
        entity.kind === 'summon'
      ) {
        present.add(entity.id);
        const characterId = this.characterIdFor(entity);
        const existing = this.rigs.get(entity.id);
        if (existing && existing.archetypeId !== characterId) {
          this.releaseRig(existing);
          this.rigs.delete(entity.id);
        }
        if (!this.rigs.has(entity.id)) {
          if (this.options.assetPreparation) this.prepareCharacter(characterId);
          const template = this.library.get(characterId);
          if (!template) continue;
          try {
            const mob =
              entity.kind === 'mob' ? this.options.catalog.mobs[entity.archetypeId] : undefined;
            const common = {
              archetypeId: characterId,
              animator: template.createAnimator(),
              hurtTint: false,
              x: entity.pose.position.x,
              z: entity.pose.position.z,
            };
            const batch = mob && this.options.characterBackend !== 'objects' ? this.crowdBatch(template) : undefined;
            if (batch) {
              const scale = mob?.visualScale ?? 1;
              const handle = batch.spawn(
                common.x,
                this.ground(common.x, common.z),
                common.z,
                0,
                scale,
              );
              this.batchEntities.get(batch)!.set(handle, entity.id);
              this.rigs.set(entity.id, { ...common, packed: { batch, handle, scale } });
            } else {
              const rig = template.instantiate();
              if (mob) rig.root.scaling.scaleInPlace(mob.visualScale);
              rig.root.position.set(common.x, this.ground(common.x, common.z), common.z);
              for (const mesh of collectRigMeshes(rig.root)) {
                this.stage.addMesh(mesh, this.options.characterShadows !== false);
                this.rigMeshes.set(mesh, entity.id);
              }
              this.rigs.set(entity.id, { ...common, rig,
              weapon:
                entity.kind === 'player' && !entity.form
                  ? new HandWeapon(
                      this.scene,
                      this.material.bind(this),
                      (mesh) => this.stage.addMesh(mesh, true),
                      (mesh) => this.stage.removeMesh(mesh),
                      (this.options.presentation ?? DEFAULT_PRESENTATION).weapons,
                    )
                  : undefined,
              });
            }
          } catch (error) {
            // eslint-disable-next-line no-console
            console.warn('[renderer] failed to instantiate rig', characterId, error);
          }
        }
        const entry = this.rigs.get(entity.id);
        if (entry && entity.hp > 0) {
          entry.departing = undefined;
          entry.deathRemaining = undefined;
        }
      }
      if (entity.kind === 'projectile') {
        present.add(entity.id);
        if (!this.projectiles.has(entity.id)) {
          const mesh = createMissile(
            this.scene,
            `proj:${entity.id}`,
            missileKind(entity.archetypeId, entity.projectile?.damageType),
            this.projectileColor(entity),
            this.material.bind(this),
            entity.archetypeId === 'ranger.pinning_arrow',
          );
          mesh.position.copyFrom(this.flightPosition(entity));
          this.projectiles.set(entity.id, { mesh });
        }
      }
      if (entity.kind === 'effect' && entity.zone) {
        present.add(entity.id);
        if (!this.zones.has(entity.id)) {
          const radius = entity.zone.radius;
          if (entity.faction === 'enemy' && entity.zone.danger) {
            const warning = this.groundWarning('hazard:' + entity.id, entity.zone.damageType ?? 'chaos', true,
              entity.archetypeId === 'bone-tyrant.skill.miasma' ? 'active' : false);
            this.hazards.set(entity.id, warning);
            this.zones.set(entity.id, warning.mesh);
            continue;
          }
          const blood = entity.archetypeId === 'witch.blood_sigil'
            ? this.sigils.create(entity.id, radius)
            : undefined;
          if (blood) this.bloodZones.set(entity.id, blood);
          const disc = blood?.stamp ?? MeshBuilder.CreateCylinder(
            `zone:${entity.id}`,
            { diameter: radius * 2, height: 0.05, tessellation: 40 },
            this.scene,
          );
          disc.position.set(
            entity.pose.position.x,
            this.ground(entity.pose.position.x, entity.pose.position.z) + (blood ? 0.067 : 0.03),
            entity.pose.position.z,
          );
          const color = DAMAGE_COLORS[entity.zone.damageType ?? 'chaos'];
          const rooted = entity.archetypeId === 'druid.entangling_roots';
          if (!blood) disc.material = this.material(color, rooted ? 0.14 : 0.42, false);
          disc.isPickable = false;
          if (rooted) {
            disc.alphaIndex = 0;
            this.roots.set(entity.id, { mesh: growRoots(disc, radius), start: snapshot.tick });
          }
          this.zones.set(entity.id, disc);
        }
      }
      if (entity.kind === 'destructible' && entity.destructible?.broken) {
        const meshes = this.destructibleMeshes.get(
          `placement:${entity.destructible ? extractPlacementId(entity.id) : ''}`,
        );
        for (const mesh of meshes ?? []) mesh.setEnabled(false);
      }
    }

    for (const [id, entry] of [...this.rigs.entries()]) {
      if (present.has(id)) continue;
      entry.departing ??= this.previousById.get(id);
    }
    for (const [id, projectile] of [...this.projectiles.entries()]) {
      if (present.has(id)) continue;
      projectile.mesh.dispose();
      this.projectiles.delete(id);
    }
    for (const [id, mesh] of [...this.zones.entries()]) {
      if (present.has(id)) continue;
      mesh.dispose();
      this.zones.delete(id);
      this.hazards.delete(id);
      this.bloodZones.delete(id);
      this.roots.delete(id);
    }
  }

  characterIdFor(entity: EntitySnapshot): string {
    if (entity.form) return `druid-${entity.form}`;
    if (entity.kind === 'summon') return 'abyss-wisp';
    if (entity.kind === 'mob')
      return this.options.catalog.mobs[entity.archetypeId]?.characterId ?? entity.archetypeId;
    return entity.archetypeId;
  }

  heldWeapon(entity: EntitySnapshot) {
    if (entity.kind !== 'player' || entity.form || entity.locomotion === 'dodge') return;
    const basic =
      this.options.basicSkillId ?? this.options.catalog.classes[entity.archetypeId]?.basicSkillId;
    return weaponForSkill(entity.action?.actionId) ?? weaponForSkill(basic);
  }

  /** Present a sampled pose on an isolated paused scene, including packed actors. */
  poseCharacter(character: string, pose: readonly ReadonlyCharacterPartPose[], phase: number) {
    for (const [id, entry] of this.rigs) {
      if (entry.archetypeId !== character) continue;
      const entity = this.currentById.get(id);
      if (!entity) continue;
      if (entry.packed) entry.packed.batch.applyPose(entry.packed.handle, pose);
      else {
        entry.rig.applyPose(pose);
        const facing = entity.pose.facing;
        entry.weapon?.update(
          this.heldWeapon(entity),
          entry.rig,
          Math.atan2(facing.x, facing.z),
          phase,
        );
      }
    }
    for (const batch of this.batchEntities.keys()) batch.sync();
    this.scene.render();
  }

  private prepareCharacter(id: string): void {
    if (this.attemptedCharacters.has(id) || !Object.hasOwn(this.options.characterRecipes, id)) return;
    this.attemptedCharacters.add(id);
    try {
      this.library.load(id, this.options.characterRecipes[id]);
    } catch (error) {
      console.warn(`[renderer] character '${id}' unavailable`, error);
    }
  }

  private prepareCharactersAtIdle(): void {
    if (!this.deferredCharacters.length || this.idleCharacterTask !== undefined ||
        typeof window.requestIdleCallback !== 'function') return;
    const inBattle = () => this.current?.entities.some(entity =>
      (entity.kind === 'mob' || entity.kind === 'boss') && entity.hp > 0);
    if (!this.current || inBattle()) return;
    this.idleCharacterTask = window.requestIdleCallback(deadline => {
      this.idleCharacterTask = undefined;
      if (this.disposed || deadline.timeRemaining() < 8 || inBattle()) return;
      const id = this.deferredCharacters.shift();
      if (id) this.prepareCharacter(id);
    });
  }

  private projectileColor(entity: EntitySnapshot): Color3 {
    const skill = this.options.catalog.skills[entity.archetypeId] as SkillDefinitionV1 | undefined;
    const type = entity.projectile?.damageType ?? skill?.hit?.damage[0]?.type;
    return type ? DAMAGE_COLORS[type] : DAMAGE_COLORS.chaos;
  }

  private flightPosition(entity: EntitySnapshot): Vector3 {
    const { x, y, z } = entity.pose.position;
    const kind = missileKind(entity.archetypeId, entity.projectile?.damageType);
    const lead = kind === 'arrow' ? 0.63 : kind === 'bolt' ? 0.46 : 0;
    return new Vector3(
      x - entity.pose.facing.x * lead,
      y + this.ground(x, z) - this.floorY,
      z - entity.pose.facing.z * lead,
    );
  }

  private placeLaunch(event: Extract<CombatEvent, { kind: 'ProjectileSpawned' }>): void {
    const source =
      this.entityAt(event.sourceId) ??
      this.previousById.get(event.sourceId);
    const entry = this.rigs.get(event.sourceId);
    const projectile = this.entityAt(event.projectileId);
    const view = this.projectiles.get(event.projectileId);
    if (!source || !entry || !projectile || !view) return;

    const id = projectile.archetypeId;
    const clip = combatClip(source, entry.archetypeId, this.options.catalog.skills[id], id);
    const pose = clip && entry.animator.releasePose(clip);
    const facing = source.pose.facing;
    const yaw = Math.atan2(facing.x, facing.z);
    this.placeRig(entry, source.pose.position.x, source.pose.position.z, yaw);
    if (pose) {
      if (entry.packed) entry.packed.batch.applyPose(entry.packed.handle, pose);
      else entry.rig.applyPose(pose);
    }
    const nock = entry.rig && entry.weapon?.update(weaponForSkill(id), entry.rig, yaw, 0.5);
    let origin = nock;
    if (!origin) {
      if (entry.packed) {
        const point = new Vector3();
        const { batch, handle } = entry.packed;
        if (projectileSockets.some(socket => batch.socketPosition(handle, socket, point))) origin = point;
      } else {
        for (const id of projectileSockets) {
          const socket = entry.rig.sockets.get(id);
          if (!socket) continue;
          origin = socket.computeWorldMatrix(true).getTranslation();
          break;
        }
      }
    }
    if (!origin) return;
    view.launch = { tick: event.tick, offset: origin.subtract(this.flightPosition(projectile)) };
    if (!nock) {
      this.spawnBurst(origin.x, origin.z, this.projectileColor(projectile), 3, origin.y);
    }
  }

  private showAttackTrace(event: Extract<CombatEvent, { kind: 'ActionActivated' }>): void {
    const source =
      this.entityAt(event.actorId) ??
      this.previousById.get(event.actorId);
    const id = this.actions.get(event.actionInstanceId)?.id ?? source?.action?.actionId;
    const skill = id && this.options.catalog.skills[id];
    if (!source || !skill) return;
    const shape = weaponSkill(skill, this.options.basicSkillId).hit?.hitShape;
    if (shape?.kind !== 'arcSector') return;

    const { x, z } = source.pose.position;
    const direction = source.action?.instanceId === event.actionInstanceId
      ? source.action.direction ?? source.pose.facing
      : source.pose.facing;
    const aimAngle = Math.atan2(direction.x, direction.z);
    const beam = id === 'frost-warden.skill.beam_sweep';
    const verdict = id === 'knight.verdict';
    const whirl = id === 'knight.whirl' || (id === 'ranger.spear_sweep' && shape.angleDeg === 360);
    const cleave = id === 'knight.cleave';
    const width = cleave ? 0.42 : Math.min(0.23, shape.radius * 0.07);
    const height = this.ground(x, z) + (source.kind === 'boss' ? 0.34 : source.form ? 0.53 : 0.87);
    const path = [[], []] as [Vector3[], Vector3[]];
    const angle = (shape.angleDeg * Math.PI) / 180;
    for (let i = 0; i <= 16; i++) {
      const progress = i / 16;
      const a = aimAngle + angle * (progress - 0.5);
      if (verdict) {
        // A descending blade in the vertical plane of the manual aim.
        const sweep = progress * Math.PI * 0.5;
        for (const edge of [0, 1] as const) {
          const reach = shape.radius - (1 - edge) * 0.52 * Math.sin(progress * Math.PI);
          const distance = reach * Math.sin(sweep);
          const y = height - 0.68 + reach * 0.84 * Math.cos(sweep);
          path[edge].push(new Vector3(x + direction.x * distance, y, z + direction.z * distance));
        }
        continue;
      }
      const inner = beam ? 0 : shape.radius - width * (whirl ? 1 : Math.sin(progress * Math.PI));
      path[0].push(new Vector3(x + Math.sin(a) * inner, height, z + Math.cos(a) * inner));
      path[1].push(
        new Vector3(x + Math.sin(a) * shape.radius, height + 0.025, z + Math.cos(a) * shape.radius),
      );
    }
    const mesh = MeshBuilder.CreateRibbon(
      beam || verdict || whirl || cleave ? 'trace-' + id : 'weapon-trace',
      { pathArray: path, sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    mesh.material = this.material(
      beam ? Color3.FromHexString('#a7edff') : skill.id.startsWith('knight.')
        ? Color3.FromHexString(verdict ? '#fff5ca' : whirl ? '#ff983a' : '#ffbc4c')
        : DAMAGE_COLORS[skill.hit?.damage[0]?.type ?? 'physical'],
      verdict || whirl || cleave ? 0.88 : 0.63,
      true,
    );
    mesh.isPickable = false;
    this.attackTraces.push({ mesh, remaining: verdict || whirl || cleave ? 0.23 : 0.14 });
  }

  private releaseRig(entry: RigEntry): void {
    entry.marks?.dispose();
    if (entry.packed) {
      this.batchEntities.get(entry.packed.batch)?.delete(entry.packed.handle);
      entry.packed.batch.release(entry.packed.handle);
      return;
    }
    entry.weapon?.dispose();
    for (const mesh of collectRigMeshes(entry.rig.root)) {
      this.rigMeshes.delete(mesh);
      try {
        this.stage.removeMesh(mesh);
      } catch {
        // Shadow removal is best-effort; rig.dispose owns the actual nodes.
      }
    }
    entry.rig.dispose();
  }

  private crowdBatch(template: CharacterTemplateHandle) {
    let batches = this.crowd.get(template);
    if (batches?.length === 0) return;
    if (!batches) this.crowd.set(template, batches = []);
    const available = batches.find(batch => batch.liveCount < batch.capacity);
    if (available) return available;
    const options = { capacity: 512, highlight: hitTint, bounds: this.options.characterBounds,
      measureBounds: this.options.measureCharacterBounds };
    const batch = createPackedCharacterBatch(template.template, options);
    if (!batch) return;
    batches.push(batch);
    this.batchEntities.set(batch, new Map());
    for (const mesh of batch.meshes) {
      this.stage.addMesh(mesh, this.options.characterShadows !== false);
      this.batchMeshes.set(mesh, batch);
    }
    return batch;
  }

  private placeRig(entry: RigEntry, x: number, z: number, yaw: number) {
    entry.x = x;
    entry.z = z;
    if (entry.packed)
      entry.packed.batch.place(
        entry.packed.handle,
        x,
        this.ground(x, z),
        z,
        yaw,
        entry.packed.scale,
      );
    else {
      entry.rig.root.position.set(x, this.ground(x, z), z);
      entry.rig.root.rotation.y = yaw;
    }
  }

  attachCharacter(id: EntityId, socket: string, child: TransformNode, scale?: number, anchor?: TransformNode) {
    const entry = this.rigs.get(id);
    if (!entry) throw new RangeError(`Unknown character: ${id}`);
    return entry.packed
      ? entry.packed.batch.attach(entry.packed.handle, socket, child, scale, anchor)
      : entry.rig.attach(socket, child, scale, anchor);
  }

  pickCharacter(ray: Ray): EntityId | undefined {
    const hit = this.scene.pickWithRay(ray, mesh => mesh.isEnabled() &&
      (this.batchMeshes.has(mesh) || this.rigMeshes.has(mesh)));
    if (!hit?.hit || !hit.pickedMesh) return;
    const batch = this.batchMeshes.get(hit.pickedMesh);
    if (!batch) return this.rigMeshes.get(hit.pickedMesh);
    const handle = batch.resolvePick(hit.pickedMesh, hit.thinInstanceIndex);
    return handle === undefined ? undefined : this.batchEntities.get(batch)?.get(handle);
  }

  applyEvents(events: readonly CombatEvent[]): void {
    for (const event of events) {
      this.options.onEvent?.(event);
      if (
        event.kind === 'ActionActivated' ||
        event.kind === 'ProjectileSpawned' ||
        event.kind === 'DamageDealt'
      )
        this.cueTick = Math.max(this.cueTick, event.tick);
      switch (event.kind) {
        case 'ActionStarted':
          this.actions.set(event.actionInstanceId, { id: event.actionId, tick: event.tick });
          break;
        case 'ActionCancelled':
          this.actions.delete(event.actionInstanceId);
          break;
        case 'ActionActivated':
          this.showAttackTrace(event);
          break;
        case 'ProjectileSpawned':
          this.placeLaunch(event);
          break;
        case 'EntityDied': {
          const entry = this.rigs.get(event.entityId);
          if (entry) entry.deathRemaining = 0.6;
          break;
        }
        case 'TelegraphStarted':
          this.spawnTelegraph(event);
          break;
        case 'TelegraphEnded':
          this.removeTelegraph(event.actionInstanceId);
          break;
        case 'DamageDealt': {
          const target = this.entityAt(event.targetId) ?? this.rigs.get(event.targetId)?.departing;
          const position = target?.pose.position;
          if (!this.options.reducedMotion && this.rigs.has(event.targetId)) this.hitActors.add(event.targetId);
          if (position) {
            const pinning = this.actions.get(event.actionInstanceId)?.id === 'ranger.pinning_arrow';
            const type = event.damageTypes[0] ?? 'physical';
            if (pinning) this.spawnRing(event.tick, Color3.FromHexString('#6cfaff'), position, 0.94);
            this.spawnBurst(
              position.x,
              position.z,
              pinning ? Color3.FromHexString('#6cfaff') : DAMAGE_COLORS[type] ?? DAMAGE_COLORS.physical,
              this.options.reducedMotion ? 1 : event.critical ? 8 : 4,
            );
          }
          if (event.targetId === 'player') this.shake = Math.min(0.28, this.shake + 0.1);
          break;
        }
        case 'FormChanged':
          this.spawnRing(
            event.tick,
            Color3.FromHexString(event.form === 'wolf' ? '#80eaff' : event.form ? '#ffca78' : '#baf59c'),
            event.center,
            event.form ? 1.3 : 0.85,
          );
          break;
        case 'ComboTriggered':
          this.spawnRing(event.tick, DAMAGE_COLORS.abyss, event.center, event.radius ?? 2.6);
          break;
        case 'BossStaggered':
          this.shake = Math.min(0.4, this.shake + 0.22);
          break;
        case 'PlayerDied':
          this.shake = 0.4;
          break;
        case 'ObjectDestroyed': {
          const entity = this.entityAt(event.entityId);
          const placementId = entity ? extractPlacementId(entity.id) : '';
          for (const mesh of this.destructibleMeshes.get(`placement:${placementId}`) ?? []) {
            mesh.setEnabled(false);
          }
          break;
        }
        case 'ZoneSpawned':
          if (!this.bloodZones.has(event.zoneId) && !this.roots.has(event.zoneId))
            this.spawnRing(event.tick, DAMAGE_COLORS.chaos, event.center);
          break;
        default:
          break;
      }
    }
  }

  private entityAt(id: EntityId): EntitySnapshot | undefined {
    return this.currentById.get(id);
  }

  private groundWarning(name: string, type: DamageType, hostile: boolean,
    miasma: false | 'windup' | 'active' = false): GroundWarning {
    const ink = this.material(Color3.White(), 0.999, true);
    ink.needDepthPrePass = false;
    return new GroundWarning(name, ink, DAMAGE_COLORS[type] ?? DAMAGE_COLORS.physical, hostile,
      (x, z) => this.ground(x, z), miasma);
  }

  private spawnTelegraph(event: Extract<CombatEvent, { kind: 'TelegraphStarted' }>): void {
    this.removeTelegraph(event.actionInstanceId);
    const hostile = this.entityAt(event.sourceId)?.faction !== 'player' && event.sourceId !== 'player';
    const warning = this.groundWarning('tele:' + event.actionInstanceId, event.colorKey, hostile,
      event.telegraphId === 'telegraph-miasma' && this.entityAt(event.sourceId)?.archetypeId === 'bone-tyrant' ? 'windup' : false);
    this.telegraphs.set(event.actionInstanceId, {
      event, warning, mesh: warning.mesh, endTick: event.endTick,
    });
  }

  private removeTelegraph(id: string): void {
    const entry = this.telegraphs.get(id);
    if (!entry) return;
    entry.mesh.dispose();
    this.telegraphs.delete(id);
  }

  private spawnBurst(
    x: number,
    z: number,
    color: Color3,
    count: number,
    height = this.ground(x, z) + 0.8,
  ): void {
    if (this.options.quality === 'low') count = Math.min(count, 2);
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 70) break;
      const mesh = MeshBuilder.CreateSphere(
        'hit-spark',
        { diameter: 0.12, segments: 4 },
        this.scene,
      );
      mesh.material = this.material(color, 0.9, true);
      mesh.position.set(x, height, z);
      mesh.isPickable = false;
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.renderTime;
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * 1.8,
        vz: Math.sin(angle) * 1.8,
        vy: 2.2 + (i % 3) * 0.4,
        life: 0.28,
        maxLife: 0.28,
      });
    }
  }

  private spawnRing(tick: Tick, color: Color3, point?: Vec2, burstRadius?: number): void {
    if (!burstRadius && this.particles.length > 64) return;
    const mesh = MeshBuilder.CreateTorus(
      'combo-ring',
      { diameter: burstRadius ? 2 : 0.6, thickness: burstRadius ? 0.055 : 0.08, tessellation: 32 },
      this.scene,
    );
    mesh.material = this.material(color, 0.7, true);
    const target = this.currentById.get('player');
    mesh.position.set(
      point?.x ?? target?.pose.position.x ?? 0,
      this.ground(
        point?.x ?? target?.pose.position.x ?? 0,
        point?.z ?? target?.pose.position.z ?? 0,
      ) + 0.6,
      point?.z ?? target?.pose.position.z ?? 0,
    );
    mesh.isPickable = false;
    if (burstRadius) {
      mesh.position.y -= 0.4;
      mesh.scaling.setAll(this.options.reducedMotion ? burstRadius : 0.35);
    }
    this.particles.push({ mesh, vx: 0, vz: 0, vy: 0, life: 0.35, maxLife: 0.35, burstRadius });
    void tick;
  }

  screenToWorld(clientX: number, clientY: number): Vec2 | null {
    const point = this.projectToGround(clientX, clientY);
    if (point) this.lastAim = point;
    return point;
  }

  /** Pick a ground position without moving the player's aim. */
  projectToGround(clientX: number, clientY: number): Vec2 | null {
    const rect = this.options.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * this.engine.getRenderWidth();
    const y = ((clientY - rect.top) / rect.height) * this.engine.getRenderHeight();
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    // Intersect each ramp plane with the pointer ray, clipping hits to the slab.
    if (this.terraces) {
      let nearest = Infinity;
      let hit: Vec2 | null = null;
      for (const t of this.activeFloor!.floor.tiles) {
        const slope = (t.to - t.from) / (t.axis === 'x' ? t.width : t.depth);
        const distance =
          ((t.from + t.to) / 2 + slope * (ray.origin[t.axis] - t[t.axis]) - ray.origin.y) /
          (ray.direction.y - slope * ray.direction[t.axis]);
        if (!Number.isFinite(distance) || distance < 0 || distance >= nearest) continue;
        const { x, z } = ray.origin.add(ray.direction.scale(distance));
        if (Math.abs(x - t.x) > t.width / 2 || Math.abs(z - t.z) > t.depth / 2) continue;
        nearest = distance;
        hit = { x, z };
      }
      if (hit) return hit;
    }
    const plane = new Plane(0, 1, 0, -(this.terraces ? this.camera.target.y : this.floorY));
    const distance = ray.intersectsPlane(plane);
    if (distance === null || !Number.isFinite(distance)) return null;
    const point = ray.origin.add(ray.direction.scale(distance));
    return { x: point.x, z: point.z };
  }

  setAimMarker(point: Vec2 | null, blocked = false): void {
    if (!point) {
      this.aimMarker?.setEnabled(false);
      return;
    }
    if (!this.aimMarker) {
      this.aimMarker = MeshBuilder.CreateTorus(
        'aim-marker',
        { diameter: 0.5, thickness: 0.04, tessellation: 24 },
        this.scene,
      );
      this.aimMarker.material = this.material(Color3.FromHexString('#d7c7a8'), 0.8, true);
      this.aimMarker.isPickable = false;
    }
    if (blocked && !this.blockedAim) {
      this.blockedAim = MeshBuilder.CreateBox(
        'blocked-aim',
        { width: 0.68, height: 0.055, depth: 0.08 },
        this.scene,
      );
      this.blockedAim.rotation.y = Math.PI / 4;
      this.blockedAim.parent = this.aimMarker;
      this.blockedAim.isPickable = false;
      this.blockedAim.material = this.material(Color3.FromHexString('#ff533f'), 1, true);
    }
    if (this.blockedAim) {
      this.blockedAim.setEnabled(blocked);
      if (blocked) this.aimMarker.material = this.blockedAim.material;
      else if (this.aimMarker.material === this.blockedAim.material)
        this.aimMarker.material = this.material(Color3.FromHexString('#d7c7a8'), 0.8, true);
    }
    this.aimMarker.setEnabled(true);
    this.aimMarker.position.set(point.x, this.ground(point.x, point.z) + 0.03, point.z);
  }

  getAimPoint(): Vec2 | null {
    return this.lastAim;
  }

  render(paused = false): void {
    if (this.disposed) return;
    const frameStarted = this.options.diagnostics ? performance.now() : 0;
    const dt = paused ? 0 : Math.min(0.05, this.engine.getDeltaTime() / 1000);
    if (this.options.reducedMotion) this.shake = 0;
    this.renderTime += dt;
    if (!this.options.reducedMotion) this.activeFloor?.animate(this.renderTime);
    const interpolated =
      this.previous && !paused
        ? Math.min(
            1,
            (performance.now() - this.snapshotAt) /
              ((Math.max(1, (this.current?.tick ?? 0) - this.previous.tick) * 1000) / SIM_HZ),
          )
        : 1;
    // Ranked updates contain several simulation ticks. Catch up to the latest
    // contact in the batch so the visible release cannot lag behind its sound.
    const span = Math.max(1, (this.current?.tick ?? 0) - (this.previous?.tick ?? 0));
    const cueAlpha = (this.cueTick - (this.previous?.tick ?? 0)) / span;
    const alpha = Math.min(1, Math.max(interpolated, cueAlpha));
    this.updateRigs(dt, alpha);
    const rigDone = this.options.diagnostics ? performance.now() : 0;
    this.updateEffects(dt, alpha);
    this.updateCamera(dt);
    if (this.overview || this.overviewPins.length) this.markObjectives();
    if (this.pavingProbeTarget) {
      this.camera.target.x = this.pavingProbeTarget.x;
      this.camera.target.z = this.pavingProbeTarget.z;
    }
    this.paving?.update(this.camera, this.camera.target);
    if (this.foregroundWalls.length) this.updateForegroundWalls(paused ? 1 : Math.min(1, dt * 12));
    this.updateGate();
    this.updateTelegraphs();
    const effectsDone = this.options.diagnostics ? performance.now() : 0;
    for (const batch of this.batchEntities.keys()) batch.sync();
    const uploadDone = this.options.diagnostics ? performance.now() : 0;
    this.vfxPeak = Math.max(this.vfxPeak, this.particles.length);
    this.scene.render();
    const sceneDone = this.options.diagnostics ? performance.now() : 0;
    this.prepareCharactersAtIdle();
    if (this.options.diagnostics) {
      this.renderCpuMs = performance.now() - frameStarted;
      this.renderPhases = {
        rigsMs: rigDone - frameStarted,
        effectsMs: effectsDone - rigDone,
        uploadMs: uploadDone - effectsDone,
        sceneMs: sceneDone - uploadDone,
      };
    }
  }

  private updateRigs(dt: number, alpha: number): void {
    if (!this.current) return;
    const previous = this.previous;
    for (const [id, entry] of this.rigs) {
      const current = this.currentById.get(id);
      const dying = entry.deathRemaining !== undefined;
      const entity = current ?? entry.departing;
      if (!entity || (!current && !dying) || (entry.deathRemaining ?? 1) <= 0) {
        this.releaseRig(entry);
        this.rigs.delete(id);
        this.hitActors.delete(id);
        continue;
      }
      if (dying) entry.deathRemaining! -= dt;
      const prior = this.previousById.get(id);
      const before =
        prior &&
        Math.hypot(
          prior.pose.position.x - entity.pose.position.x,
          prior.pose.position.z - entity.pose.position.z,
        ) < 2
          ? prior
          : undefined;
      const x = before
        ? before.pose.position.x + (entity.pose.position.x - before.pose.position.x) * alpha
        : entity.pose.position.x;
      const z = before
        ? before.pose.position.z + (entity.pose.position.z - before.pose.position.z) * alpha
        : entity.pose.position.z;
      const distance = Math.hypot(x - entry.x, z - entry.z);
      const facing = Math.atan2(entity.pose.facing.x, entity.pose.facing.z);
      this.placeRig(entry, x, z, facing);
      const marks = !dying && current?.statusStacks?.bloodMark;
      if (marks) {
        entry.marks ??= new BloodMarks(
          this.scene,
          this.material(Color3.FromHexString('#230e20'), 1, true),
          this.material(Color3.FromHexString('#be96a6'), 1, true),
          this.material(Color3.FromHexString('#ff536c'), 1, true),
        );
        const scale = Math.max(0.75, (this.viewHeight * 34) / Math.max(1, this.options.canvas.clientHeight));
        entry.marks.update(marks, x, this.ground(x, z) + (entity.kind === 'boss' ? 3.8 : 2.35), z, scale);
      } else if (entry.marks) {
        entry.marks.dispose();
        delete entry.marks;
      }
      let animationDt = dt;
      let animationDistance = dt && distance < 0.8 ? distance : 0;
      if (this.options.animationRateHz && !dying) {
        const rate = this.options.animationRateHz(entity);
        if (rate === 0) continue;
        if (Number.isFinite(rate) && rate > 0) {
          entry.animationElapsed = (entry.animationElapsed ?? 0) + dt;
          entry.animationDistance = (entry.animationDistance ?? 0) + animationDistance;
          if (entry.animationElapsed < 1 / rate && !this.hitActors.has(id)) continue;
          animationDt = entry.animationElapsed;
          animationDistance = entry.animationDistance;
          entry.animationElapsed = entry.animationDistance = 0;
        }
      }

      const tick = this.current.tick;
      const renderTick = before && previous ? previous.tick + (tick - previous.tick) * alpha : tick;
      const rollSeconds =
        entity.dodgeStartTick === undefined
          ? undefined
          : Math.max(0, (renderTick - entity.dodgeStartTick) / SIM_HZ);
      const animationState = dying
        ? { hp: 0, locomotion: 'idle' as const, action: undefined }
        : entity;
      const frame = entry.animator.advance(animationState, animationDt, {
        distance: animationDistance,
        rollSeconds,
        renderTick,
        actionClip:
          entity.action &&
          combatClip(
            entity,
            entry.archetypeId,
            this.options.catalog.skills[entity.action.actionId],
            entity.action.actionId,
          ),
        hit: this.hitActors.delete(id),
      }, this.options.reuseAnimationPose ?? false);
      if (entry.packed) entry.packed.batch.applyPose(entry.packed.handle, frame.pose);
      else {
        entry.rig.applyPose(frame.pose);
        if (entry.weapon) {
          const basic =
            this.options.basicSkillId ?? this.options.catalog.classes[entity.archetypeId]?.basicSkillId;
          const held = weaponForSkill(entity.action?.actionId) ?? weaponForSkill(basic);
          const phase =
            frame.actionInstanceId && entity.action ? combatClipTime(entity.action, renderTick) : 1;
          const yaw = facing + (entity.action?.actionId === 'ranger.spear_sweep'
            ? (Math.min(1, phase / 0.68) - 0.5) * (basic === 'ranger.basic_spear' ? Math.PI * 2 : 2.8) : 0);
          entry.weapon.update(
            dying ? undefined : held,
            entry.rig,
            yaw,
            phase,
            this.renderTime,
            this.options.reducedMotion,
            entity.locomotion === 'dodge',
          );
        }
      }
      if (frame.hurt !== entry.hurtTint) {
        if (entry.packed) entry.packed.batch.setHighlighted(entry.packed.handle, frame.hurt);
        else if (frame.hurt) entry.rig.setMaterialOverrides(hitTint);
        else entry.rig.clearMaterialOverrides();
        entry.hurtTint = frame.hurt;
      }
    }
  }

  private updateEffects(dt: number, alpha: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i]!;
      particle.life -= dt;
      if (particle.life <= 0) {
        particle.mesh.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      if (particle.burstRadius) {
        const t = 1 - particle.life / particle.maxLife;
        const progress = this.options.reducedMotion ? 1 : 1 - (1 - t) ** 3;
        particle.mesh.scaling.setAll(0.35 + (particle.burstRadius - 0.35) * progress);
        particle.mesh.visibility = 1 - t ** 3;
        continue;
      }
      particle.mesh.position.x += particle.vx * dt;
      particle.mesh.position.z += particle.vz * dt;
      particle.mesh.position.y += particle.vy * dt;
      particle.vy -= 9 * dt;
      const scale = Math.max(0.05, particle.life / particle.maxLife);
      particle.mesh.scaling.setAll(scale);
    }
    for (let i = this.attackTraces.length - 1; i >= 0; i--) {
      const trace = this.attackTraces[i]!;
      trace.remaining -= dt;
      if (trace.remaining <= 0) {
        trace.mesh.dispose();
        this.attackTraces.splice(i, 1);
      } else trace.mesh.visibility = Math.min(1, trace.remaining / 0.07);
    }
    if (this.current) {
      const previousTick = this.previous?.tick ?? this.current.tick;
      const renderTick = previousTick + (this.current.tick - previousTick) * alpha;
      for (const entity of this.current.entities) {
        if (entity.zone) {
          const hazard = this.hazards.get(entity.id);
          if (hazard) {
            const { nextPulseTick, intervalTicks, remainingTicks, radius } = entity.zone;
            const tick = this.current.tick;
            const progress = nextPulseTick !== undefined && nextPulseTick <= tick + remainingTicks
              ? warningProgress(tick, nextPulseTick - intervalTicks, nextPulseTick) : 0;
            hazard.update(tick, entity.pose.position, radius, progress);
            const left = (nextPulseTick ?? tick) - tick;
            hazard.countdown(left <= remainingTicks ? left : 0, 2.55, this.warningLabels, true);
          }
          const root = this.roots.get(entity.id);
          if (root && !this.options.reducedMotion) {
            const age = Math.max(0, renderTick - root.start);
            const left = entity.zone.remainingTicks + this.current.tick - renderTick;
            const pulse = Math.cos(2 * Math.PI * left / Math.max(1, entity.zone.intervalTicks));
            root.mesh.scaling.y = Math.max(0.03, Math.min(1, age / 10, left / 12)) * (1 + pulse * 0.12);
          }
          const blood = this.bloodZones.get(entity.id);
          if (blood) {
            this.sigils.update(
              blood,
              entity.zone.remainingTicks + this.current.tick - renderTick,
              entity.zone.intervalTicks,
              this.options.reducedMotion,
            );
          }
        }
        if (!entity.projectile) continue;
        const view = this.projectiles.get(entity.id);
        if (!view) continue;
        const prior = this.previousById.get(entity.id);
        const logical = this.flightPosition(entity);
        if (prior) Vector3.LerpToRef(this.flightPosition(prior), logical, alpha, logical);
        view.mesh.setEnabled(!view.launch || renderTick >= view.launch.tick);
        if (view.launch) {
          const age = Math.max(0, renderTick - view.launch.tick);
          logical.addInPlace(view.launch.offset.scale(Math.max(0, 1 - age / 9)));
          if (age >= 9) view.launch = undefined;
        }
        view.mesh.position.copyFrom(logical);
        view.mesh.rotation.y = Math.atan2(entity.pose.facing.x, entity.pose.facing.z);
      }
      for (const [id, cue] of this.actions)
        if (this.current.tick - cue.tick > SIM_HZ * 8) this.actions.delete(id);
    }
  }

  private updateCamera(dt: number): void {
    const player = this.current?.entities.find((entity) => entity.kind === 'player');
    if (player) {
      this.lightNear?.(player.pose.position);
      const ground = this.ground(player.pose.position.x, player.pose.position.z);
      this.cosmetic?.position.set(
        player.pose.position.x + Math.cos(this.renderTime) * 0.9,
        ground + 1.1 + Math.sin(this.renderTime * 2) * 0.12,
        player.pose.position.z + Math.sin(this.renderTime) * 0.9,
      );
      this.playerLight?.position.set(player.pose.position.x, ground + 2.1, player.pose.position.z);
      const target = this.camera.target;
      if (this.overview) {
        const { minX, maxX, minZ, maxZ } =
          this.activeFloor?.floor.bounds ?? this.options.dungeon.bounds;
        const floor = this.activeFloor!.floor;
        target.set((minX + maxX) / 2, floor.base, (minZ + maxZ) / 2);
        return;
      }
      const lerp = this.terraces ? Math.min(1, dt * 11) : Math.min(1, dt * 7);
      if (this.terraces) target.y += (ground - target.y) * lerp;
      target.x += (this.cameraFocusX(player.pose.position.x) - target.x) * lerp;
      target.z += (player.pose.position.z - target.z) * lerp;
    }
    if (this.shake > 0.001) {
      this.shake *= Math.pow(0.02, dt);
      const t = this.renderTime * 60;
      this.camera.target.x += Math.sin(t) * this.shake * 0.09;
      this.camera.target.z += Math.cos(t * 1.3) * this.shake * 0.09;
    }
  }

  private cameraFocusX(playerX: number): number {
    if (this.terraces) return playerX;
    const approach = this.options.dungeon.exploration?.bossApproach;
    if (this.location === 'court' && playerX > 17)
      return playerX + Math.min(2.3, (playerX - 17) * 0.45);
    return approach ? playerX + Math.max(0, Math.min(3, approach.x - playerX)) : playerX;
  }

  private updateGate(): void {
    const boss = this.current?.entities.some((entity) => entity.kind === 'boss' && entity.hp > 0);
    const closed = this.current?.arenaGateClosed ?? this.current?.exploration?.arenaGateClosed ?? Boolean(boss);
    const here = !this.activeFloor || this.activeFloor.floor.index === this.floors.length - 1;
    for (const mesh of this.gateMeshes) mesh.setEnabled(here && closed);
    this.exitBeacon?.setEnabled(Boolean(this.current?.expedition?.exitUnlocked));
  }

  private updateForegroundWalls(blend: number): void {
    const position = this.rigs.get('player')?.rig?.root.position;
    if (!position) return;
    const camera = this.camera;
    const direction = new Vector3(
      Math.cos(camera.alpha) * Math.sin(camera.beta),
      Math.cos(camera.beta),
      Math.sin(camera.alpha) * Math.sin(camera.beta),
    );
    const rays = [
      new Ray(position.add(new Vector3(0, 0.77, 0)), direction, 14),
      new Ray(position.add(new Vector3(-0.26, 0.42, 0.26)), direction, 14),
      new Ray(position.add(new Vector3(0.26, 0.42, -0.26)), direction, 14),
    ];
    for (const entity of this.current?.entities ?? []) {
      if ((entity.kind !== 'mob' && entity.kind !== 'boss') || entity.hp <= 0) continue;
      const { x, z } = entity.pose.position;
      const dx = x - position.x,
        dz = z - position.z;
      // Only the nearby fight needs cutaways. Distant rooms retain their silhouettes.
      if (dx * dx + dz * dz > 121) continue;
      rays.push(
        new Ray(
          new Vector3(x, this.floorY + (entity.kind === 'boss' ? 1.65 : 0.86), z),
          direction,
          10,
        ),
      );
    }
    for (const { body, cap } of this.foregroundWalls) {
      if (body.isDisposed() || !body.isEnabled()) continue;
      const { minimumWorld, maximumWorld } = body.getBoundingInfo().boundingBox;
      const target = rays.some((ray) => {
        // intersectsBoxMinMax tests an infinite ray. Cull structures beyond the
        // cutaway band first, including detached geometry behind the camera.
        if (minimumWorld.y > ray.origin.y + direction.y * ray.length) return false;
        if (
          Math.max(0, minimumWorld.x - ray.origin.x, ray.origin.x - maximumWorld.x) > ray.length ||
          Math.max(0, minimumWorld.z - ray.origin.z, ray.origin.z - maximumWorld.z) > ray.length
        )
          return false;
        return ray.intersectsBoxMinMax(minimumWorld, maximumWorld);
      })
        ? 0.26
        : 1;
      body.visibility += (target - body.visibility) * blend;
      if (Math.abs(body.visibility - target) < 0.005) body.visibility = target;
      if (cap) cap.visibility = body.visibility;
    }
  }

  private updateTelegraphs(): void {
    const tick = this.current?.tick ?? 0;
    for (const [id, entry] of [...this.telegraphs.entries()]) {
      if (tick >= entry.endTick) {
        this.removeTelegraph(id);
        continue;
      }
      const source = this.entityAt(entry.event.sourceId);
      const action = source?.action;
      const center =
        entry.event.followCaster && source
          ? source.pose.position
          : action?.instanceId === id
            ? action.aimPoint
            : entry.event.center;
      const direction = (action?.instanceId === id ? action.direction : undefined) ??
        entry.event.direction ??
        source?.pose.facing ?? { x: 0, z: 1 };
      entry.warning.update(tick, center, entry.event.radius,
        warningProgress(tick, entry.event.tick, entry.endTick),
        entry.event.shape === 'sector' ? entry.event.angleDeg : 360, direction,
        action?.instanceId === id ? action.trajectories : undefined,
        action?.instanceId === id ? action.shardExit : undefined);
      const height = entry.event.followCaster && source?.kind === 'boss' ? 4.15 : 2.55;
      entry.warning.countdown(entry.endTick - tick, height, this.warningLabels, entry.event.walkOut);
    }
  }

  getHudEntity(id: EntityId): EntitySnapshot | undefined {
    return this.entityAt(id);
  }

  stageIvPackedBatches() {
    return [...this.batchEntities.keys()].map(batch => ({ ...batch.stats(),
      capacity: batch.capacity, meshes: batch.meshes.length,
      matrixCapacityBytes: batch.capacity * batch.meshes.length * 64,
      bounds: 'boundsStats' in batch && typeof batch.boundsStats === 'function' ? batch.boundsStats() : null }));
  }

  stageIvShaderDefines() {
    return this.shaderDefineReuse ? { ...this.shaderDefineReuse.stats } : null;
  }

  stageIvPavingCamera(target: Vec2) {
    this.pavingProbeTarget = target;
  }

  stageIvPavingStatus() {
    return this.paving?.stats() ?? null;
  }

  stats(): {
    rigs: number;
    meshes: number;
    materials: number;
    particles: number;
    characterLiveInstances: number;
    packedRigs: number;
    packedBatches: number;
    renderPhases: RenderPhases | null;
    renderCpuMs: number | null;
    gpuFrameMs: number | null;
    fps: number;
    spawnedVfxPeak: number;
    sourceAssetBytes: number;
    disposedAssetsCount: number;
  } {
    const live = this.library.liveInstancesTotal();
    const gpu = this.instrumentation?.gpuFrameTimeCounter;
    return {
      renderCpuMs: this.renderCpuMs,
      gpuFrameMs: gpu && gpu.count > 0 ? gpu.current / 1e6 : null,
      fps: this.engine.getFps(),
      spawnedVfxPeak: this.vfxPeak,
      sourceAssetBytes: this.sourceAssetBytes,
      disposedAssetsCount: this.disposedAssetCount,
      rigs: this.rigs.size,
      meshes: this.scene.meshes.length,
      materials: this.scene.materials.length,
      particles: this.particles.length,
      characterLiveInstances: live,
      packedRigs: [...this.batchEntities.values()].reduce((count, batch) => count + batch.size, 0),
      packedBatches: this.batchEntities.size,
      renderPhases: this.renderPhases,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.idleCharacterTask !== undefined) window.cancelIdleCallback(this.idleCharacterTask);
    this.disposedAssetCount =
      this.scene.meshes.length +
      this.scene.geometries.length +
      this.scene.materials.length +
      this.scene.textures.length;
    this.instrumentation?.dispose();
    this.instrumentation = null;
    for (const entry of this.rigs.values()) this.releaseRig(entry);
    this.rigs.clear();
    for (const batch of this.batchEntities.keys()) batch.dispose();
    this.batchEntities.clear();
    this.crowd.clear();
    this.currentById.clear();
    this.previousById.clear();
    this.current = this.previous = null;
    for (const projectile of this.projectiles.values()) projectile.mesh.dispose();
    this.projectiles.clear();
    for (const mesh of this.zones.values()) mesh.dispose();
    this.zones.clear();
    this.hazards.clear();
    for (const label of this.warningLabels.values()) label.dispose(false, true);
    this.warningLabels.clear();
    this.bloodZones.clear();
    this.roots.clear();
    this.sigils.dispose();
    for (const entry of this.telegraphs.values()) entry.mesh.dispose();
    this.telegraphs.clear();
    for (const mesh of this.destructibleMeshes.values()) for (const m of mesh) m.dispose();
    this.destructibleMeshes.clear();
    for (const particle of this.particles) particle.mesh.dispose();
    this.particles.length = 0;
    for (const trace of this.attackTraces) trace.mesh.dispose();
    this.attackTraces.length = 0;
    this.actions.clear();
    this.hitActors.clear();
    this.prefabs.dispose();
    this.paving?.close();
    this.library.dispose();
    this.cosmetic?.dispose();
    this.cosmetic = null;
    this.aimMarker?.dispose();
    this.aimMarker = null;
    this.blockedAim = null;
    for (const material of this.materialCache.values()) material.dispose();
    this.materialCache.clear();
    this.shaderDefineReuse?.clear();
    this.stage.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}

function extractPlacementId(entityId: string): string {
  const prefix = 'destructible_';
  return entityId.startsWith(prefix) ? entityId.slice(prefix.length) : entityId;
}
