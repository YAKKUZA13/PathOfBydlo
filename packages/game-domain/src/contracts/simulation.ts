import type { CombatEvent } from './stats';
import type { Tick } from './core';
import type { FrameSnapshot } from './stats';
import type { CombatCommand } from './commands';

export interface SimulationStepResult {
  readonly snapshot: Readonly<FrameSnapshot>;
  readonly events: readonly Readonly<CombatEvent>[];
  readonly stateHash: string;
}

/** Implemented by @arpg/game-simulation; renderer-independent by contract. */
export interface GameSimulation {
  readonly currentTick: Tick;
  enqueue(command: Readonly<CombatCommand>): void;
  step(): SimulationStepResult;
  getSnapshot(): Readonly<FrameSnapshot>;
  dispose(): void;
}

export interface SimulationInit {
  readonly runId: string;
  readonly seed: number;
  readonly rulesetVersion: string;
  readonly contentCatalogHash: string;
  readonly dungeonRevisionHash: string;
  readonly playerBuildHash: string;
}
