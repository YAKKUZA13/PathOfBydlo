/**
 * Final S1 tuning values (COMBAT_SYSTEM §4.1, §4.2, §5.2, §7.3, §10, §11.7).
 * These are prototype starting points kept in data, not claimed measured balance.
 * Tests import them so content and assertions cannot drift silently.
 */
import type { DodgeRules, ActiveDefenseRules } from '../contracts/skills';
import type { Tick } from '../contracts/core';

export const SIM_HZ = 60;
export const DT_SECONDS = 1 / SIM_HZ;

export const WALK_SPEED = 4.5;
export const SPRINT_SPEED = 6.5;
export const MOVE_ACCELERATION = 30;
export const MOVE_DECELERATION = 36;
/** Maximum displacement per tick before collision (anti-tunneling cap). */
export const MAX_STEP_DISTANCE = 0.6;

export const PLAYER_RADIUS = 0.42;
export const BOSS_RADIUS = 1.25;

export const DODGE_RULES: DodgeRules = Object.freeze({
  durationTicks: 33,
  distance: 2.45,
  avoidStartOffset: 3,
  avoidEndOffsetExclusive: 16,
  fastPhaseTicks: 14,
  canInterruptAnotherRoll: false,
  canRollThroughWalls: false,
});

export const ACTIVE_DEFENSE: ActiveDefenseRules = Object.freeze({
  guardAngleDeg: 130,
  guardReduction: 0.65,
  guardMoveMultiplier: 0.5,
  parryActiveTicks: 7,
  parryRecoveryTicks: 12,
  parryLockoutTicks: 18,
});

export const ARMOR_CONSTANT = 10;
export const ARMOR_REDUCTION_CAP = 0.75;
export const RESISTANCE_CAP = 0.75;
export const RESISTANCE_FLOOR = -0.5;
export const CRIT_CHANCE_MIN = 0;
export const CRIT_CHANCE_MAX = 1;
export const CRIT_MULTIPLIER_MIN = 1;
export const MAX_DAMAGE_MULTIPLIER = 1000;
export const MAX_DAMAGE_AMOUNT = 1_000_000;

export const ATTEMPTS_PER_RUN = 3;
export const MAX_ALIVE_MOBS = 25;
export const MAX_ALIVE_PROJECTILES = 220;
export const MAX_ALIVE_ZONES = 24;
export const MAX_ACTIVE_SUMMONS = 3;

export const BASIC_RESOURCE_GAIN = Object.freeze({ mana: 3, secondary: 4 });
export const MANA_REGEN_PER_TICK = 2.0 / SIM_HZ;
/** Essence/sec passive while out of combat is intentionally zero in S1. */
export const SECONDARY_REGEN_PER_TICK = 0;

export const HEAL_CHARGES = 1;
export const HEAL_PCT_OF_MAX = 0.45;
export const HEAL_RECOVERY_TICKS = 24;

export const ENERGY_SHIELD_REGEN_DELAY_TICKS = 240;
/** Recharge 10% of max shield per second after the no-damage delay. */
export const ENERGY_SHIELD_REGEN_FRACTION_PER_TICK = 0.1 / SIM_HZ;

export const BOSS_STAGGER_DEFAULTS = Object.freeze({
  threshold: 100,
  durationTicks: 120,
  immunityTicks: 240,
  thresholdGrowth: 1.25,
  maxThresholdMultiplier: 2.0,
  damageTakenMultiplier: 1.25,
});

export const HIT_REACTION_TICKS = 6;
export const KNOCKBACK_TICKS = 5;
export const MAX_KNOCKBACK_DISTANCE = 3;

export const RUN_TICK_LIMIT = 60 * 60 * 20; // 20 minutes of simulated combat

export const TELEGRAPH_MIN_TICKS = 18;
export const PARRY_COUNTER_WINDOW_TICKS = 30;

export const ENCOUNTER_RESET_INVULNERABILITY_TICKS = 90;

export function secondsToTicks(seconds: number): Tick {
  return Math.max(0, Math.round(seconds * SIM_HZ));
}
