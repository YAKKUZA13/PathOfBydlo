import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import {
  CharacterAnimator,
  blendCharacterPoses,
  type CharacterAnimationEvent,
  type CharacterPartPose,
} from '@voxkera/voxel-core';
import type { EntitySnapshot } from '@arpg/game-domain';

/** Game-owned clip selection; the engine only samples and composes rigid poses. */
export function actionAnimationClip(actionId: string): string {
  if (/sigil|bolt|cast|summon|nova|beam/.test(actionId)) return 'cast';
  if (/heavy|slam|rupture/.test(actionId)) return 'heavy';
  return 'attack';
}

export interface CharacterPresentationFrame {
  readonly pose: CharacterPartPose[];
  readonly events: CharacterAnimationEvent[];
  readonly actionInstanceId: string | undefined;
  readonly hurt: boolean;
}

/** Independent locomotion, upper-body action and local hurt presentation layers.
 * Action identity, not render frames or phase changes, controls restarts.
 * Simulation snapshots remain authoritative for combat; markers are visual only.
 */
export class CharacterPresentationAnimator {
  private readonly base: CharacterAnimator;
  private readonly action: CharacterAnimator;
  private readonly hurt: CharacterAnimator;
  private readonly clips: Set<string>;
  private readonly upperBody: string[];
  private readonly hurtParts: string[];
  private baseClip = '';
  private actionKey = '';
  private lastHp: number | undefined;
  private hurtRemaining = 0;

  constructor(recipe: CharacterRecipeV1) {
    const parts = recipe.parts.map((part) => part.id);
    this.base = new CharacterAnimator(recipe.clips, parts);
    this.action = new CharacterAnimator(recipe.clips, parts);
    this.hurt = new CharacterAnimator(recipe.clips, parts);
    this.clips = new Set(recipe.clips.map((clip) => clip.id));
    // These authored characters use a spine subtree for upper-body action.
    // Non-humanoid content instead limits the overlay to its authored tracks.
    const upper = new Set<string>();
    if (parts.includes('spine')) {
      upper.add('spine');
      for (let changed = true; changed; ) {
        changed = false;
        for (const part of recipe.parts)
          if (part.parent && upper.has(part.parent) && !upper.has(part.id)) {
            upper.add(part.id);
            changed = true;
          }
      }
    } else {
      for (const clip of recipe.clips)
        if (['attack', 'heavy', 'cast'].includes(clip.id)) {
          clip.tracks.forEach((track) => upper.add(track.part));
        }
    }
    this.upperBody = [...upper];
    this.hurtParts =
      recipe.clips.find((clip) => clip.id === 'hurt')?.tracks.map((track) => track.part) ?? [];
  }

  advance(
    entity: Pick<EntitySnapshot, 'hp' | 'locomotion' | 'action'>,
    dt: number,
  ): CharacterPresentationFrame {
    if (!Number.isFinite(dt) || dt < 0 || dt > 1)
      throw new Error('Presentation dt must be in [0,1] seconds');
    const dead = entity.hp <= 0;
    const dodging = entity.locomotion === 'dodge';
    if (!dead && this.lastHp !== undefined && entity.hp < this.lastHp && this.clips.has('hurt')) {
      this.hurtRemaining = 0.22;
      this.hurt.play('hurt', { restart: true, fadeSeconds: 0.04 });
    }
    this.lastHp = entity.hp;
    const requestedBase = dead
      ? 'die'
      : dodging
        ? 'dodge'
        : entity.locomotion === 'walk' || entity.locomotion === 'sprint'
          ? 'walk'
          : 'idle';
    const baseClip = this.clips.has(requestedBase)
      ? requestedBase
      : this.clips.has('idle')
        ? 'idle'
        : '';
    if (baseClip !== this.baseClip) {
      this.baseClip = baseClip;
      if (baseClip) this.base.play(baseClip, { restart: true, fadeSeconds: 0.08 });
      else this.base.stop();
    }
    const requestedAction = entity.action ? actionAnimationClip(entity.action.actionId) : '';
    const actionClip = this.clips.has(requestedAction)
      ? requestedAction
      : this.clips.has('cast')
        ? 'cast'
        : '';
    const actionKey =
      !dead && !dodging && entity.action && actionClip
        ? `${entity.action.instanceId}:${entity.action.startTick}:${actionClip}`
        : '';
    if (actionKey !== this.actionKey) {
      this.actionKey = actionKey;
      if (actionKey) this.action.play(actionClip, { restart: true, fadeSeconds: 0.08 });
      else this.action.stop();
    }
    const base = this.base.advance(!dead && entity.locomotion === 'sprint' ? dt * 1.35 : dt);
    const action = this.action.advance(dt),
      hurt = this.hurt.advance(dt);
    let pose = base.pose;
    if (actionKey) pose = blendCharacterPoses(pose, action.pose, { mask: this.upperBody });
    const hurtActive = !dead && !dodging && this.hurtRemaining > 0;
    if (hurtActive)
      pose = blendCharacterPoses(pose, hurt.pose, {
        mask: this.hurtParts,
        weight: Math.min(1, this.hurtRemaining / 0.08),
      });
    this.hurtRemaining = Math.max(0, this.hurtRemaining - dt);
    return {
      pose,
      events: [...base.events, ...action.events, ...hurt.events],
      actionInstanceId: actionKey ? entity.action!.instanceId : undefined,
      hurt: hurtActive,
    };
  }
}
