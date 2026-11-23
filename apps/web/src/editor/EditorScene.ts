import { templateForDungeon, type Vec2 } from '@arpg/game-domain';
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
import { fitEditorPoint, snapToGrid } from '@arpg/game-editor';

export type MapSelection = { kind: 'placement' | 'zone'; id: string } | { kind: 'spawn' | 'exit' };
export type MapTool = 'select' | 'pan' | 'place' | 'zone' | 'relocate';
type ScreenPoint = { x: number; y: number };
export function markerKey(selection: MapSelection) {
  return 'id' in selection ? `${selection.kind}:${selection.id}` : selection.kind;
}

export interface EditorSceneOptions {
  readonly canvas: HTMLCanvasElement;
  readonly catalog: ContentCatalog;
  readonly definition: DungeonDefinitionV1;
  readonly markers: HTMLDivElement;
  readonly onSelect: (selection: MapSelection | null) => void;
  readonly onMove: (selection: MapSelection, point: Vec2) => void;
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
  private readonly zoneMeshes = new Map<string, Mesh>();
  private readonly materials = new Map<string, StandardMaterial>();
  private ghost: Mesh | null = null;
  private selectionRing: Mesh | null = null;
  private blockedMesh: Mesh | null = null;
  private definition: DungeonDefinitionV1;
  private disposed = false;
  private viewHeight = 56;
  private zoomFactor = 1;
  private projection: 'plan' | 'iso' = 'plan';
  private showBlocked = false;
  private tool: MapTool = 'select';
  private selection: MapSelection | null = null;
  private ghostKey = '';
  private readonly touches = new Map<number, ScreenPoint>();
  private pointer: {
    id: number;
    start: ScreenPoint;
    last: ScreenPoint;
    moved: boolean;
    kind: 'pan' | 'orbit' | 'drag' | 'place';
    selection?: MapSelection;
    offset?: Vec2;
    preview?: Vec2;
    clearSelection?: boolean;
  } | null = null;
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
      -Math.PI / 2,
      0.005,
      38,
      new Vector3(centerX, 0, centerZ),
      this.scene,
    );
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 140;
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
    this.rebuildZones();
    options.canvas.addEventListener('pointerdown', this.onPointerDown);
    options.canvas.addEventListener('pointermove', this.onPointerMove);
    options.canvas.addEventListener('pointerup', this.onPointerUp);
    options.canvas.addEventListener('pointercancel', this.onPointerCancel);
    options.canvas.addEventListener('lostpointercapture', this.onPointerCancel);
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
    for (const mesh of this.placementMeshes.values()) {
      this.stage.removeMesh(mesh);
      mesh.dispose();
    }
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

  private get template() {
    return templateForDungeon(this.definition, this.options.catalog);
  }

  private rebuildZones(): void {
    for (const mesh of this.zoneMeshes.values()) mesh.dispose();
    this.zoneMeshes.clear();
    for (const zone of this.template?.spawnZones ?? []) {
      const ring = MeshBuilder.CreateTorus(
        `zone:${zone.id}`,
        { diameter: zone.radius * 2, thickness: 0.1, tessellation: 48 },
        this.scene,
      );
      ring.position.set(zone.x, 0.065, zone.z);
      ring.material = this.zoneMaterial(zone.id);
      ring.isPickable = false;
      this.zoneMeshes.set(zone.id, ring);
    }
  }

  private zoneMaterial(id: string) {
    const active = this.selection?.kind === 'zone' && this.selection.id === id;
    return this.material(active ? '#ffd19c' : '#79c8bd', active ? 1 : 0.65, true);
  }

  private rebuildBlocked(): void {
    if (this.blockedMesh) {
      this.blockedMesh.dispose();
      this.blockedMesh = null;
    }
    if (!this.showBlocked) return;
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

  private pickCoordinates(clientX: number, clientY: number): ScreenPoint {
    const rect = this.options.canvas.getBoundingClientRect();
    const scale = this.engine.getHardwareScalingLevel();
    return {
      x: ((clientX - rect.left) / rect.width) * this.engine.getRenderWidth() * scale,
      y: ((clientY - rect.top) / rect.height) * this.engine.getRenderHeight() * scale,
    };
  }

  private screenToWorld(clientX: number, clientY: number): Vec2 | null {
    const { x, y } = this.pickCoordinates(clientX, clientY);
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    const plane = new Plane(0, 1, 0, 0);
    const distance = ray.intersectsPlane(plane);
    if (distance === null || !Number.isFinite(distance)) return null;
    const point = ray.origin.add(ray.direction.scale(distance));
    return { x: point.x, z: point.z };
  }

  private project(point: Vec2): ScreenPoint {
    const width = this.engine.getRenderWidth(),
      height = this.engine.getRenderHeight();
    const projected = Vector3.Project(
      new Vector3(point.x, 0.08, point.z),
      Matrix.IdentityReadOnly,
      this.camera.getTransformationMatrix(),
      this.camera.viewport.toGlobal(width, height),
    );
    const rect = this.options.canvas.getBoundingClientRect();
    return { x: (projected.x * rect.width) / width, y: (projected.y * rect.height) / height };
  }

  private mapMarkers(): { selection: MapSelection; point: Vec2 }[] {
    const pin = (kind: 'spawn' | 'exit') => {
      const [x, , z] = this.definition[kind].position;
      return { selection: { kind }, point: { x, z } };
    };
    return [
      pin('spawn'),
      pin('exit'),
      ...(this.template?.spawnZones ?? []).map(({ id, x, z }) => ({
        selection: { kind: 'zone' as const, id },
        point: { x, z },
      })),
    ];
  }

  private pickSelection(
    event: PointerEvent,
    world: Vec2 | null,
  ): { selection: MapSelection; point: Vec2 } | undefined {
    const rect = this.options.canvas.getBoundingClientRect();
    const target = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    let closest = event.pointerType === 'touch' ? 23 : 17;
    let match: ReturnType<EditorScene['mapMarkers']>[number] | undefined;
    for (const marker of this.mapMarkers()) {
      const p = this.project(marker.point);
      const distance = Math.hypot(target.x - p.x, target.y - p.y);
      if (distance < closest) {
        closest = distance;
        match = marker;
      }
    }
    if (match) return match;
    const { x, y } = this.pickCoordinates(event.clientX, event.clientY);
    const pick = this.scene.pick(
      x,
      y,
      (mesh) => Boolean(mesh.metadata?.placementId),
      false,
      this.camera,
    );
    const item = this.definition.placements.find(
      (p) => p.id === pick?.pickedMesh?.metadata?.placementId,
    );
    if (item)
      return {
        selection: { kind: 'placement', id: item.id },
        point: { x: item.position[0], z: item.position[2] },
      };
    closest = event.pointerType === 'touch' ? 18 : 10;
    for (const placement of this.definition.placements) {
      const point = { x: placement.position[0], z: placement.position[2] };
      const projected = this.project(point);
      const distance = Math.hypot(target.x - projected.x, target.y - projected.y);
      if (distance < closest) {
        closest = distance;
        match = { selection: { kind: 'placement', id: placement.id }, point };
      }
    }
    if (match) return match;
    if (!world) return undefined;
    let nearest = Infinity;
    for (const zone of this.template?.spawnZones ?? []) {
      const distance = Math.hypot(world.x - zone.x, world.z - zone.z);
      if (distance <= zone.radius && distance < nearest) {
        nearest = distance;
        match = { selection: { kind: 'zone', id: zone.id }, point: zone };
      }
    }
    return match;
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    const start = { x: event.clientX, y: event.clientY };
    if (event.pointerType === 'touch') {
      if (this.touches.size >= 2) return;
      this.touches.set(event.pointerId, start);
      if (this.touches.size === 2) {
        this.cancelPointer();
        this.options.canvas.setPointerCapture(event.pointerId);
        return;
      }
    }
    if (this.pointer || event.button > 2) return;
    const world = this.screenToWorld(start.x, start.y);
    const panning = event.button !== 0 || this.tool === 'pan' || event.altKey;
    const hit = !panning && this.tool === 'select' ? this.pickSelection(event, world) : undefined;
    const kind = panning
      ? event.button === 2 && this.projection === 'iso'
        ? 'orbit'
        : 'pan'
      : hit
        ? 'drag'
        : this.tool === 'select'
          ? 'pan'
          : 'place';
    this.pointer = {
      id: event.pointerId,
      start,
      last: start,
      moved: false,
      kind,
      selection: hit?.selection,
      offset: hit && world ? { x: hit.point.x - world.x, z: hit.point.z - world.z } : undefined,
      clearSelection: !panning && !hit && this.tool === 'select',
    };
    if (hit) this.options.onSelect(hit.selection);
    this.options.canvas.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    const pointer = this.pointer;
    const screen = { x: event.clientX, y: event.clientY };
    const lastTouch = this.touches.get(event.pointerId);
    if (lastTouch) {
      this.touches.set(event.pointerId, screen);
      if (this.touches.size === 2) {
        const other = [...this.touches].find(([id]) => id !== event.pointerId)![1];
        const midpoint = (p: ScreenPoint) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
        const gap = (p: ScreenPoint) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
        this.panCamera(midpoint(lastTouch), midpoint(screen), gap(lastTouch) / gap(screen));
        return;
      }
    }
    const point = this.screenToWorld(screen.x, screen.y);
    if (this.ghost && point) {
      this.ghost.setEnabled(this.isInside(point));
      this.ghost.position.set(snapToGrid(point.x), 0, snapToGrid(point.z));
    }
    if (!pointer || event.pointerId !== pointer.id) return;
    if (!pointer.moved && Math.hypot(screen.x - pointer.start.x, screen.y - pointer.start.y) < 4)
      return;
    pointer.moved = true;
    if (pointer.kind === 'pan') {
      this.panCamera(pointer.last, screen);
    } else if (pointer.kind === 'orbit') {
      this.camera.alpha -= (screen.x - pointer.last.x) * 0.009;
      this.camera.beta = Math.min(
        1.3,
        Math.max(0.24, this.camera.beta - (screen.y - pointer.last.y) * 0.009),
      );
    } else if (pointer.kind === 'drag' && pointer.selection && point && pointer.offset) {
      const target = this.limitPosition(pointer.selection, {
        x: point.x + pointer.offset.x,
        z: point.z + pointer.offset.z,
      });
      pointer.preview = target;
      this.previewPosition(pointer.selection, target);
    }
    pointer.last = screen;
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    this.touches.delete(event.pointerId);
    const pointer = this.pointer;
    if (!pointer || event.pointerId !== pointer.id) return;
    this.onPointerMove(event);
    this.pointer = null;
    if (pointer.kind === 'drag' && pointer.selection && pointer.preview) {
      this.options.onMove(pointer.selection, pointer.preview);
      return;
    }
    if (pointer.moved) return;
    if (pointer.clearSelection) this.options.onSelect(null);
    if (pointer.kind !== 'place') return;
    const point = this.screenToWorld(event.clientX, event.clientY);
    if (point && this.isInside(point))
      this.options.onPlace(snapToGrid(point.x), snapToGrid(point.z));
  };

  private readonly onPointerCancel = (event: PointerEvent) => {
    this.touches.delete(event.pointerId);
    if (event.pointerId === this.pointer?.id) this.cancelPointer();
  };

  private cancelPointer() {
    const pointer = this.pointer;
    this.pointer = null;
    if (!pointer?.selection || !pointer.preview) return;
    const { selection } = pointer;
    const original =
      selection.kind === 'placement'
        ? this.definition.placements.find((p) => p.id === selection.id)?.position
        : undefined;
    const marker = this.mapMarkers().find((p) => markerKey(p.selection) === markerKey(selection));
    const point = original ? { x: original[0], z: original[2] } : marker?.point;
    if (point) this.previewPosition(selection, point);
  }

  private isInside(point: Vec2) {
    const bounds = this.template?.bounds;
    return (
      !!bounds &&
      point.x >= bounds.minX &&
      point.x <= bounds.maxX &&
      point.z >= bounds.minZ &&
      point.z <= bounds.maxZ
    );
  }

  private limitPosition(selection: MapSelection, point: Vec2): Vec2 {
    const template = this.template;
    if (!template) return point;
    const margin =
      selection.kind === 'zone'
        ? (template.spawnZones.find((zone) => zone.id === selection.id)?.radius ?? 2)
        : selection.kind === 'placement'
          ? 0
          : PLAYER_RADIUS;
    return fitEditorPoint(point.x, point.z, template.bounds, margin);
  }

  private previewPosition(selection: MapSelection, point: Vec2): void {
    if (selection.kind === 'zone')
      this.zoneMeshes.get(selection.id)?.position.set(point.x, 0.065, point.z);
    if (selection.kind === 'placement') {
      this.placementMeshes.get(selection.id)?.position.set(point.x, 0, point.z);
      this.selectionRing?.position.set(point.x, 0.08, point.z);
    }
  }

  private positionMarkers(): void {
    const markers = this.mapMarkers();
    for (const el of this.options.markers.querySelectorAll<HTMLElement>('[data-map-marker]')) {
      const marker = markers.find((marker) => markerKey(marker.selection) === el.dataset.mapMarker);
      if (!marker) continue;
      const pointer = this.pointer;
      const point =
        pointer?.selection &&
        markerKey(pointer.selection) === el.dataset.mapMarker &&
        pointer.preview
          ? pointer.preview
          : marker.point;
      const screen = this.project(point);
      el.style.transform = `translate(${screen.x}px, ${screen.y}px)`;
    }
  }

  update(
    definition: DungeonDefinitionV1,
    selection: MapSelection | null,
    tool: MapTool,
    ghostPrefabId: string | null,
    ghostRotation: number,
    showBlocked: boolean,
  ): void {
    if (this.disposed) return;
    const newTemplate = definition.templateId !== this.definition.templateId;
    const newZones =
      newTemplate ||
      JSON.stringify(definition.spawnZones) !== JSON.stringify(this.definition.spawnZones);
    const newPlacements =
      JSON.stringify(definition.placements) !== JSON.stringify(this.definition.placements);
    const refreshSelection =
      newPlacements ||
      (selection ? markerKey(selection) : '') !== (this.selection ? markerKey(this.selection) : '');
    const blockedChanged = this.showBlocked !== showBlocked;
    this.definition = definition;
    this.selection = selection;
    this.tool = tool;
    this.showBlocked = showBlocked;
    if (newTemplate) {
      for (const m of this.staticMeshes) {
        this.stage.removeMesh(m);
        m.dispose();
      }
      this.staticMeshes.length = 0;
      this.buildStatic();
      this.frameMap();
    }
    if (newPlacements) this.rebuildPlacements();
    if (newZones) this.rebuildZones();
    if (newPlacements || newTemplate || blockedChanged) this.rebuildBlocked();
    if (refreshSelection) {
      for (const [id, mesh] of this.zoneMeshes) mesh.material = this.zoneMaterial(id);
      this.selectionRing?.dispose();
      this.selectionRing = null;
      const selected =
        selection?.kind === 'placement' && definition.placements.find((p) => p.id === selection.id);
      if (selected) {
        this.selectionRing = MeshBuilder.CreateTorus(
          'selection',
          { diameter: 1.6, thickness: 0.07, tessellation: 32 },
          this.scene,
        );
        this.selectionRing.position.set(selected.position[0], 0.08, selected.position[2]);
        this.selectionRing.material = this.material('#ffd19c', 0.9, true);
        this.selectionRing.isPickable = false;
      }
    }
    const key = tool === 'place' && ghostPrefabId ? `${ghostPrefabId}:${ghostRotation}` : '';
    if (key !== this.ghostKey) {
      const last = this.ghost?.position.clone();
      this.ghost?.dispose();
      this.ghost = null;
      this.ghostKey = key;
      if (!key || !ghostPrefabId) return;
      const prefab = this.options.catalog.prefabs[ghostPrefabId];
      if (prefab) {
        this.ghost = this.prefabs.createInstance(
          this.scene,
          prefab,
          { x: last?.x ?? 0, y: 0, z: last?.z ?? 0 },
          ghostRotation,
        );
        if (this.ghost) {
          this.ghost.visibility = 0.45;
          this.ghost.isPickable = false;
          this.ghost.setEnabled(Boolean(last));
        }
      }
    }
  }

  setProjection(mode: 'plan' | 'iso') {
    if (this.projection === mode) return;
    this.projection = mode;
    this.camera.alpha = mode === 'plan' ? -Math.PI / 2 : -Math.PI / 4;
    this.camera.beta = mode === 'plan' ? 0.005 : 0.92;
    this.resize();
  }

  frameMap(): void {
    const bounds = this.template?.bounds;
    if (bounds) {
      this.camera.target.x = (bounds.minX + bounds.maxX) / 2;
      this.camera.target.z = (bounds.minZ + bounds.maxZ) / 2;
    }
    this.zoomFactor = 1;
    this.resize();
  }

  zoomBy(factor: number): void {
    this.zoomFactor = Math.min(1.6, Math.max(0.12, this.zoomFactor * factor));
    this.resize();
  }

  private panCamera(from: ScreenPoint, to: ScreenPoint, zoom = 1) {
    const previous = this.screenToWorld(from.x, from.y);
    if (zoom !== 1) {
      this.zoomBy(zoom);
      this.camera.getProjectionMatrix(true);
    }
    const next = this.screenToWorld(to.x, to.y);
    if (!previous || !next) return;
    this.camera.target.x += previous.x - next.x;
    this.camera.target.z += previous.z - next.z;
    this.camera.getViewMatrix(true);
  }

  resize(): void {
    this.engine.resize();
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    const bounds = this.template?.bounds;
    const width = (bounds?.maxX ?? 22) - (bounds?.minX ?? -22);
    const depth = (bounds?.maxZ ?? 16) - (bounds?.minZ ?? -16);
    const diagonal = Math.hypot(width, depth);
    const fit =
      this.projection === 'plan'
        ? Math.max(depth * 1.12, (width * 1.12) / aspect)
        : Math.max(diagonal / aspect, diagonal * 0.74) * 1.08;
    this.viewHeight = fit * this.zoomFactor;
    this.camera.orthoTop = this.viewHeight / 2;
    this.camera.orthoBottom = -this.viewHeight / 2;
    this.camera.orthoLeft = (-this.viewHeight * aspect) / 2;
    this.camera.orthoRight = (this.viewHeight * aspect) / 2;
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const point = { x: event.clientX, y: event.clientY };
    this.panCamera(point, point, Math.exp(event.deltaY * 0.001));
  };
  private readonly onContextMenu = (event: Event): void => event.preventDefault();
  render(): void {
    if (this.disposed) return;
    this.scene.render();
    this.positionMarkers();
  }

  stats(): { meshes: number; materials: number } {
    return { meshes: this.scene.meshes.length, materials: this.scene.materials.length };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.options.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.options.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.options.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.options.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.options.canvas.removeEventListener('lostpointercapture', this.onPointerCancel);
    this.options.canvas.removeEventListener('wheel', this.onWheel);
    this.options.canvas.removeEventListener('contextmenu', this.onContextMenu);
    for (const mesh of this.placementMeshes.values()) mesh.dispose();
    this.placementMeshes.clear();
    for (const mesh of this.zoneMeshes.values()) mesh.dispose();
    this.zoneMeshes.clear();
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
