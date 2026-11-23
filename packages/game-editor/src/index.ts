import {
  clamp,
  hashData,
  templateForDungeon,
  type CompiledDungeon,
  type ContentCatalog,
  type DungeonDefinitionV1,
  type EncounterDefinitionV1,
  type MapRuleInstance,
  type PlacementV1,
  type RewardTier,
  type ValidationResult,
} from '@arpg/game-domain';
import { compileDungeon, validateDungeon } from '@arpg/game-dungeon';

export const GRID_SNAP = 0.5;
export const SPAWN_ZONE_LIMIT = 6;
type SpawnZone = NonNullable<DungeonDefinitionV1['spawnZones']>[number];

export function snapToGrid(value: number, step = GRID_SNAP): number {
  return Math.round(value / step) * step;
}

export function fitEditorPoint(
  x: number,
  z: number,
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
  margin = 0,
): { x: number; z: number } {
  const fit = (value: number, min: number, max: number) =>
    clamp(
      snapToGrid(value),
      Math.ceil((min + margin) / GRID_SNAP) * GRID_SNAP,
      Math.floor((max - margin) / GRID_SNAP) * GRID_SNAP,
    );
  return { x: fit(x, bounds.minX, bounds.maxX), z: fit(z, bounds.minZ, bounds.maxZ) };
}

export function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
  const normalized = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  return normalized as 0 | 90 | 180 | 270;
}

export type EditorCommand =
  | { readonly kind: 'patch-draft'; readonly patch: Partial<DungeonDefinitionV1> }
  | { readonly kind: 'add-placement'; readonly placement: PlacementV1 }
  | {
      readonly kind: 'move-placement';
      readonly placementId: string;
      readonly position: readonly [number, number, number];
    }
  | {
      readonly kind: 'rotate-placement';
      readonly placementId: string;
      readonly rotationY: number;
    }
  | { readonly kind: 'remove-placement'; readonly placementId: string }
  | { readonly kind: 'set-spawn'; readonly position: readonly [number, number, number] }
  | { readonly kind: 'set-exit'; readonly position: readonly [number, number, number] }
  | { readonly kind: 'add-spawn-zone'; readonly zone: SpawnZone }
  | {
      readonly kind: 'update-spawn-zone';
      readonly zoneId: string;
      readonly patch: Partial<Omit<SpawnZone, 'id'>>;
    }
  | { readonly kind: 'remove-spawn-zone'; readonly zoneId: string }
  | { readonly kind: 'add-encounter'; readonly encounter: EncounterDefinitionV1 }
  | {
      readonly kind: 'update-encounter';
      readonly encounterId: string;
      readonly patch: Partial<EncounterDefinitionV1>;
    }
  | { readonly kind: 'remove-encounter'; readonly encounterId: string }
  | { readonly kind: 'move-encounter'; readonly encounterId: string; readonly offset: -1 | 1 }
  | {
      readonly kind: 'set-boss-ability';
      readonly slot: 0 | 1 | 2;
      readonly abilityId: string;
    }
  | {
      readonly kind: 'set-boss-damage';
      readonly abilityId: string;
      readonly damageType: string;
    }
  | { readonly kind: 'set-boss-archetype'; readonly archetypeId: string }
  | { readonly kind: 'set-reward-tier'; readonly tier: RewardTier }
  | { readonly kind: 'set-rule'; readonly rule: MapRuleInstance }
  | { readonly kind: 'remove-rule'; readonly ruleId: string }
  | { readonly kind: 'set-title'; readonly title: string }
  | { readonly kind: 'set-seed'; readonly seed: number };

function replace<T>(items: readonly T[], index: number, value: T): T[] {
  return items.map((item, i) => (i === index ? value : item));
}

