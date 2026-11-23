import { templateForDungeon } from '@arpg/game-domain';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { Vector3, Matrix } from '@babylonjs/core/Maths/math.vector.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import '@babylonjs/core/Culling/ray.js';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents.js';
import { createVoxelStage } from '@voxkera/voxel-babylon';
import {
  NavGrid,
  PLAYER_RADIUS,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type Obstacle,
} from '@arpg/game-domain';
import { buildObstacleSources } from '@arpg/game-dungeon';
import { PrefabMeshCache } from '@arpg/game-client';

export interface EditorSceneOptions {
  readonly canvas: HTMLCanvasElement;
  readonly catalog: ContentCatalog;
  readonly definition: DungeonDefinitionV1;
  readonly onPickPlacement: (placementId: string | null) => void;
  readonly onPlace: (x: number, z: number) => void;
}

const GRID = 0.5;

/**
 * Editor viewport: same RecipeV3 prefab pipeline as the game, plus authoring
 * overlays (spawn/exit pins, selection, blocked-cell heatmap). It edits only the
 * authored JSON through callbacks; meshes are always derived.
 */
export class EditorScene {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  private readonly stage: ReturnType<typeof createVoxelStage>;
  private readonly prefabs = new PrefabMeshCache();
  private readonly staticMeshes: Mesh[] = [];
  private readonly placementMeshes = new Map<string, Mesh>();
  private readonly materials = new Map<string, StandardMaterial>();
  private ghost: Mesh | null = null;
  private selectionRing: Mesh | null = null;
  private blockedMesh: Mesh | null = null;
  private definition: DungeonDefinitionV1;
  private disposed = false;
  private viewHeight = 56;
  private readonly options: EditorSceneOptions;

