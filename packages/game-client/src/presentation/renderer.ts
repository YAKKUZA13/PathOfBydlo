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
import '@babylonjs/core/Culling/ray.js';
import { createVoxelStage, collectRigMeshes, type CharacterInstance } from '@voxkera/voxel-babylon';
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
import { CharacterLibrary } from './characters';
import type { CharacterPresentationAnimator } from './animation';
import { PrefabMeshCache } from './prefabs';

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

export interface GameRendererOptions {
  readonly diagnostics?: boolean;
  readonly reducedMotion?: boolean;
  readonly cosmeticId?: string;
  readonly canvas: HTMLCanvasElement;
  readonly catalog: ContentCatalog;
  readonly dungeon: CompiledDungeon;
  readonly characterRecipes: Readonly<Record<string, unknown>>;
  readonly quality?: 'high' | 'low';
  readonly onEvent?: (event: CombatEvent) => void;
}

interface RigEntry {
  rig: CharacterInstance;
  archetypeId: string;
  animator: CharacterPresentationAnimator;
  hurtTint: boolean;
}

interface EffectParticle {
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
  kind: 'circle' | 'sector' | 'ring' | 'line';
}

/**
 * Voxkera-Babylon presentation adapter. It consumes snapshots and events and
 * never writes back into the simulation (COMBAT_SYSTEM В§15.3/В§15.4).
 */
export class GameRenderer {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  private readonly stage: ReturnType<typeof createVoxelStage>;
  private readonly library: CharacterLibrary;
  private readonly prefabs = new PrefabMeshCache();
  private readonly rigs = new Map<EntityId, RigEntry>();
  private readonly projectiles = new Map<EntityId, Mesh>();
  private readonly zones = new Map<EntityId, Mesh>();
  private readonly telegraphs = new Map<string, TelegraphEntry>();
  private readonly destructibleMeshes = new Map<string, Mesh[]>();
  private readonly particles: EffectParticle[] = [];
  private readonly materialCache = new Map<string, StandardMaterial>();
  private readonly options: GameRendererOptions;
  private instrumentation: EngineInstrumentation | null = null;
  private renderCpuMs: number | null = null;
  private vfxPeak = 0;
  private disposedAssetCount = 0;
  private readonly sourceAssetBytes: number;

  private previous: FrameSnapshot | null = null;
  private current: FrameSnapshot | null = null;
  private snapshotAt = 0;
  private renderTime = 0;
  private shake = 0;
  private gateMesh: Mesh | null = null;
  private gateMeshes: Mesh[] = [];
  private aimMarker: Mesh | null = null;
  private cosmetic: Mesh | null = null;
  private floorY: number;
  private viewHeight = 15;
  private disposed = false;
  private lastAim: Vec2 | null = null;
  private playerLight: ReturnType<ReturnType<typeof createVoxelStage>['addPointLight']> | null =
    null;

