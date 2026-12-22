import { clampMoveIntent, type CombatCommand, type Vec2 } from '@arpg/game-domain';
import type { InputSource } from './types';

export const DEFAULT_PAD_BINDINGS = {
  basic: 7,
  skill1: 2,
  skill2: 3,
  skill3: 1,
  dodge: 0,
  sprint: 10,
  guard: 6,
  parry: 4,
  heal: 5,
  pause: 9,
};
export type PadBindings = typeof DEFAULT_PAD_BINDINGS;
export function readPadBindings(): PadBindings {
  try {
    const raw = JSON.parse(localStorage.getItem('arpg.padBindings') ?? '{}');
    return Object.fromEntries(
      Object.entries(DEFAULT_PAD_BINDINGS).map(([k, v]) => [
        k,
        Number.isInteger(raw[k]) && raw[k] >= 0 && raw[k] <= 15 ? raw[k] : v,
      ]),
    ) as PadBindings;
  } catch {
    return DEFAULT_PAD_BINDINGS;
  }
}
export function writePadBindings(value: PadBindings) {
  try {
    localStorage.setItem('arpg.padBindings', JSON.stringify(value));
  } catch {}
}
interface ButtonState {
  pressed: boolean;
  wasPressed: boolean;
}

function readButton(pad: Gamepad, index: number): boolean {
  return Boolean(pad.buttons[index]?.pressed);
}

function axis(pad: Gamepad, index: number): number {
  const value = pad.axes[index] ?? 0;
  return Math.abs(value) < 0.15 ? 0 : value;
}

export interface GamepadOptions {
  readonly onPause?: () => void;
  readonly bindings?: PadBindings;
}

/**
 * Gamepad adapter: manual aim only (right stick direction), no lock-on.
 * Face buttons map to three skill slots + dodge; sticks never produce a target.
 */
export class GamepadInput implements InputSource {
  private lastAim: Vec2 | null = null;
  private distance = 7;
  private readonly bindings: PadBindings;
  private lastMove: Vec2 = { x: 0, z: 0 };
  private sprint = false;
  private guard = false;
  private basicHoldTick = 0;
  private readonly buttons: Record<string, ButtonState> = {};
  private disposed = false;
  private pauseHeld = false;
  reset(): void {
    this.lastMove = { x: 0, z: 0 };
    this.lastAim = null;
    this.guard = false;
    this.sprint = false;
    this.basicHoldTick = 0;
    // Preserve rising-edge history across pauses until the physical button is released.
    for (const key of Object.keys(this.buttons)) {
      if (!this.buttons[key]?.pressed) delete this.buttons[key];
    }
  }

  constructor(private readonly options: GamepadOptions = {}) {
    this.bindings = options.bindings ?? readPadBindings();
  }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (pad && pad.connected) return pad;
    }
    return null;
  }

  private edge(name: string, pressed: boolean): boolean {
    const state = (this.buttons[name] ??= { pressed: false, wasPressed: false });
    state.wasPressed = state.pressed;
    state.pressed = pressed;
    return pressed && !state.wasPressed;
  }

  sample(tick: number, actorId: string): CombatCommand[] {
    if (this.disposed) return [];
    const pad = this.pad();
    if (!pad) {
      this.pauseHeld = false;
      for (const key of Object.keys(this.buttons)) delete this.buttons[key];
      const release = Math.hypot(this.lastMove.x, this.lastMove.z) > 0 || this.guard || this.sprint;
      this.reset();
      return release
        ? [
            { kind: 'move', tick, actorId, dir: { x: 0, z: 0 } },
            { kind: 'guard', tick, actorId, enabled: false },
            { kind: 'sprint', tick, actorId, enabled: false },
          ]
        : [];
    }
    const commands: CombatCommand[] = [];

    const move = clampMoveIntent({ x: axis(pad, 0), z: -axis(pad, 1) });
    if (Math.abs(move.x - this.lastMove.x) > 0.02 || Math.abs(move.z - this.lastMove.z) > 0.02) {
      this.lastMove = move;
      commands.push({ kind: 'move', tick, actorId, dir: move });
    }

    const adjust =
      (this.edge('farther', readButton(pad, 12)) ? 1 : 0) -
      (this.edge('closer', readButton(pad, 13)) ? 1 : 0);
    this.distance = Math.max(1, Math.min(12, this.distance + adjust));
    if (adjust && this.lastAim)
      commands.push({
        kind: 'aim',
        tick,
        actorId,
        target: { kind: 'direction', value: this.lastAim, distance: this.distance },
      });
    const aim = clampMoveIntent({ x: axis(pad, 2), z: -axis(pad, 3) });
    if (Math.hypot(aim.x, aim.z) > 0.2) {
      if (
        !this.lastAim ||
        Math.abs(aim.x - this.lastAim.x) > 0.02 ||
        Math.abs(aim.z - this.lastAim.z) > 0.02
      ) {
        this.lastAim = aim;
        commands.push({
          kind: 'aim',
          tick,
          actorId,
          target: { kind: 'direction', value: aim, distance: this.distance },
        });
      }
    }

    const wantsSprint = readButton(pad, this.bindings.sprint);
    if (this.edge('sprint', wantsSprint) || wantsSprint !== this.sprint) {
      this.sprint = wantsSprint;
      commands.push({ kind: 'sprint', tick, actorId, enabled: wantsSprint });
    }
    const wantsGuard = readButton(pad, this.bindings.guard);
    if (this.edge('guard', wantsGuard) || wantsGuard !== this.guard) {
      this.guard = wantsGuard;
      commands.push({ kind: 'guard', tick, actorId, enabled: wantsGuard });
    }

    if (readButton(pad, this.bindings.basic) && tick >= this.basicHoldTick) {
      this.basicHoldTick = tick + 5;
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'basic' });
    }
    if (this.edge('skill1', readButton(pad, this.bindings.skill1))) {
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'skill1' });
    }
    if (this.edge('skill2', readButton(pad, this.bindings.skill2))) {
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'skill2' });
    }
    if (this.edge('skill3', readButton(pad, this.bindings.skill3))) {
      commands.push({ kind: 'action-start', tick, actorId, actionId: 'skill3' });
    }
    if (this.edge('heal', readButton(pad, this.bindings.heal))) {
      commands.push({ kind: 'use-heal', tick, actorId });
    }
    if (this.edge('dodge', readButton(pad, this.bindings.dodge))) {
      commands.push({ kind: 'dodge', tick, actorId, dir: move });
    }
    if (this.edge('parry', readButton(pad, this.bindings.parry))) {
      commands.push({ kind: 'parry', tick, actorId });
    }
    const wantsPause = readButton(pad, this.bindings.pause);
    const pauseEdge = wantsPause && !this.pauseHeld;
    this.pauseHeld = wantsPause;
    if (pauseEdge) this.options.onPause?.();
    return commands;
  }

  dispose(): void {
    this.disposed = true;
  }
}
