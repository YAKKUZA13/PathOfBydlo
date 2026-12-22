/**
 * @arpg/game-domain — renderer-independent ARPG contracts, math and balance.
 * No Babylon, React, DOM or Tower code. Only geometry adapters may depend on
 * renderer-independent @voxkera/engine-terrain; game rules remain local.
 */
export * from './contracts/core';
export * from './contracts/commands';
export * from './contracts/skills';
export * from './contracts/ai';
export * from './contracts/catalog';
export * from './contracts/dungeon';
export * from './contracts/stats';
export * from './contracts/simulation';
export * from './contracts/progression';
export * from './math/rng';
export * from './math/hash';
export * from './balance/tuning';
export * from './balance/damage';
export * from './balance/status';
export * from './balance/actions';
export * from './balance/modifiers';
export * from './balance/build';
export * from './balance/dungeon';
export * from './geometry/primitives';
export * from './geometry/nav';
export * from './geometry/spatial';

export * as COMBAT_TUNING from './balance/tuning';
export * from './balance/compatibility';
