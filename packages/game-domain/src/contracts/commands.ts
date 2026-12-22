import type { EntityId, Tick, Vec2 } from './core';

/** Manual aim target. Never snapped to an enemy (manual-aim policy). */
export type AimTarget =
  | { readonly kind: 'direction'; readonly value: Vec2; readonly distance?: number }
  | { readonly kind: 'worldPoint'; readonly value: Vec2 };

export const SKILL_BUFFER_TICKS = 12;

export type ResourceKind = 'mana' | 'secondary';

/**
 * Device-agnostic commands. Input adapters produce these; simulation validates
 * and sanitizes. `tick` is the intended simulation tick.
 */
export type CombatCommand =
  | { readonly kind: 'move'; readonly tick: Tick; readonly actorId: EntityId; readonly dir: Vec2 }
  | {
      readonly kind: 'aim';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly target: AimTarget;
    }
  | {
      readonly kind: 'action-start';
      readonly buffered?: true;
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly actionId: string;
    }
  | {
      readonly kind: 'action-release';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly actionId: string;
    }
  | { readonly kind: 'dodge'; readonly tick: Tick; readonly actorId: EntityId; readonly dir: Vec2 }
  | {
      readonly kind: 'sprint';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly enabled: boolean;
    }
  | {
      readonly kind: 'guard';
      readonly tick: Tick;
      readonly actorId: EntityId;
      readonly enabled: boolean;
    }
  | { readonly kind: 'clear-input'; readonly tick: Tick; readonly actorId: EntityId }
  | { readonly kind: 'parry'; readonly tick: Tick; readonly actorId: EntityId }
  | { readonly kind: 'use-heal'; readonly tick: Tick; readonly actorId: EntityId };

export const COMMAND_KINDS: readonly CombatCommand['kind'][] = [
  'move',
  'aim',
  'action-start',
  'action-release',
  'clear-input',
  'dodge',
  'sprint',
  'guard',
  'parry',
  'use-heal',
];

export interface CommandValidation {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface ProjectileWarning {
  readonly direction: Vec2;
  readonly offset: number;
  readonly length: number;
  readonly radius: number;
}

export interface ActionInstance {
  readonly shardExit?: Vec2;
  readonly counter?: boolean;
  readonly trajectories?: readonly ProjectileWarning[];
  readonly instanceId: string;
  readonly actorId: EntityId;
  readonly actionId: string;
  readonly startTick: Tick;
  readonly activeStartTick: Tick;
  readonly activeEndTick: Tick;
  readonly endTick: Tick;
  readonly snapshotHash: string;
  readonly committedMana: number;
  readonly committedSecondary: number;
  /** Aim captured at activation (skills are retargetable until activeStart). */
  readonly aimPoint: Vec2;
  /** Actual cast direction, independent of later caster movement. Optional for older snapshots. */
  readonly direction?: Vec2;
}

export type ActionPhase = 'windup' | 'active' | 'recovery';

export function phaseAt(action: ActionInstance, tick: Tick): ActionPhase | 'finished' {
  if (tick < action.activeStartTick) return 'windup';
  if (tick < action.activeEndTick) return 'active';
  if (tick < action.endTick) return 'recovery';
  return 'finished';
}

export type LocomotionState = 'idle' | 'walk' | 'sprint' | 'dodge' | 'knockback';