  private constructor(options: GameRendererOptions) {
    this.options = options;
    this.sourceAssetBytes = new TextEncoder().encode(
      JSON.stringify({ characters: options.characterRecipes, prefabs: options.catalog.prefabs }),
    ).byteLength;
    this.engine = new Engine(options.canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    if (options.diagnostics) {
      this.instrumentation = new EngineInstrumentation(this.engine);
      this.instrumentation.captureGPUFrameTime = true;
    }
    this.scene.clearColor = new Color4(0.055, 0.045, 0.075, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.007;
    this.scene.fogColor = new Color3(0.06, 0.05, 0.08);
    this.floorY = options.dungeon.floorY;
    this.camera = new ArcRotateCamera(
      'arpg-camera',
      -Math.PI / 4,
      0.94,
      26,
      new Vector3(options.dungeon.spawn.x, 0, options.dungeon.spawn.z),
      this.scene,
    );
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 120;
    this.camera.inputs.clear();
    this.stage = createVoxelStage(this.scene, this.camera, {
      viewHeight: 15,
      shadowMapSize: options.quality === 'low' ? 512 : 1024,
      fillIntensity: 0.72,
      keyIntensity: 0.88,
      glowIntensity: options.quality === 'low' ? 0 : 0.45,
    });
    this.stage.fill.diffuse.set(0.66, 0.6, 0.76);
    this.stage.fill.groundColor.set(0.12, 0.1, 0.16);
    this.library = new CharacterLibrary(this.scene);
    for (const [id, recipe] of Object.entries(options.characterRecipes)) {
      try {
        this.library.load(id, recipe);
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn(`[renderer] character '${id}' unavailable`, error);
      }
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

  private material(color: Color3, alpha = 1, emissive = false): StandardMaterial {
    const key = `${color.toHexString()}:${alpha}:${emissive}`;
    const cached = this.materialCache.get(key);
    if (cached) return cached;
    const material = new StandardMaterial(`mat:${key}`, this.scene);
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

    const floor = MeshBuilder.CreateBox('floor', { width, height: 0.4, depth }, this.scene);
    floor.position.set(centerX, this.floorY - 0.22, centerZ);
    floor.material = this.material(Color3.FromHexString('#251e2c'));
    floor.receiveShadows = true;
    this.stage.addMesh(floor, false);

    const gridMaterial = this.material(Color3.FromHexString('#3a3046'));
    for (let x = bounds.minX; x <= bounds.maxX; x += 2) {
      const line = MeshBuilder.CreateBox(
        `grid-x-${x}`,
        { width: 0.03, height: 0.01, depth },
        this.scene,
      );
      line.position.set(x, this.floorY + 0.005, centerZ);
      line.material = gridMaterial;
      line.isPickable = false;
    }
    for (let z = bounds.minZ; z <= bounds.maxZ; z += 2) {
      const line = MeshBuilder.CreateBox(
        `grid-z-${z}`,
        { width, height: 0.01, depth: 0.03 },
        this.scene,
      );
      line.position.set(centerX, this.floorY + 0.006, z);
      line.material = gridMaterial;
      line.isPickable = false;
    }

    // Spawn dais: a surveyor's seal cut into the floor.
    const dais = MeshBuilder.CreateCylinder(
      'spawn-dais',
      { diameter: 4.4, height: 0.04, tessellation: 48 },
      this.scene,
    );
    dais.position.set(dungeon.spawn.x, this.floorY + 0.015, dungeon.spawn.z);
    dais.material = this.material(Color3.FromHexString('#33283c'), 1);
    dais.isPickable = false;
    const daisRing = MeshBuilder.CreateTorus(
      'spawn-dais-ring',
      { diameter: 4.4, thickness: 0.06, tessellation: 48 },
      this.scene,
    );
    daisRing.position.set(dungeon.spawn.x, this.floorY + 0.03, dungeon.spawn.z);
    daisRing.material = this.material(Color3.FromHexString('#8a5a35'), 1, true);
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
      candle.material = this.material(Color3.FromHexString('#ffb066'), 1, true);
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
      disc.material = this.material(Color3.FromHexString('#2b1d28'), 1);
      disc.isPickable = false;
      const ring = MeshBuilder.CreateTorus(
        `arena-ring:${arena.id}`,
        { diameter: arena.radius * 2, thickness: 0.12, tessellation: 64 },
        this.scene,
      );
      ring.position.set(arena.x, this.floorY + 0.02, arena.z);
      ring.material = this.material(Color3.FromHexString('#8f3b3b'), 1, true);
      ring.isPickable = false;
      this.stage.addMesh(ring, false);
    }

    const template = this.options.catalog.templates[dungeon.templateId];
    if (template) {
      const wallMaterial = this.material(Color3.FromHexString('#3b3247'));
      const trimMaterial = this.material(Color3.FromHexString('#6a5334'));
      for (const wall of template.fixedWalls) {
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
      }
      for (const gate of template.arenaGates) {
        const mesh = MeshBuilder.CreateBox(
          `gate:${gate.arenaId}`,
          { width: gate.width, height: gate.height, depth: gate.depth },
          this.scene,
        );
        mesh.position.set(gate.x, this.floorY + gate.height / 2, gate.z);
        mesh.material = this.material(Color3.FromHexString('#3a1622'), 0.24, false);
        mesh.isPickable = false;
        mesh.setEnabled(false);
        const bars: Mesh[] = [];
        for (let i = 0; i < 8; i++) {
          const t = i / 7;
          const bar = MeshBuilder.CreateBox(
            `gate-bar-${i}`,
            { width: 0.09, height: gate.height, depth: 0.09 },
            this.scene,
          );
          bar.position.set(
            gate.x,
            this.floorY + gate.height / 2,
            gate.z - gate.depth / 2 + gate.depth * t,
          );
          bar.material = this.material(Color3.FromHexString('#b04a5a'), 0.85, true);
          bar.isPickable = false;
          bar.setEnabled(false);
          bars.push(bar);
        }
        this.gateMeshes = [mesh, ...bars];
      }
    }

    for (const obstacle of dungeon.obstacles) {
      if (obstacle.placementId.startsWith('fixed:')) continue;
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
      if (obstacle.destructible) {
        const list = this.destructibleMeshes.get(obstacle.id) ?? [];
        list.push(mesh);
        this.destructibleMeshes.set(obstacle.id, list);
      }
    }
  }

  resize(): void {
    this.engine.resize();
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    this.camera.orthoTop = this.viewHeight / 2;
    this.camera.orthoBottom = -this.viewHeight / 2;
    this.camera.orthoLeft = (-this.viewHeight * aspect) / 2;
    this.camera.orthoRight = (this.viewHeight * aspect) / 2;
  }

  setViewHeight(height: number): void {
    this.viewHeight = Math.max(8, Math.min(30, height));
    this.resize();
  }

  pushSnapshot(snapshot: FrameSnapshot): void {
    this.previous = this.current;
    this.current = snapshot;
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
          const template = this.library.get(characterId);
          if (!template) continue;
          try {
            const rig = template.instantiate();
            rig.root.position.set(entity.pose.position.x, this.floorY, entity.pose.position.z);
            for (const mesh of this.collectRigMeshes(rig)) this.stage.addMesh(mesh, true);
            this.rigs.set(entity.id, {
              rig,
              archetypeId: characterId,
              animator: template.createAnimator(),
              hurtTint: false,
            });
          } catch (error) {
            // eslint-disable-next-line no-console
            console.warn('[renderer] failed to instantiate rig', characterId, error);
          }
        }
      }
      if (entity.kind === 'projectile') {
        present.add(entity.id);
        if (!this.projectiles.has(entity.id)) {
          const mesh = MeshBuilder.CreateSphere(
            `proj:${entity.id}`,
            { diameter: (entity.projectile?.radius ?? 0.3) * 2.4, segments: 6 },
            this.scene,
          );
          mesh.material = this.material(this.projectileColor(entity), 0.95, true);
          mesh.position.set(entity.pose.position.x, this.floorY + 0.9, entity.pose.position.z);
          mesh.isPickable = false;
          this.projectiles.set(entity.id, mesh);
        }
      }
      if (entity.kind === 'effect' && entity.zone) {
        present.add(entity.id);
        if (!this.zones.has(entity.id)) {
          const radius = entity.zone.radius;
          const disc = MeshBuilder.CreateCylinder(
            `zone:${entity.id}`,
            { diameter: radius * 2, height: 0.05, tessellation: 40 },
            this.scene,
          );
          disc.position.set(entity.pose.position.x, this.floorY + 0.03, entity.pose.position.z);
          const color = DAMAGE_COLORS[entity.zone.damageType ?? 'chaos'];
          disc.material = this.material(color, 0.42, false);
          disc.isPickable = false;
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
      this.releaseRig(entry);
      this.rigs.delete(id);
    }
    for (const [id, mesh] of [...this.projectiles.entries()]) {
      if (present.has(id)) continue;
      mesh.dispose();
      this.projectiles.delete(id);
    }
    for (const [id, mesh] of [...this.zones.entries()]) {
      if (present.has(id)) continue;
      mesh.dispose();
      this.zones.delete(id);
    }
  }

  private characterIdFor(entity: EntitySnapshot): string {
    if (entity.form) return `druid-${entity.form}`;
    if (entity.kind === 'summon') return 'abyss-wisp';
    return entity.archetypeId;
  }

  private projectileColor(entity: EntitySnapshot): Color3 {
    const skill = this.options.catalog.skills[entity.archetypeId] as SkillDefinitionV1 | undefined;
    const type = entity.projectile?.damageType ?? skill?.hit?.damage[0]?.type;
    return type ? DAMAGE_COLORS[type] : DAMAGE_COLORS.chaos;
  }

  private releaseRig(entry: RigEntry): void {
    for (const mesh of this.collectRigMeshes(entry.rig)) {
      try {
        this.stage.removeMesh(mesh);
      } catch {
        // Shadow removal is best-effort; rig.dispose owns the actual nodes.
      }
    }
    entry.rig.dispose();
  }

  private collectRigMeshes(rig: CharacterInstance): Mesh[] {
    return collectRigMeshes(rig.root);
  }

  applyEvents(events: readonly CombatEvent[]): void {
    for (const event of events) {
      this.options.onEvent?.(event);
      switch (event.kind) {
        case 'TelegraphStarted':
          this.spawnTelegraph(event);
          break;
        case 'TelegraphEnded':
          this.removeTelegraph(event.actionInstanceId);
          break;
        case 'DamageDealt': {
          const target = this.entityAt(event.targetId);
          const position = target?.pose.position;
          for (const type of event.damageTypes) {
            this.spawnBurst(
              position?.x ?? 0,
              position?.z ?? 0,
              DAMAGE_COLORS[type] ?? DAMAGE_COLORS.physical,
              event.critical ? 6 : 3,
            );
          }
          if (event.targetId === 'player') this.shake = Math.min(0.28, this.shake + 0.1);
          break;
        }
        case 'ComboTriggered':
          this.spawnRing(event.tick, DAMAGE_COLORS.abyss);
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
          this.spawnRing(event.tick, DAMAGE_COLORS.chaos);
          break;
        default:
          break;
      }
    }
  }

  private entityAt(id: EntityId): EntitySnapshot | undefined {
    return this.current?.entities.find((entity) => entity.id === id);
  }

  private spawnTelegraph(event: Extract<CombatEvent, { kind: 'TelegraphStarted' }>): void {
    this.removeTelegraph(event.actionInstanceId);
    const color = DAMAGE_COLORS[event.colorKey] ?? DAMAGE_COLORS.physical;
    let mesh: Mesh;
    const y = this.floorY + 0.05;
    if (event.shape === 'ring') {
      mesh = MeshBuilder.CreateTorus(
        `tele:${event.actionInstanceId}`,
        { diameter: event.radius * 2, thickness: 0.18, tessellation: 64 },
        this.scene,
      );
      mesh.position.set(event.center.x, y, event.center.z);
    } else if (event.shape === 'sector') {
      const arc = Math.max(0.02, (event.angleDeg ?? 90) / 360);
      mesh = MeshBuilder.CreateCylinder(
        `tele:${event.actionInstanceId}`,
        { diameter: event.radius * 2, height: 0.04, tessellation: 48, arc },
        this.scene,
      );
      mesh.position.set(event.center.x, y, event.center.z);
      const source = this.entityAt(event.sourceId);
      if (source) {
        mesh.rotation.y = Math.atan2(source.pose.facing.x, source.pose.facing.z) - Math.PI / 2;
      }
    } else if (event.shape === 'line') {
      mesh = MeshBuilder.CreateBox(
        `tele:${event.actionInstanceId}`,
        { width: 0.55, height: 0.04, depth: event.radius },
        this.scene,
      );
      const source = this.entityAt(event.sourceId);
      const facing = source ? source.pose.facing : { x: 0, z: 1 };
      mesh.rotation.y = Math.atan2(facing.x, facing.z);
      mesh.position.set(
        event.center.x + (facing.x * event.radius) / 2,
        y,
        event.center.z + (facing.z * event.radius) / 2,
      );
    } else {
      mesh = MeshBuilder.CreateDisc(
        `tele:${event.actionInstanceId}`,
        { radius: event.radius, tessellation: 64 },
        this.scene,
      );
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(event.center.x, y, event.center.z);
    }
    mesh.material = this.material(color, 0.24, true);
    mesh.isPickable = false;
    this.telegraphs.set(event.actionInstanceId, {
      event,
      mesh,
      endTick: event.endTick,
      kind: event.shape,
    });
  }

  private removeTelegraph(id: string): void {
    const entry = this.telegraphs.get(id);
    if (!entry) return;
    entry.mesh.dispose();
    this.telegraphs.delete(id);
  }

  private spawnBurst(x: number, z: number, color: Color3, count: number): void {
    if (this.options.quality === 'low') count = Math.min(count, 2);
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 70) break;
      const mesh = MeshBuilder.CreateSphere(
        'hit-spark',
        { diameter: 0.12, segments: 4 },
        this.scene,
      );
      mesh.material = this.material(color, 0.9, true);
      mesh.position.set(x, this.floorY + 0.8, z);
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

  private spawnRing(tick: Tick, color: Color3): void {
    if (this.particles.length > 64) return;
    const mesh = MeshBuilder.CreateTorus(
      'combo-ring',
      { diameter: 0.6, thickness: 0.08, tessellation: 32 },
      this.scene,
    );
    mesh.material = this.material(color, 0.7, true);
    const target = this.current?.entities.find((e) => e.id === 'player');
    mesh.position.set(
      target?.pose.position.x ?? 0,
      this.floorY + 0.6,
      target?.pose.position.z ?? 0,
    );
    mesh.isPickable = false;
    this.particles.push({ mesh, vx: 0, vz: 0, vy: 0, life: 0.35, maxLife: 0.35 });
    void tick;
  }

  screenToWorld(clientX: number, clientY: number): Vec2 | null {
    const rect = this.options.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * this.engine.getRenderWidth();
    const y = ((clientY - rect.top) / rect.height) * this.engine.getRenderHeight();
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    const plane = new Plane(0, 1, 0, -this.floorY);
    const distance = ray.intersectsPlane(plane);
    if (distance === null || !Number.isFinite(distance)) return null;
    const point = ray.origin.add(ray.direction.scale(distance));
    this.lastAim = { x: point.x, z: point.z };
    return this.lastAim;
  }

  setAimMarker(point: Vec2 | null): void {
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
    this.aimMarker.setEnabled(true);
    this.aimMarker.position.set(point.x, this.floorY + 0.03, point.z);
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
    const alpha = this.previous
      ? Math.min(1, (performance.now() - this.snapshotAt) / (1000 / 60))
      : 1;
    this.updateRigs(dt, alpha);
    this.updateEffects(dt);
    this.updateCamera(dt);
    this.updateGate();
    this.updateTelegraphs();
    this.vfxPeak = Math.max(this.vfxPeak, this.particles.length);
    this.scene.render();
    if (this.options.diagnostics) this.renderCpuMs = performance.now() - frameStarted;
  }

  private updateRigs(dt: number, alpha: number): void {
    if (!this.current) return;
    const previous = this.previous;
    for (const entity of this.current.entities) {
      const entry = this.rigs.get(entity.id);
      if (!entry) continue;
      const before = previous?.entities.find((e) => e.id === entity.id);
      const x = before
        ? before.pose.position.x + (entity.pose.position.x - before.pose.position.x) * alpha
        : entity.pose.position.x;
      const z = before
        ? before.pose.position.z + (entity.pose.position.z - before.pose.position.z) * alpha
        : entity.pose.position.z;
      entry.rig.root.position.set(x, this.floorY, z);
      entry.rig.root.rotation.y = Math.atan2(entity.pose.facing.x, entity.pose.facing.z);

      const frame = entry.animator.advance(entity, dt);
      entry.rig.applyPose(frame.pose);
      if (frame.hurt !== entry.hurtTint) {
        if (frame.hurt) entry.rig.setMaterialOverrides({ all: { tint: [1, 0.55, 0.55] } });
        else entry.rig.clearMaterialOverrides();
        entry.hurtTint = frame.hurt;
      }
    }
  }

  private updateEffects(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i]!;
      particle.life -= dt;
      if (particle.life <= 0) {
        particle.mesh.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      particle.mesh.position.x += particle.vx * dt;
      particle.mesh.position.z += particle.vz * dt;
      particle.mesh.position.y += particle.vy * dt;
      particle.vy -= 9 * dt;
      const scale = Math.max(0.05, particle.life / particle.maxLife);
      particle.mesh.scaling.setAll(scale);
    }
    if (this.current) {
      for (const entity of this.current.entities) {
        if (!entity.projectile) continue;
        const mesh = this.projectiles.get(entity.id);
        if (mesh)
          mesh.position.set(entity.pose.position.x, this.floorY + 0.9, entity.pose.position.z);
      }
    }
  }

  private updateCamera(dt: number): void {
    const player = this.current?.entities.find((entity) => entity.kind === 'player');
    if (player) {
      this.cosmetic?.position.set(
        player.pose.position.x + Math.cos(this.renderTime) * 0.9,
        this.floorY + 1.1 + Math.sin(this.renderTime * 2) * 0.12,
        player.pose.position.z + Math.sin(this.renderTime) * 0.9,
      );
      this.playerLight?.position.set(
        player.pose.position.x,
        this.floorY + 2.1,
        player.pose.position.z,
      );
      const target = this.camera.target;
      const lerp = Math.min(1, dt * 7);
      target.x += (player.pose.position.x - target.x) * lerp;
      target.z += (player.pose.position.z - target.z) * lerp;
    }
    if (this.shake > 0.001) {
      this.shake *= Math.pow(0.02, dt);
      const t = this.renderTime * 60;
      this.camera.target.x += Math.sin(t) * this.shake * 0.09;
      this.camera.target.z += Math.cos(t * 1.3) * this.shake * 0.09;
    }
  }

  private updateGate(): void {
    const boss = this.current?.entities.some((entity) => entity.kind === 'boss' && entity.hp > 0);
    for (const mesh of this.gateMeshes) mesh.setEnabled(Boolean(boss));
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
      let direction = entry.event.direction ?? source?.pose.facing ?? { x: 0, z: 1 };
      if (source && action?.instanceId === id) {
        const dx = action.aimPoint.x - source.pose.position.x,
          dz = action.aimPoint.z - source.pose.position.z,
          l = Math.hypot(dx, dz);
        if (l > 0.001) direction = { x: dx / l, z: dz / l };
      }
      entry.mesh.position.x = center.x;
      entry.mesh.position.z = center.z;
      if (entry.kind === 'line') {
        entry.mesh.position.x += (direction.x * entry.event.radius) / 2;
        entry.mesh.position.z += (direction.z * entry.event.radius) / 2;
        entry.mesh.rotation.y = Math.atan2(direction.x, direction.z);
      }
      if (entry.kind === 'sector')
        entry.mesh.rotation.y =
          Math.atan2(direction.x, direction.z) -
          Math.PI / 2 -
          ((entry.event.angleDeg ?? 90) * Math.PI) / 360;
      const pulse = 0.18 + 0.12 * (0.5 + 0.5 * Math.sin(this.renderTime * 9));
      const material = entry.mesh.material as StandardMaterial;
      material.alpha = pulse;
    }
  }

