import type { CombatCommand } from '@arpg/game-domain';
import type { InputSource } from './types';

export * from './types';
export * from './keyboardMouse';
export * from './gamepad';
export * from './touch';

/** Merges device adapters; later sources win for continuous intents. */
export class CompositeInput implements InputSource {
  private readonly states = new Map<number, Map<string, CombatCommand>>();
  private active = 0;
  get activeSource() {
    return this.sources[this.active];
  }
  constructor(private readonly sources: readonly InputSource[]) {}

  sample(tick: number, actorId: string): CombatCommand[] {
    const actions: CombatCommand[] = [];
    for (const [index, source] of this.sources.entries()) {
      const state = this.states.get(index) ?? new Map<string, CombatCommand>();
      this.states.set(index, state);
      for (const command of source.sample(tick, actorId)) {
        if (['action-start', 'dodge', 'parry', 'use-heal'].includes(command.kind)) {
          actions.push(command);
          this.active = index;
        } else {
          const previous = state.get(command.kind);
          const value = ({ tick: _tick, ...rest }: CombatCommand) => JSON.stringify(rest);
          const changed = !previous || value(previous) !== value(command);
          const engaged =
            command.kind === 'aim' ||
            (command.kind === 'move' && Math.hypot(command.dir.x, command.dir.z) > 0.05) ||
            ((command.kind === 'sprint' || command.kind === 'guard') && command.enabled);
          if (changed && engaged) this.active = index;
          state.set(command.kind, command);
        }
      }
    }
    // Preserve physical tap order within a priority. The newest skill wins.
    const priority = (c: CombatCommand) =>
      c.kind === 'dodge' ? 0 : c.kind === 'action-start' && c.actionId === 'basic' ? 2 : 1;
    actions.sort((a, b) => priority(a) - priority(b));
    const active = this.states.get(this.active) ?? new Map<string, CombatCommand>();
    return [
      { kind: 'move', tick, actorId, dir: { x: 0, z: 0 } } as CombatCommand,
      { kind: 'sprint', tick, actorId, enabled: false } as CombatCommand,
      { kind: 'guard', tick, actorId, enabled: false } as CombatCommand,
    ]
      .map((c) => ({ ...(active.get(c.kind) ?? c), tick, actorId }))
      .concat(
        [...active.values()].filter((c) => c.kind === 'aim').map((c) => ({ ...c, tick, actorId })),
        actions.slice(0, 4),
      );
  }

  reset(): void {
    this.states.clear();
    this.active = 0;
    for (const source of this.sources) source.reset?.();
  }

  dispose(): void {
    for (const source of this.sources) source.dispose?.();
  }
}

/**
 * Maps HUD slot ids to the build's three active skills. Slots never bypass the
 * loadout validator: an empty slot produces no command.
 */
export function resolveSkillSlots(
  commands: readonly CombatCommand[],
  skillIds: readonly string[],
): CombatCommand[] {
  return commands.map((command) => {
    if (command.kind !== 'action-start') return command;
    const slot = ['skill1', 'skill2', 'skill3'].indexOf(command.actionId);
    if (slot < 0) return command;
    const id = skillIds[slot];
    return id ? { ...command, actionId: id, buffered: true } : { ...command, actionId: '__empty__' };
  });
}
