import { clampMoveIntent, type CombatCommand, type Vec2 } from '@arpg/game-domain';
import type { InputSource } from './types';

type PendingAction = 'basic' | 'skill1' | 'skill2' | 'skill3' | 'dodge' | 'heal' | 'parry';

/**
 * Touch adapter driven by the React virtual sticks. Left stick moves; right
 * stick/drag aims; buttons cast in the current aim direction. No aim assist.
 */
export class TouchInput implements InputSource {
  private move: Vec2 = { x: 0, z: 0 };
  private aim: Vec2 = { x: 0, z: -1 };
  private guard = false;
  private sprint = false;
  private readonly pending: PendingAction[] = [];
  private lastMove: Vec2 = { x: 0, z: 0 };
  private lastAim: Vec2 = { x: 0, z: -1 };
  private basicHoldTick = 0;
  private aimPoint: Vec2 | null = null;
  private lastSprint = false;
  private lastGuard = false;
  private lastWasPoint = false;
  private basicHeld = false;
  setBasicHeld(held: boolean): void {
    this.basicHeld = held;
  }
  reset(): void {
    this.basicHeld = false;
    this.basicHoldTick = 0;
    this.aimPoint = null;
    this.move = { x: 0, z: 0 };
    this.lastMove = { x: 1, z: 1 };
    this.sprint = false;
    this.guard = false;
    this.lastSprint = true;
    this.lastGuard = true;
    this.pending.length = 0;
  }

  setMove(x: number, z: number): void {
    this.move = clampMoveIntent({ x, z });
  }

  setAim(x: number, z: number): void {
    const aim = clampMoveIntent({ x, z });
    if (Math.hypot(aim.x, aim.z) > 0.1) {
      this.aim = aim;
      this.aimPoint = null;
    }
  }

  getAimDirection(): Vec2 {
    return this.aim;
  }

  setAimPoint(point: Vec2 | null): void {
    this.aimPoint = point;
  }

  setSprint(enabled: boolean): void {
    this.sprint = enabled;
  }

  setGuard(enabled: boolean): void {
    this.guard = enabled;
  }

  press(action: PendingAction): void {
    this.pending.push(action);
  }

  sample(tick: number, actorId: string): CombatCommand[] {
    const commands: CombatCommand[] = [];
    if (this.basicHeld && tick >= this.basicHoldTick) {
      this.basicHoldTick = tick + 5;
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'basic' });
    }
    if (
      Math.abs(this.move.x - this.lastMove.x) > 0.02 ||
      Math.abs(this.move.z - this.lastMove.z) > 0.02
    ) {
      this.lastMove = this.move;
      commands.push({ kind: 'move', tick, actorId, dir: this.move });
    }
    const aimKey = this.aimPoint ?? this.aim;
    const aimChanged =
      Boolean(this.aimPoint) !== this.lastWasPoint ||
      !this.lastAim ||
      Math.abs(aimKey.x - this.lastAim.x) > 0.02 ||
      Math.abs(aimKey.z - this.lastAim.z) > 0.02;
    if (aimChanged) {
      this.lastAim = aimKey;
      this.lastWasPoint = Boolean(this.aimPoint);
      commands.push({
        kind: 'aim',
        tick,
        actorId,
        target: this.aimPoint
          ? { kind: 'worldPoint', value: this.aimPoint }
          : { kind: 'direction', value: this.aim },
      });
    }
    if (this.sprint !== this.lastSprint) {
      commands.push({ kind: 'sprint', tick, actorId, enabled: this.sprint });
      this.lastSprint = this.sprint;
    }
    if (this.guard !== this.lastGuard) {
      commands.push({ kind: 'guard', tick, actorId, enabled: this.guard });
      this.lastGuard = this.guard;
    }

    while (this.pending.length > 0) {
      const action = this.pending.shift()!;
      switch (action) {
        case 'basic':
          if (tick >= this.basicHoldTick) {
            this.basicHoldTick = tick + 5;
            commands.push({ kind: 'action-start', tick, actorId, actionId: 'basic' });
          }
          break;
        case 'skill1':
        case 'skill2':
        case 'skill3':
          commands.push({ kind: 'action-start', tick, actorId, actionId: action });
          break;
        case 'dodge':
          commands.push({ kind: 'dodge', tick, actorId, dir: this.move });
          break;
        case 'heal':
          commands.push({ kind: 'use-heal', tick, actorId });
          break;
        case 'parry':
          commands.push({ kind: 'parry', tick, actorId });
          break;
      }
    }
    return commands;
  }

  dispose(): void {
    this.pending.length = 0;
  }
}
