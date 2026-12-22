import { clampMoveIntent, type CombatCommand, type Vec2 } from '@arpg/game-domain';
import { DEFAULT_BINDINGS, moveVector, type KeyBindings, type InputSource } from './types';

export interface KeyboardMouseOptions {
  readonly canvas: HTMLCanvasElement;
  readonly toWorld: (clientX: number, clientY: number) => Vec2 | null;
  readonly bindings?: KeyBindings;
  readonly isBlocked?: () => boolean;
  readonly onPause?: () => void;
  readonly onDebug?: () => void;
  readonly onPress?: (key: string) => void;
  readonly onAction?: (action: 'basic' | 'skill1' | 'skill2' | 'skill3' | 'dodge' | 'heal') => void;
}

/**
 * Keyboard + mouse adapter. The adapter only produces intents; it never computes
 * hits, damage or cooldowns (COMBAT_SYSTEM В§2.3).
 */
export class KeyboardMouseInput implements InputSource {
  private readonly pressed = new Set<string>();
  private readonly mouse = { left: false, right: false };
  private aimPoint: Vec2 | null = null;
  private aimDirty = false;
  private lastAim: Vec2 | null = null;
  private sprint = false;
  private guard = false;
  private readonly listeners: (() => void)[] = [];
  private readonly bindings: KeyBindings;
  private basicHoldTick = 0;
  private pendingBasic = false;
  private pendingHeal = false;
  private pendingDodge: Vec2 | null = null;
  private disposed = false;
  reset(): void {
    this.pressed.clear();
    this.mouse.left = false;
    this.mouse.right = false;
    this.pendingBasic = false;
    this.pendingHeal = false;
    this.pendingDodge = null;
    this.sprint = false;
    this.guard = false;
    this.aimDirty = true;
  }