/** Pure application of an editor command; never mutates the input draft. */
export function applyEditorCommand(
  draft: DungeonDefinitionV1,
  command: EditorCommand,
  catalog: ContentCatalog,
): DungeonDefinitionV1 {
  switch (command.kind) {
    case 'patch-draft': {
      const next = {
        ...draft,
        ...command.patch,
        id: draft.id,
        authorId: draft.authorId,
        revision: draft.revision,
      };
      if (command.patch.boss && next.combat) next.combat = { ...next.combat, boss: next.boss };
      return next;
    }
    case 'add-placement': {
      const placement: PlacementV1 = {
        ...command.placement,
        position: [
          snapToGrid(command.placement.position[0]),
          0,
          snapToGrid(command.placement.position[2]),
        ],
        rotationY: normalizeRotation(command.placement.rotationY),
      };
      if (draft.placements.some((p) => p.id === placement.id)) return draft;
      return { ...draft, placements: [...draft.placements, placement] };
    }
    case 'move-placement': {
      return {
        ...draft,
        placements: draft.placements.map((p) =>
          p.id === command.placementId
            ? {
                ...p,
                position: [snapToGrid(command.position[0]), 0, snapToGrid(command.position[2])],
              }
            : p,
        ),
      };
    }
    case 'rotate-placement': {
      return {
        ...draft,
        placements: draft.placements.map((p) =>
          p.id === command.placementId
            ? { ...p, rotationY: normalizeRotation(command.rotationY) }
            : p,
        ),
      };
    }
    case 'remove-placement':
      return { ...draft, placements: draft.placements.filter((p) => p.id !== command.placementId) };
    case 'set-spawn':
      return {
        ...draft,
        spawn: { position: [snapToGrid(command.position[0]), 0, snapToGrid(command.position[2])] },
      };
    case 'set-exit':
      return {
        ...draft,
        exit: { position: [snapToGrid(command.position[0]), 0, snapToGrid(command.position[2])] },
      };
    case 'add-spawn-zone':
    case 'update-spawn-zone':
    case 'remove-spawn-zone': {
      const template = templateForDungeon(draft, catalog);
      if (!template) return draft;
      const zones = template.spawnZones;
      if (command.kind === 'remove-spawn-zone') {
        if (
          !zones.some((zone) => zone.id === command.zoneId) ||
          draft.encounters.some((encounter) => encounter.spawnZoneId === command.zoneId)
        )
          return draft;
        return { ...draft, spawnZones: zones.filter((zone) => zone.id !== command.zoneId) };
      }
      const index =
        command.kind === 'add-spawn-zone'
          ? -1
          : zones.findIndex((zone) => zone.id === command.zoneId);
      const before = zones[index];
      if (
        command.kind === 'add-spawn-zone' &&
        (zones.length >= SPAWN_ZONE_LIMIT || zones.some((zone) => zone.id === command.zone.id))
      )
        return draft;
      if (command.kind === 'update-spawn-zone' && !before) return draft;
      const values =
        command.kind === 'add-spawn-zone' ? command.zone : { ...before!, ...command.patch };
      if (![values.x, values.z, values.radius].every(Number.isFinite)) return draft;
      const radius = clamp(snapToGrid(values.radius), 2, 5);
      const zone = {
        id: values.id,
        ...fitEditorPoint(values.x, values.z, template.bounds, radius),
        radius,
      };
      if (before && before.x === zone.x && before.z === zone.z && before.radius === zone.radius)
        return draft;
      return { ...draft, spawnZones: index < 0 ? [...zones, zone] : replace(zones, index, zone) };
    }
    case 'add-encounter': {
      if (draft.encounters.some((e) => e.id === command.encounter.id)) return draft;
      return { ...draft, encounters: [...draft.encounters, command.encounter] };
    }
    case 'update-encounter': {
      return {
        ...draft,
        encounters: draft.encounters.map((e) =>
          e.id === command.encounterId
            ? {
                ...e,
                ...command.patch,
                count:
                  command.patch.count !== undefined
                    ? Math.round(clamp(command.patch.count, 1, 25))
                    : e.count,
              }
            : e,
        ),
      };
    }
    case 'remove-encounter':
      return { ...draft, encounters: draft.encounters.filter((e) => e.id !== command.encounterId) };
    case 'move-encounter': {
      const index = draft.encounters.findIndex((e) => e.id === command.encounterId);
      const next = index + command.offset;
      if (index < 0 || next < 0 || next >= draft.encounters.length) return draft;
      const encounters = [...draft.encounters];
      [encounters[index], encounters[next]] = [encounters[next]!, encounters[index]!];
      return { ...draft, encounters };
    }
    case 'set-boss-ability': {
      const selected = [...draft.boss.selectedAbilityIds] as [string, string, string];
      selected[command.slot] = command.abilityId;
      const overrides: Record<string, string> = { ...draft.boss.damageOverrides };
      for (const key of Object.keys(overrides)) {
        if (!selected.includes(key)) delete overrides[key];
      }
      const nextBoss = {
        ...draft.boss,
        selectedAbilityIds: selected as readonly [string, string, string],
        damageOverrides: overrides as DungeonDefinitionV1['boss']['damageOverrides'],
      };
      return {
        ...draft,
        boss: nextBoss,
        combat: draft.combat ? { ...draft.combat, boss: nextBoss } : draft.combat,
      };
    }
    case 'set-boss-damage': {
      if (!draft.boss.selectedAbilityIds.includes(command.abilityId)) return draft;
      const overrides = {
        ...draft.boss.damageOverrides,
        [command.abilityId]: command.damageType,
      } as DungeonDefinitionV1['boss']['damageOverrides'];
      const nextBoss = { ...draft.boss, damageOverrides: overrides };
      return {
        ...draft,
        boss: nextBoss,
        combat: draft.combat ? { ...draft.combat, boss: nextBoss } : draft.combat,
      };
    }
    case 'set-boss-archetype': {
      const archetype = catalog.bosses[command.archetypeId];
      if (!archetype) return draft;
      const selected = archetype.abilities.slice(0, 3).map((a) => a.abilityId) as [
        string,
        string,
        string,
      ];
      const overrides: Record<string, string> = {};
      for (const abilityId of selected) {
        const entry = archetype.abilities.find((a) => a.abilityId === abilityId);
        if (entry?.allowedDamageTypes[0]) overrides[abilityId] = entry.allowedDamageTypes[0];
      }
      const nextBoss = {
        ...draft.boss,
        archetypeId: command.archetypeId,
        selectedAbilityIds: selected,
        damageOverrides: overrides as DungeonDefinitionV1['boss']['damageOverrides'],
      };
      return {
        ...draft,
        boss: nextBoss,
        combat: draft.combat ? { ...draft.combat, boss: nextBoss } : draft.combat,
      };
    }
    case 'set-reward-tier': {
      const tierRewards = Object.values(catalog.rewards).filter((r) => r.tier === command.tier);
      const proposal = tierRewards[0]?.id;
      return {
        ...draft,
        rewardTier: command.tier,
        combat: draft.combat
          ? { ...draft.combat, rewardProposalId: proposal ?? draft.combat.rewardProposalId }
          : draft.combat,
      };
    }
    case 'set-rule': {
      const rules = draft.combat?.mapRules ?? [];
      const without = rules.filter((r) => r.ruleId !== command.rule.ruleId);
      const combat = draft.combat ?? {
        schemaVersion: 1 as const,
        combatRulesetVersion: catalog.combatRulesetVersion,
        boss: draft.boss,
        enemyOverrides: {},
        mapRules: [],
      };
      return {
        ...draft,
        combat: { ...combat, mapRules: [...without, command.rule] },
      };
    }
    case 'remove-rule': {
      if (!draft.combat) return draft;
      return {
        ...draft,
        combat: {
          ...draft.combat,
          mapRules: draft.combat.mapRules.filter((r) => r.ruleId !== command.ruleId),
        },
      };
    }
    case 'set-title':
      return { ...draft, title: command.title.slice(0, 80) };
    case 'set-seed':
      return {
        ...draft,
        environment: { ...draft.environment, seed: Math.max(0, Math.round(command.seed)) },
      };
    default:
      return draft;
  }
}

