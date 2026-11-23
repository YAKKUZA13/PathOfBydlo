import { clampMoveIntent, type CombatCommand, type Vec2 } from '@arpg/game-domain';

export interface InputSource {
  sample(tick: number, actorId: string): CombatCommand[];
  dispose?(): void;
  reset?(): void;
}

export type ActionKey = 'basic' | 'skill1' | 'skill2' | 'skill3' | 'dodge' | 'heal';

export interface KeyBindings {
  readonly moveForward: string;
  readonly moveBack: string;
  readonly moveLeft: string;
  readonly moveRight: string;
  readonly basic: string;
  readonly skill1: string;
  readonly skill2: string;
  readonly skill3: string;
  readonly dodge: string;
  readonly sprint: string;
  readonly guard: string;
  readonly parry: string;
  readonly heal: string;
  readonly pause: string;
  readonly debug: string;
}

export const DEFAULT_BINDINGS: KeyBindings = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  basic: 'Mouse0',
  skill1: 'Digit1',
  skill2: 'Digit2',
  skill3: 'Digit3',
  dodge: 'Space',
  sprint: 'ShiftLeft',
  guard: 'KeyF',
  parry: 'KeyV',
  heal: 'KeyH',
  pause: 'Escape',
  debug: 'F3',
};

export function readBindings(storageKey = 'arpg.bindings'): KeyBindings {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return DEFAULT_BINDINGS;
    const parsed = JSON.parse(raw) as Partial<KeyBindings>;
    return { ...DEFAULT_BINDINGS, ...parsed };
  } catch {
    return DEFAULT_BINDINGS;
  }
}

export function writeBindings(bindings: KeyBindings, storageKey = 'arpg.bindings'): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(bindings));
  } catch {
    // Private mode can refuse storage; the current session keeps working.
  }
}

export function moveVector(forward: number, right: number): Vec2 {
  // World is fixed isometric; forward is +Z, right is +X (camera-aligned on screen).
  return clampMoveIntent({ x: right, z: forward });
}