  constructor(options: EditorSceneOptions) {
    this.options = options;
    this.definition = options.definition;
    this.engine = new Engine(options.canvas, true, { preserveDrawingBuffer: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.04, 0.035, 0.05, 1);
    const template = options.catalog.templates[options.definition.templateId];
    const centerX = template ? (template.bounds.minX + template.bounds.maxX) / 2 : 0;
    const centerZ = template ? (template.bounds.minZ + template.bounds.maxZ) / 2 : 0;
    this.camera = new ArcRotateCamera(
      'editor-camera',
      -Math.PI / 4,
      0.92,
      38,
      new Vector3(centerX, 0, centerZ),
      this.scene,
    );
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 140;
    this.camera.attachControl(options.canvas, true);
    this.camera.inputs.removeByType('ArcRotateCameraMouseWheelInput');
    const pointers = this.camera.inputs.attached.pointers as unknown as {
      buttons: number[];
      panningMouseButton: number;
    };
    pointers.buttons = [1, 2];
    pointers.panningMouseButton = 1;
    this.camera.lowerBetaLimit = 0.3;
    this.camera.upperBetaLimit = 1.4;
    this.camera.panningSensibility = 80;
    options.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    options.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.stage = createVoxelStage(this.scene, this.camera, {
      viewHeight: 30,
      shadowMapSize: 512,
      fillIntensity: 0.8,
      keyIntensity: 0.85,
      glowIntensity: 0,
    });
    this.resize();
    this.buildStatic();
    this.rebuildPlacements();
    this.rebuildBlocked();
    this.bindPointer();
    this.options.canvas.addEventListener('pointermove', this.onPointerMove);
  }

  private material(color: string, alpha = 1, emissive = false): StandardMaterial {
    const key = `${color}:${alpha}:${emissive}`;
    const existing = this.materials.get(key);
    if (existing) return existing;
    const material = new StandardMaterial(`editor:${key}`, this.scene);
    material.diffuseColor = Color3.FromHexString(color);
    material.specularColor.setAll(0.03);
    material.alpha = alpha;
    if (emissive) {
      material.emissiveColor = Color3.FromHexString(color);
      material.disableLighting = true;
    }
    if (alpha < 1) {
      material.backFaceCulling = false;
      material.needDepthPrePass = true;
    }
    this.materials.set(key, material);
    return material;
  }

  private buildStatic(): void {
    const template = templateForDungeon(this.definition, this.options.catalog);
    if (!template) return;
    const { minX, minZ, maxX, maxZ } = template.bounds;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const floor = MeshBuilder.CreateBox('editor-floor', { width, height: 0.3, depth }, this.scene);
    floor.position.set((minX + maxX) / 2, -0.16, (minZ + maxZ) / 2);
    floor.material = this.material('#1a151f');
    this.staticMeshes.push(floor);
    floor.receiveShadows = true;
    this.stage.addMesh(floor, false);

    const grid = this.material('#3a3244');
    for (let x = minX; x <= maxX; x += 1) {
      const line = MeshBuilder.CreateBox(
        `eg-x-${x}`,
        { width: 0.02, height: 0.01, depth },
        this.scene,
      );
      line.position.set(x, 0.004, (minZ + maxZ) / 2);
      line.material = grid;
      line.isPickable = false;
      this.staticMeshes.push(line);
    }
    for (let z = minZ; z <= maxZ; z += 1) {
      const line = MeshBuilder.CreateBox(
        `eg-z-${z}`,
        { width, height: 0.01, depth: 0.02 },
        this.scene,
      );
      line.position.set((minX + maxX) / 2, 0.005, z);
      line.material = grid;
      line.isPickable = false;
      this.staticMeshes.push(line);
    }

    const wallMaterial = this.material('#463d52');
    for (const wall of template.fixedWalls) {
      const mesh = MeshBuilder.CreateBox(
        `ew-${wall.id}`,
        { width: wall.width, height: wall.height, depth: wall.depth },
        this.scene,
      );
      mesh.position.set(wall.x, wall.height / 2, wall.z);
      mesh.material = wallMaterial;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      this.stage.addMesh(mesh, true);
      this.staticMeshes.push(mesh);
    }
    for (const zone of template.spawnZones) {
      const disc = MeshBuilder.CreateDisc(
        `ez-${zone.id}`,
        { radius: zone.radius, tessellation: 40 },
        this.scene,
      );
      disc.rotation.x = Math.PI / 2;
      disc.position.set(zone.x, 0.01, zone.z);
      disc.material = this.material('#57c9bd', 0.1, true);
      disc.isPickable = false;
      this.staticMeshes.push(disc);
    }
    for (const arena of template.arenas) {
      const torus = MeshBuilder.CreateTorus(
        `ea-${arena.id}`,
        { diameter: arena.radius * 2, thickness: 0.1, tessellation: 64 },
        this.scene,
      );
      torus.position.set(arena.x, 0.02, arena.z);
      torus.material = this.material('#8c2f3c', 0.8, true);
      torus.isPickable = false;
      this.staticMeshes.push(torus);
    }
  }

  private rebuildPlacements(): void {
    for (const mesh of this.placementMeshes.values()) mesh.dispose();
    this.placementMeshes.clear();
    for (const placement of this.definition.placements) {
      const prefab = this.options.catalog.prefabs[placement.prefabId];
      if (!prefab) continue;
      const mesh = this.prefabs.createInstance(
        this.scene,
        prefab,
        { x: placement.position[0], y: 0, z: placement.position[2] },
        placement.rotationY,
      );
      if (!mesh) continue;
      mesh.metadata = { placementId: placement.id };
      mesh.isPickable = true;
      this.stage.addMesh(mesh, true);
      this.placementMeshes.set(placement.id, mesh);
    }
  }

  private rebuildBlocked(): void {
    if (this.blockedMesh) {
      this.blockedMesh.dispose();
      this.blockedMesh = null;
    }
    const template = templateForDungeon(this.definition, this.options.catalog);
    if (!template) return;
    const sources = buildObstacleSources(this.definition, this.options.catalog);
    const obstacles: Obstacle[] = sources.map((source) => source.obstacle);
    const nav = NavGrid.build(template.bounds, GRID, obstacles, PLAYER_RADIUS);
    const cells: { x: number; z: number }[] = [];
    for (let row = 0; row < nav.rows; row++) {
      for (let col = 0; col < nav.cols; col++) {
        if (nav.isBlockedCell(col, row)) {
          const center = nav.cellCenter(col, row);
          cells.push(center);
          if (cells.length > 2500) break;
        }
      }
      if (cells.length > 2500) break;
    }
    if (cells.length === 0) return;
    const tile = MeshBuilder.CreateBox(
      'blocked-tiles',
      { width: GRID * 0.9, height: 0.02, depth: GRID * 0.9 },
      this.scene,
    );
    tile.material = this.material('#a33a2c', 0.22, true);
    tile.isPickable = false;
    for (const cell of cells) {
      const matrix = Matrix.Translation(cell.x, 0.012, cell.z);
      tile.thinInstanceAdd(matrix);
    }
    tile.thinInstanceEnablePicking = false;
    this.blockedMesh = tile;
  }

  private bindPointer(): void {
    this.scene.onPointerObservable.add((info) => {
      if (
        info.type !== PointerEventTypes.POINTERDOWN ||
        !info.pickInfo ||
        (info.event as PointerEvent).button !== 0
      )
        return;
      const picked = info.pickInfo.pickedMesh as Mesh | null;
      if (picked?.metadata?.placementId) {
        this.options.onPickPlacement(String(picked.metadata.placementId));
        return;
      }
      const point = this.screenToWorld(
        (info.event as PointerEvent).clientX,
        (info.event as PointerEvent).clientY,
      );
      if (point) {
        this.options.onPickPlacement(null);
        this.options.onPlace(point.x, point.z);
      }
    });
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.ghost) return;
    const point = this.screenToWorld(event.clientX, event.clientY);
    if (point) this.ghost.position.set(point.x, 0, point.z);
  };