interface HistoryEntry {
  readonly command: EditorCommand;
  readonly before: DungeonDefinitionV1;
  readonly after: DungeonDefinitionV1;
}

export interface EditorSessionOptions {
  readonly catalog: ContentCatalog;
  readonly authorId: string;
  readonly maxHistory?: number;
}

/**
 * Command-driven editor state with deterministic undo/redo.
 * Undo restores exact JSON, never a lossy mesh-level diff.
 */
export class EditorSession {
  private draft: DungeonDefinitionV1;
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];
  private readonly catalog: ContentCatalog;
  private readonly authorId: string;
  private readonly maxHistory: number;
  private cachedValidation?: ValidationResult;

  constructor(draft: DungeonDefinitionV1, options: EditorSessionOptions) {
    this.draft = JSON.parse(JSON.stringify(draft)) as DungeonDefinitionV1;
    this.catalog = options.catalog;
    this.authorId = options.authorId;
    this.maxHistory = options.maxHistory ?? 200;
  }

  get draftId(): string {
    return this.draft.id;
  }

  getDraft(): DungeonDefinitionV1 {
    return JSON.parse(JSON.stringify(this.draft)) as DungeonDefinitionV1;
  }

  getAuthorId(): string {
    return this.authorId;
  }

  execute(command: EditorCommand): {
    readonly changed: boolean;
    readonly diagnostics: readonly import('@arpg/game-domain').ValidationDiagnostic[];
  } {
    const before = this.draft;
    const after = applyEditorCommand(before, command, this.catalog);
    if (after === before) return { changed: false, diagnostics: [] };
    this.draft = after;
    this.undoStack.push({ command, before, after });
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack.length = 0;
    this.cachedValidation = undefined;
    const validation = this.validate();
    return {
      changed: true,
      diagnostics: validation.diagnostics.filter((d) => d.severity === 'error'),
    };
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.draft = entry.before;
    this.cachedValidation = undefined;
    this.redoStack.push(entry);
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;
    this.draft = entry.after;
    this.cachedValidation = undefined;
    this.undoStack.push(entry);
    return true;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  historySize(): { undo: number; redo: number } {
    return { undo: this.undoStack.length, redo: this.redoStack.length };
  }

  validate(): ValidationResult {
    return (this.cachedValidation ??= validateDungeon(this.draft, this.catalog));
  }

  compile(): CompiledDungeon {
    return compileDungeon(this.draft, this.catalog);
  }

  /** Exact JSON hash used by playtest and publish; the draft is the source of truth. */
  draftHash(): string {
    return hashData(this.draft);
  }

  replaceDraft(draft: DungeonDefinitionV1): void {
    this.draft = JSON.parse(JSON.stringify(draft)) as DungeonDefinitionV1;
    this.cachedValidation = undefined;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  toJSON(): DungeonDefinitionV1 {
    return this.getDraft();
  }

  static fromJSON(
    json: string,
    options: EditorSessionOptions,
  ): { readonly ok: boolean; readonly session?: EditorSession; readonly error?: string } {
    try {
      const parsed = JSON.parse(json) as DungeonDefinitionV1;
      if (!parsed || parsed.schemaVersion !== 1)
        return { ok: false, error: 'Not a DungeonDefinitionV1 document' };
      return { ok: true, session: new EditorSession(parsed, options) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}

/** "Copy the test level" flow: a fresh draft id and revision, same content. */
export function copyDraft(
  source: DungeonDefinitionV1,
  authorId: string,
  id: string,
  title: string,
): DungeonDefinitionV1 {
  return {
    ...JSON.parse(JSON.stringify(source)),
    id,
    title,
    authorId,
    revision: 1,
  } as DungeonDefinitionV1;
}

export function nextPlacementId(draft: DungeonDefinitionV1, prefix = 'p'): string {
  let index = draft.placements.length + 1;
  let candidate = `${prefix}-${index}`;
  const existing = new Set(draft.placements.map((p) => p.id));
  while (existing.has(candidate)) {
    index += 1;
    candidate = `${prefix}-${index}`;
  }
  return candidate;
}

export function nextEncounterId(draft: DungeonDefinitionV1): string {
  let index = draft.encounters.length + 1;
  let candidate = `wave-${index}`;
  const existing = new Set(draft.encounters.map((e) => e.id));
  while (existing.has(candidate)) {
    index += 1;
    candidate = `wave-${index}`;
  }
  return candidate;
}

export function addPlacementCommand(
  draft: DungeonDefinitionV1,
  prefabId: string,
  x: number,
  z: number,
  rotationY = 0,
): EditorCommand {
  return {
    kind: 'add-placement',
    placement: {
      id: nextPlacementId(draft),
      prefabId,
      position: [snapToGrid(x), 0, snapToGrid(z)],
      rotationY: normalizeRotation(rotationY),
    },
  };
}

/** Blank-but-playable draft used by "new map" in the editor. */
export function createStarterDraft(
  catalog: ContentCatalog,
  authorId: string,
  id: string,
  title: string,
  templateId?: string,
): DungeonDefinitionV1 {
  const template = templateId ? catalog.templates[templateId] : Object.values(catalog.templates)[0];
  if (!template) throw new Error('No approved template in catalog');
  const arena = template.arenas[0];
  const archetype = Object.values(catalog.bosses)[0];
  if (!template || !arena || !archetype)
    throw new Error('No approved template or boss archetype in catalog');
  const selected = archetype.abilities.slice(0, 3);
  const abilityIds = selected.map((a) => a.abilityId) as [string, string, string];
  const overrides: Record<string, string> = {};
  for (const ability of selected) {
    const first = ability.allowedDamageTypes[0];
    if (first) overrides[ability.abilityId] = first;
  }
  const firstMob = Object.values(catalog.mobs)[0];
  const firstZone = template.spawnZones[0];
  const boss = {
    archetypeId: archetype.id,
    arenaId: arena.id,
    selectedAbilityIds: abilityIds,
    damageOverrides: overrides as DungeonDefinitionV1['boss']['damageOverrides'],
  };
  return {
    schemaVersion: 1,
    id,
    revision: 1,
    title,
    authorId,
    templateId: template.id,
    environment: { seed: 1, themeId: template.themeId },
    placements: [],
    spawn: { position: [template.startPoint.x, template.floorY, template.startPoint.z] },
    exit: { position: [template.exitPoint.x, template.floorY, template.exitPoint.z] },
    encounters:
      firstMob && firstZone
        ? [{ id: 'wave-1', mobId: firstMob.id, count: 2, spawnZoneId: firstZone.id }]
        : [],
    boss,
    rewardTier: 'standard',
    combat: {
      schemaVersion: 1,
      combatRulesetVersion: catalog.combatRulesetVersion,
      boss,
      enemyOverrides: {},
      mapRules: [],
    },
  };
}