  getHudEntity(id: EntityId): EntitySnapshot | undefined {
    return this.entityAt(id);
  }

  stats(): {
    rigs: number;
    meshes: number;
    materials: number;
    particles: number;
    characterLiveInstances: number;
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
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposedAssetCount =
      this.scene.meshes.length +
      this.scene.geometries.length +
      this.scene.materials.length +
      this.scene.textures.length;
    this.instrumentation?.dispose();
    this.instrumentation = null;
    for (const entry of this.rigs.values()) this.releaseRig(entry);
    this.rigs.clear();
    for (const mesh of this.projectiles.values()) mesh.dispose();
    this.projectiles.clear();
    for (const mesh of this.zones.values()) mesh.dispose();
    this.zones.clear();
    for (const entry of this.telegraphs.values()) entry.mesh.dispose();
    this.telegraphs.clear();
    for (const mesh of this.destructibleMeshes.values()) for (const m of mesh) m.dispose();
    this.destructibleMeshes.clear();
    for (const particle of this.particles) particle.mesh.dispose();
    this.particles.length = 0;
    this.prefabs.dispose();
    this.library.dispose();
    this.cosmetic?.dispose();
    this.cosmetic = null;
    this.aimMarker?.dispose();
    this.aimMarker = null;
    for (const material of this.materialCache.values()) material.dispose();
    this.materialCache.clear();
    this.stage.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}

function extractPlacementId(entityId: string): string {
  const prefix = 'destructible_';
  return entityId.startsWith(prefix) ? entityId.slice(prefix.length) : entityId;
}