  screenToWorld(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.options.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * this.engine.getRenderWidth();
    const y = ((clientY - rect.top) / rect.height) * this.engine.getRenderHeight();
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    const plane = new Plane(0, 1, 0, 0);
    const distance = ray.intersectsPlane(plane);
    if (distance === null || !Number.isFinite(distance)) return null;
    const point = ray.origin.add(ray.direction.scale(distance));
    return {
      x: Math.round(point.x / GRID) * GRID,
      z: Math.round(point.z / GRID) * GRID,
    };
  }

  update(
    definition: DungeonDefinitionV1,
    selectedPlacementId: string | null,
    ghostPrefabId: string | null,
    ghostRotation = 0,
  ): void {
    if (this.disposed) return;
    const changed =
      definition.templateId !== this.definition.templateId ||
      JSON.stringify(definition.spawnZones) !== JSON.stringify(this.definition.spawnZones);
    this.definition = definition;
    if (changed) {
      for (const m of this.staticMeshes) m.dispose();
      this.staticMeshes.length = 0;
      this.buildStatic();
    }
    this.rebuildPlacements();
    this.rebuildBlocked();
    if (this.selectionRing) {
      this.selectionRing.dispose();
      this.selectionRing = null;
    }
    const selected = definition.placements.find(
      (placement) => placement.id === selectedPlacementId,
    );
    if (selected) {
      this.selectionRing = MeshBuilder.CreateTorus(
        'selection',
        { diameter: 1.6, thickness: 0.07, tessellation: 32 },
        this.scene,
      );
      this.selectionRing.position.set(selected.position[0], 0.08, selected.position[2]);
      this.selectionRing.material = this.material('#e8dcc4', 0.9, true);
      this.selectionRing.isPickable = false;
    }
    if (this.ghost) {
      this.ghost.dispose();
      this.ghost = null;
    }
    if (ghostPrefabId) {
      const prefab = this.options.catalog.prefabs[ghostPrefabId];
      if (prefab) {
        this.ghost = this.prefabs.createInstance(
          this.scene,
          prefab,
          { x: 0, y: 0, z: 0 },
          ghostRotation,
        );
        if (this.ghost) {
          this.ghost.visibility = 0.45;
          this.ghost.isPickable = false;
        }
      }
    }
  }

  setGhostPosition(point: { x: number; z: number }): void {
    if (this.ghost) this.ghost.position.set(point.x, 0, point.z);
  }

  resize(): void {
    this.engine.resize();
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    this.camera.orthoTop = this.viewHeight / 2;
    this.camera.orthoBottom = -this.viewHeight / 2;
    this.camera.orthoLeft = (-this.viewHeight * aspect) / 2;
    this.camera.orthoRight = (this.viewHeight * aspect) / 2;
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.viewHeight = Math.max(10, Math.min(90, this.viewHeight * Math.exp(event.deltaY * 0.001)));
    this.resize();
  };
  private readonly onContextMenu = (event: Event): void => event.preventDefault();
  render(): void {
    if (!this.disposed) this.scene.render();
  }

  stats(): { meshes: number; materials: number } {
    return { meshes: this.scene.meshes.length, materials: this.scene.materials.length };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.options.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.options.canvas.removeEventListener('wheel', this.onWheel);
    this.options.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.camera.detachControl();
    for (const mesh of this.placementMeshes.values()) mesh.dispose();
    this.placementMeshes.clear();
    for (const mesh of this.staticMeshes) mesh.dispose();
    this.staticMeshes.length = 0;
    this.selectionRing?.dispose();
    this.ghost?.dispose();
    this.blockedMesh?.dispose();
    this.prefabs.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    this.stage.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