  constructor(private readonly options: KeyboardMouseOptions) {
    this.bindings = options.bindings ?? DEFAULT_BINDINGS;
    const keyDown = (event: KeyboardEvent): void => {
      if (event.code === this.bindings.pause) {
        event.preventDefault();
        if (!event.repeat) options.onPause?.();
        return;
      }
      if (options.isBlocked?.()) return;
      if (this.isGameplayCode(event.code) || event.code === this.bindings.pause)
        event.preventDefault();
      if (event.repeat) return;
      if (options.onPress) {
        for (const key of ['basic','skill1','skill2','skill3','dodge','parry','guard','sprint','heal'] as const) {
          if (event.code === this.bindings[key]) options.onPress(key === 'heal' ? 'use-heal' : key);
        }
      }
      if (event.code === this.bindings.heal) this.pendingHeal = true;
      this.pressed.add(event.code);
      if (event.code === this.bindings.dodge) this.pendingDodge = this.movementIntent();
      if (event.code === this.bindings.pause) options.onPause?.();
      if (event.code === this.bindings.debug) options.onDebug?.();
    };
    const keyUp = (event: KeyboardEvent): void => {
      this.pressed.delete(event.code);
    };
    const blur = (): void => {
      this.reset();
    };
    const pointerMove = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      const world = options.toWorld(event.clientX, event.clientY);
      if (world) {
        this.aimPoint = world;
        this.aimDirty = true;
      }
    };
    const pointerDown = (event: PointerEvent): void => {
      if (options.isBlocked?.() || event.pointerType === 'touch') return;
      if (event.button === 0) {
        options.onPress?.('basic');
        this.mouse.left = true;
        this.pendingBasic = true;
      }
      if (event.button === 2) this.mouse.right = true;
      if (event.button === 0) {
        const world = options.toWorld(event.clientX, event.clientY);
        if (world) {
          this.aimPoint = world;
          this.aimDirty = true;
        }
      }
      options.canvas.focus();
    };
    const pointerUp = (event: PointerEvent): void => {
      if (event.button === 0) this.mouse.left = false;
      if (event.button === 2) this.mouse.right = false;
    };
    const contextMenu = (event: Event): void => event.preventDefault();

    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', blur);
    options.canvas.addEventListener('pointermove', pointerMove);
    options.canvas.addEventListener('pointerdown', pointerDown);
    window.addEventListener('pointerup', pointerUp);
    options.canvas.addEventListener('contextmenu', contextMenu);
    this.listeners.push(
      () => window.removeEventListener('keydown', keyDown),
      () => window.removeEventListener('keyup', keyUp),
      () => window.removeEventListener('blur', blur),
      () => options.canvas.removeEventListener('pointermove', pointerMove),
      () => options.canvas.removeEventListener('pointerdown', pointerDown),
      () => window.removeEventListener('pointerup', pointerUp),
      () => options.canvas.removeEventListener('contextmenu', contextMenu),
    );
  }

  private isGameplayCode(code: string): boolean {
    const b = this.bindings;
    return [
      b.moveForward,
      b.moveBack,
      b.moveLeft,
      b.moveRight,
      b.skill1,
      b.skill2,
      b.skill3,
      b.dodge,
      b.sprint,
      b.guard,
      b.parry,
      b.heal,
    ].includes(code);
  }

  private movementIntent(): Vec2 {
    const b = this.bindings;
    const forward = Number(this.pressed.has(b.moveForward)) - Number(this.pressed.has(b.moveBack));
    const right = Number(this.pressed.has(b.moveRight)) - Number(this.pressed.has(b.moveLeft));
    return moveVector(forward, right);
  }

  sample(tick: number, actorId: string): CombatCommand[] {
    if (this.disposed) return [];
    const commands: CombatCommand[] = [];
    const b = this.bindings;
    const move = this.movementIntent();
    commands.push({ kind: 'move', tick, actorId, dir: move });

    if (this.aimPoint && (this.aimDirty || !sameAim(this.lastAim, this.aimPoint))) {
      commands.push({
        kind: 'aim',
        tick,
        actorId,
        target: { kind: 'worldPoint', value: this.aimPoint },
      });
      this.lastAim = this.aimPoint;
      this.aimDirty = false;
    }

    const wantsSprint = this.pressed.has(b.sprint);
    if (wantsSprint !== this.sprint) {
      this.sprint = wantsSprint;
      commands.push({ kind: 'sprint', tick, actorId, enabled: wantsSprint });
    }
    const wantsGuard = this.pressed.has(b.guard);
    if (wantsGuard !== this.guard) {
      this.guard = wantsGuard;
      commands.push({ kind: 'guard', tick, actorId, enabled: wantsGuard });
    }

    const consume = (code: string): boolean => {
      if (!this.pressed.has(code)) return false;
      this.pressed.delete(code);
      return true;
    };

    if (
      (this.pendingBasic || this.mouse.left || this.pressed.has(b.basic)) &&
      tick >= this.basicHoldTick
    ) {
      this.pendingBasic = false;
      this.basicHoldTick = tick + 5;
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'basic' });
    }
    if (this.pendingBasic && tick < this.basicHoldTick) {
      // Keep a very fast click pending until the next window opens.
    }
    if (consume(b.skill1))
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'skill1' });
    if (consume(b.skill2))
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'skill2' });
    if (consume(b.skill3))
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'skill3' });
    if (this.pendingDodge) {
      commands.push({ kind: 'dodge', tick, actorId, dir: this.pendingDodge });
      this.pendingDodge = null;
    }
    if (consume(b.parry)) commands.push({ kind: 'parry', tick, actorId });
    if (this.pendingHeal) {
      this.pendingHeal = false;
      commands.push({ kind: 'use-heal', tick, actorId });
    }

    return commands;
  }

  consumePressed(code: string): boolean {
    if (!this.pressed.has(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  hasPointerAim(): boolean {
    return this.aimPoint !== null;
  }

  dispose(): void {
    this.disposed = true;
    for (const remove of this.listeners) remove();
    this.listeners.length = 0;
  }
}

function sameAim(a: Vec2 | null, b: Vec2 | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.z - b.z) < 0.01;
}

export function directionTo(from: Vec2, to: Vec2): Vec2 {
  return clampMoveIntent({ x: to.x - from.x, z: to.z - from.z });
}
