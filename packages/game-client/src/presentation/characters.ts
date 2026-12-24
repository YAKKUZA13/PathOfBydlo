import type { Scene } from '@babylonjs/core/scene.js';
import { compileCharacterAsset } from '@voxkera/voxel-core';
import {
  createCharacterAssetTemplate,
  type CharacterTemplate,
  type CharacterInstance,
  type CharacterMaterialOverrides,
} from '@voxkera/voxel-babylon';
import { CharacterPresentationAnimator } from './animation';

export interface CharacterTemplateHandle {
  readonly id: string;
  readonly height: number;
  readonly template: CharacterTemplate;
  readonly liveInstances: number;
  instantiate(): CharacterInstance;
  createAnimator(): CharacterPresentationAnimator;
  dispose(): void;
}

/** Authored models are ~22 voxels tall; these map them onto world heights. */
export const CHARACTER_TARGET_HEIGHT: Record<string, number> = {
  witch: 1.85,
  knight: 2.37, // Normalized with the upright blade in the bind pose.
  'rime-sentry': 3.0,
  'grove-guardian': 3.6,
  'cinder-spider': 1.75,
  'ash-stalker': 1.45,
  'crypt-channeler': 2.05,
  'chaos-construct': 3.6,
  'grief-king': 4.45,
  'eclipse-lord': 4.15,
  'bone-tyrant': 3.4,
  'frost-warden': 3.0,
  'ember-widow': 1.75,
  druid: 1.95,
  'druid-bear': 1.65,
  'druid-wolf': 1.2,
  ranger: 1.85,
  'abyss-wisp': 0.75,
};

/**
 * Character assets are the real CharacterRecipeV1 contract: validate, compile,
 * then create one shared template per asset. Closing a template keeps live
 * instances until their own dispose (Voxkera ownership rule).
 */
export class CharacterLibrary {
  private readonly templates = new Map<string, CharacterTemplateHandle>();
  private readonly families = new Set<CharacterTemplateHandle>();
  private readonly sources = new Map<string, string>();
  private closed = false;

  constructor(private readonly scene: Scene) {}

  load(id: string, recipeJson: unknown): CharacterTemplateHandle {
    if (this.closed) throw new Error('Character library has been disposed');
    const source = JSON.stringify(recipeJson);
    const existing = this.templates.get(id);
    if (existing && this.sources.get(id) === source) return existing;
    const compiled = compileCharacterAsset(recipeJson);
    if (!compiled.ok) {
      throw new Error(
        `Character '${id}' failed compilation: ` +
          compiled.errors.map((error) => `${error.path} ${error.message}`).join('; '),
      );
    }
    const height = CHARACTER_TARGET_HEIGHT[id] ?? 1.8;
    // The engine owns normalization, grounding and material allocation. Keep
    // authored luminous regions; lift only non-emissive palette entries.
    const palette: Record<string, NonNullable<CharacterMaterialOverrides['palette']>[string]> = {};
    for (const entry of compiled.asset.recipe.palette) {
      if (!entry.surface?.emissive?.some((value) => value > 0) || !entry.surface.emissiveStrength) {
        palette[entry.id] = {
          emissive: [entry.color[0] * 0.25, entry.color[1] * 0.25, entry.color[2] * 0.25],
          emissiveStrength: 0.65,
          useEmissiveAsIllumination: false,
        };
      }
    }
    const template = createCharacterAssetTemplate(this.scene, compiled.asset, {
      targetHeight: height,
      origin: 'ground',
      materials: { palette },
    });
    const handle: CharacterTemplateHandle = {
      id,
      height,
      template,
      get liveInstances() {
        return template.liveInstances;
      },
      instantiate() {
        return template.instantiate();
      },
      createAnimator() {
        return new CharacterPresentationAnimator(compiled.asset.recipe);
      },
      dispose() {
        template.dispose();
      },
    };
    this.templates.set(id, handle);
    this.families.add(handle);
    this.sources.set(id, source);
    existing?.dispose();
    return handle;
  }

  has(id: string): boolean {
    return this.templates.has(id);
  }

  get(id: string): CharacterTemplateHandle | undefined {
    return this.templates.get(id);
  }

  liveInstancesTotal(): number {
    let total = 0;
    for (const template of this.families) {
      total += template.liveInstances;
      if (template.liveInstances === 0 && this.templates.get(template.id) !== template)
        this.families.delete(template);
    }
    return total;
  }

  dispose(): void {
    this.closed = true;
    for (const template of this.families) template.dispose();
    this.templates.clear();
    this.sources.clear();
    this.liveInstancesTotal(); // Keep accounting for live actors outlasting close.
  }
}

export interface CharacterClipSet {
  readonly idle: string;
  readonly walk: string;
  readonly attack: string;
  readonly heavy: string;
  readonly cast: string;
  readonly hurt: string;
  readonly die: string;
  readonly dodge: string;
}

export const DEFAULT_CLIPS: CharacterClipSet = {
  idle: 'idle',
  walk: 'walk',
  attack: 'attack',
  heavy: 'heavy',
  cast: 'cast',
  hurt: 'hurt',
  die: 'die',
  dodge: 'dodge',
};
